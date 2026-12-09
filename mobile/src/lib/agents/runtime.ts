/**
 * Rivendo agent runtime — a small, dependency-free multi-agent engine (MIT, part of
 * this open-source repo).
 *
 * Every agent runs the same loop: it receives a goal, thinks, and answers with ONE
 * JSON object per turn — either a tool call or a final answer:
 *
 *   {"thought": "…", "action": "tool_name", "args": {…}}
 *   {"thought": "…", "final": "answer for the user"}
 *
 * The runtime executes the tool, feeds the result back as an observation and loops,
 * up to `maxSteps`. This plain-JSON protocol (instead of provider-specific function
 * calling) works with every model in the free chain, including small ones, and a
 * malformed answer is fed back as an error so the model can correct itself.
 *
 * - Multi-agent: `delegateTool()` lets an agent hand a sub-task to a specialist,
 *   which runs its own loop with its own tools and returns its final answer.
 * - Human in the loop: tools marked `risky` (they change data) go through
 *   `approve()`. Interactive runs ask the user; autonomous runs turn them into
 *   proposals the user approves later. Nothing risky happens silently.
 * - Guardrails in code: risky calls are dry-run first (`dryRun`), so a call the
 *   tools would reject never becomes an approval request or a proposal.
 * - Pure: no I/O besides the injected `llm`, so it is fully unit-tested.
 */

export interface ToolSpec<C = unknown> {
  name: string;
  /** One line, shown to the model. */
  description: string;
  /** Argument names → short description, shown to the model. */
  args?: Record<string, string>;
  /** Changes data: needs approval. */
  risky?: boolean;
  /**
   * A risky call that is small and reversible enough to auto-approve when the user
   * chose the "smart" autonomy level (e.g. a price change within 15%).
   */
  safe?: (args: Record<string, unknown>, ctx: C) => boolean;
  /** Human-readable summary of a call, used for approvals and proposals. */
  summarize?: (args: Record<string, unknown>, ctx: C) => string;
  run: (args: Record<string, unknown>, ctx: C, run: RunState<C>) => Promise<unknown> | unknown;
}

export interface AgentSpec<C = unknown> {
  id: string;
  name: string;
  /** Who the agent is and how it works (system prompt body). */
  role: string;
  tools: ToolSpec<C>[];
  maxSteps?: number;
}

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}
export type Llm = (messages: LlmMessage[]) => Promise<string>;

export type AgentEvent =
  | { kind: 'start'; agent: string; goal: string; depth: number }
  | { kind: 'thought'; agent: string; text: string; depth: number }
  | { kind: 'tool'; agent: string; tool: string; args: Record<string, unknown>; depth: number }
  | { kind: 'observation'; agent: string; tool: string; result: string; depth: number }
  | { kind: 'proposal'; agent: string; proposal: Proposal; depth: number }
  | { kind: 'error'; agent: string; text: string; depth: number }
  | { kind: 'final'; agent: string; text: string; depth: number };

export interface Proposal {
  id: string;
  agent: string;
  tool: string;
  args: Record<string, unknown>;
  summary: string;
  createdAt: number;
}

export type Approval = 'approve' | 'deny' | 'propose';

export interface ApprovalRequest {
  agent: string;
  tool: string;
  args: Record<string, unknown>;
  summary: string;
  /** The tool considers this call small and reversible (see ToolSpec.safe). */
  safe?: boolean;
}

export interface RunState<C> {
  llm: Llm;
  ctx: C;
  /** Decide on a risky call. Default: propose (never act silently). */
  approve?: (call: ApprovalRequest) => Promise<Approval> | Approval;
  onEvent?: (e: AgentEvent) => void;
  /** Long-term notes injected into every agent's system prompt. */
  memory?: string[];
  now?: () => number;
  /**
   * Copy of the context where writes are no-ops: risky calls are dry-run on it
   * BEFORE asking for approval, so invalid ones (unknown platform, price under the
   * minimum…) are bounced back to the model instead of reaching the user.
   */
  dryRun?: (ctx: C) => C;
  /** Abort between steps. */
  signal?: { aborted: boolean };
  depth: number;
  proposals: Proposal[];
  steps: number;
  /** Hard cap on steps across all agents of one run (delegation included). */
  budget: number;
}

export interface RunResult {
  answer: string;
  proposals: Proposal[];
  steps: number;
}

const MAX_OBSERVATION = 3500;

export function systemPrompt<C>(agent: AgentSpec<C>, memory: string[] = []): string {
  const tools = agent.tools
    .map((t) => {
      const args = t.args && Object.keys(t.args).length
        ? ' args: {' + Object.entries(t.args).map(([k, v]) => `"${k}": ${v}`).join(', ') + '}'
        : ' args: {}';
      return `- ${t.name}${t.risky ? ' [modifica dati: richiede approvazione]' : ''}: ${t.description}.${args}`;
    })
    .join('\n');
  return `Sei "${agent.name}", un agente di Rivendo (app per vendere usato su più piattaforme).
${agent.role}

STRUMENTI:
${tools}

PROTOCOLLO — rispondi SEMPRE e SOLO con UN oggetto JSON, senza testo fuori dal JSON:
{"thought": "ragionamento breve", "action": "nome_strumento", "args": {...}}
oppure, quando hai finito:
{"thought": "ragionamento breve", "final": "risposta per l'utente, in italiano"}
Regole: usa gli strumenti per leggere i dati veri, non inventare articoli, id o numeri. Un'azione per turno. Se uno strumento dà errore, correggi gli argomenti. Se un'azione viene rifiutata o messa in proposta, non ripeterla: dillo nella risposta finale. Sii concreto e breve.${
    memory.length ? `\n\nMEMORIA (preferenze e fatti salvati):\n${memory.map((m) => `- ${m}`).join('\n')}` : ''
  }`;
}

export interface AgentTurn {
  thought?: string;
  action?: string;
  args?: Record<string, unknown>;
  final?: string;
}

/** Models often put raw newlines/tabs inside JSON strings: escape them. */
function escapeControls(json: string): string {
  let out = '';
  let inStr = false;
  let esc = false;
  for (const ch of json) {
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      else if (ch === '\n') { out += '\\n'; continue; }
      else if (ch === '\r') { out += '\\r'; continue; }
      else if (ch === '\t') { out += '\\t'; continue; }
    } else if (ch === '"') inStr = true;
    out += ch;
  }
  return out;
}

/** Extract the first balanced JSON object from a model answer. */
export function parseTurn(text: string): AgentTurn {
  const cleaned = text.replace(/```(?:json)?/gi, '');
  const start = cleaned.indexOf('{');
  if (start < 0) throw new Error('nessun oggetto JSON');
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) {
      const obj = JSON.parse(escapeControls(cleaned.slice(start, i + 1)));
      if (typeof obj !== 'object' || obj === null) throw new Error('JSON non valido');
      const turn: AgentTurn = {};
      if (typeof obj.thought === 'string') turn.thought = obj.thought;
      if (typeof obj.final === 'string' || typeof obj.final === 'number') turn.final = String(obj.final);
      if (typeof obj.action === 'string' && obj.action) turn.action = obj.action;
      if (obj.args && typeof obj.args === 'object' && !Array.isArray(obj.args)) turn.args = obj.args;
      if (!turn.final && !turn.action) throw new Error('serve "action" oppure "final"');
      return turn;
    }
  }
  throw new Error('JSON incompleto');
}

function stringify(v: unknown): string {
  let s: string;
  try {
    s = typeof v === 'string' ? v : JSON.stringify(v);
  } catch {
    s = String(v);
  }
  if (s === undefined) s = 'ok';
  return s.length > MAX_OBSERVATION ? s.slice(0, MAX_OBSERVATION) + '…(troncato)' : s;
}

let seq = 0;
const newId = (now: number) => `p${now.toString(36)}${(seq++).toString(36)}`;

export async function runAgent<C>(agent: AgentSpec<C>, goal: string, state: RunState<C>): Promise<string> {
  const emit = (e: AgentEvent) => {
    try {
      state.onEvent?.(e);
    } catch {
      // a broken listener must not break the run
    }
  };
  const depth = state.depth;
  const now = state.now ?? Date.now;
  emit({ kind: 'start', agent: agent.id, goal, depth });
  const messages: LlmMessage[] = [
    { role: 'system', content: systemPrompt(agent, state.memory) },
    { role: 'user', content: `OBIETTIVO: ${goal}` },
  ];
  const tools = new Map(agent.tools.map((t) => [t.name, t]));
  const maxSteps = agent.maxSteps ?? 8;
  let badFormat = 0;

  for (let step = 0; step < maxSteps; step++) {
    if (state.signal?.aborted) return 'Interrotto.';
    if (state.steps >= state.budget) {
      emit({ kind: 'error', agent: agent.id, text: 'budget di passi esaurito', depth });
      break;
    }
    state.steps++;
    const raw = await state.llm(messages);
    messages.push({ role: 'assistant', content: raw });

    let turn: AgentTurn;
    try {
      turn = parseTurn(raw);
      badFormat = 0;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      emit({ kind: 'error', agent: agent.id, text: `formato: ${msg}`, depth });
      if (++badFormat >= 3) {
        // Small models sometimes just answer in prose: accept it as the answer.
        const prose = raw.trim();
        if (prose && !prose.includes('{')) {
          emit({ kind: 'final', agent: agent.id, text: prose, depth });
          return prose;
        }
        break;
      }
      messages.push({ role: 'user', content: `ERRORE DI FORMATO (${msg}). Rispondi solo con un oggetto JSON con "action"+"args" oppure "final".` });
      continue;
    }
    if (turn.thought) emit({ kind: 'thought', agent: agent.id, text: turn.thought, depth });

    if (turn.final !== undefined && !turn.action) {
      emit({ kind: 'final', agent: agent.id, text: turn.final, depth });
      return turn.final;
    }

    const name = turn.action!;
    const args = turn.args ?? {};
    const tool = tools.get(name);
    emit({ kind: 'tool', agent: agent.id, tool: name, args, depth });
    let result: unknown;
    if (!tool) {
      result = { error: `strumento sconosciuto "${name}". Disponibili: ${[...tools.keys()].join(', ')}` };
    } else {
      try {
        if (tool.risky) {
          if (state.dryRun) await tool.run(args, state.dryRun(state.ctx), state);
          const summary = tool.summarize ? tool.summarize(args, state.ctx) : `${name} ${JSON.stringify(args)}`;
          const safe = tool.safe ? tool.safe(args, state.ctx) : false;
          const decision = state.approve ? await state.approve({ agent: agent.id, tool: name, args, summary, safe }) : 'propose';
          if (decision === 'approve') {
            result = await tool.run(args, state.ctx, state);
          } else if (decision === 'propose') {
            const proposal: Proposal = { id: newId(now()), agent: agent.id, tool: name, args, summary, createdAt: now() };
            state.proposals.push(proposal);
            emit({ kind: 'proposal', agent: agent.id, proposal, depth });
            result = { status: 'in_attesa', note: "Messa tra le proposte: l'utente la approverà più tardi. Non ripeterla." };
          } else {
            result = { status: 'rifiutata', note: "L'utente ha rifiutato questa azione. Non ripeterla." };
          }
        } else {
          result = await tool.run(args, state.ctx, state);
        }
      } catch (e) {
        result = { error: e instanceof Error ? e.message : String(e) };
      }
    }
    const obs = stringify(result);
    emit({ kind: 'observation', agent: agent.id, tool: name, result: obs, depth });
    messages.push({ role: 'user', content: `OSSERVAZIONE (${name}): ${obs}` });
  }

  // Out of steps: ask for a final answer with what it has.
  if (!state.signal?.aborted) {
    messages.push({ role: 'user', content: 'Passi finiti. Dai ora la risposta finale con quello che sai: {"final": "..."}' });
    try {
      const raw = await state.llm(messages);
      const turn = parseTurn(raw);
      if (turn.final) {
        emit({ kind: 'final', agent: agent.id, text: turn.final, depth });
        return turn.final;
      }
    } catch {
      // fall through
    }
  }
  const fallback = 'Non sono riuscito a completare il compito: riprova formulandolo in modo più preciso.';
  emit({ kind: 'final', agent: agent.id, text: fallback, depth });
  return fallback;
}

/** Tool that hands a sub-task to one of `team` (multi-agent delegation). */
export function delegateTool<C>(team: AgentSpec<C>[]): ToolSpec<C> {
  return {
    name: 'delega',
    description: `Affida un compito a uno specialista e ricevi il suo risultato. Specialisti: ${team
      .map((a) => `"${a.id}" (${a.name})`)
      .join(', ')}`,
    args: { agente: 'id dello specialista', compito: 'cosa deve fare, con tutti i dettagli utili' },
    run: async (args, ctx, state) => {
      const target = team.find((a) => a.id === String(args.agente ?? '').toLowerCase().trim());
      if (!target) throw new Error(`specialista sconosciuto. Usa uno di: ${team.map((a) => a.id).join(', ')}`);
      const task = String(args.compito ?? '').trim();
      if (!task) throw new Error('manca "compito"');
      if (state.depth >= 2) throw new Error('delega troppo profonda: fai da solo');
      const sub: RunState<C> = { ...state, depth: state.depth + 1 };
      const answer = await runAgent(target, task, sub);
      state.steps = sub.steps; // shared step budget
      return { specialista: target.name, risultato: answer };
    },
  };
}

/**
 * Tool that runs several specialists at the same time (independent sub-tasks, e.g.
 * "analyse sales" + "check market prices"), sharing the run's step budget.
 */
export function parallelDelegateTool<C>(team: AgentSpec<C>[]): ToolSpec<C> {
  return {
    name: 'delega_in_parallelo',
    description: 'Affida più compiti INDIPENDENTI a specialisti diversi contemporaneamente (più veloce)',
    args: { compiti: 'lista di {"agente": id, "compito": testo}, massimo 4' },
    run: async (args, ctx, state) => {
      const list = Array.isArray(args.compiti) ? (args.compiti as Record<string, unknown>[]).slice(0, 4) : [];
      if (!list.length) throw new Error('serve "compiti": [{"agente": ..., "compito": ...}]');
      if (state.depth >= 2) throw new Error('delega troppo profonda: fai da solo');
      const jobs = list.map((job) => {
        const target = team.find((a) => a.id === String(job.agente ?? '').toLowerCase().trim());
        const task = String(job.compito ?? '').trim();
        if (!target || !task) return Promise.resolve({ agente: String(job.agente), errore: 'specialista o compito non valido' });
        const sub: RunState<C> = { ...state, depth: state.depth + 1, steps: 0, budget: Math.max(3, Math.floor((state.budget - state.steps) / list.length)) };
        return runAgent(target, task, sub).then((answer) => {
          state.steps += sub.steps;
          return { specialista: target.name, risultato: answer };
        });
      });
      return Promise.all(jobs);
    },
  };
}

/** Run `agent` on `goal` with a fresh run state. */
export async function run<C>(
  agent: AgentSpec<C>,
  goal: string,
  opts: Omit<RunState<C>, 'depth' | 'proposals' | 'steps' | 'budget'> & { budget?: number },
): Promise<RunResult> {
  const state: RunState<C> = { ...opts, depth: 0, proposals: [], steps: 0, budget: opts.budget ?? 30 };
  const answer = await runAgent(agent, goal, state);
  return { answer, proposals: state.proposals, steps: state.steps };
}
