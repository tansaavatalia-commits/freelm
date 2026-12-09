import * as Clipboard from 'expo-clipboard';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Badge, Button, Card, Chip, Field, Row, Screen, T, brand, haptic, useColors } from '@/components/ui';
import { chatComplete } from '@/lib/ai';
import type { AgentEvent, Approval, LlmMessage, Proposal } from '@/lib/agents/runtime';
import { AGENT_NAMES, askTeam, executeProposal, QUICK_PROMPTS, runRoutine, withAutonomy } from '@/lib/agents/team';
import { routineNeeded, type AgentContext } from '@/lib/agents/tools';
import { showAlert } from '@/lib/alert';
import { loadJson, saveJson } from '@/lib/storage';
import { useStore } from '@/lib/store';
import { deleteMeta, fetchMarket, getMeta, putMeta, runCloudRoutine } from '@/lib/sync';
import { nowMs } from '@/lib/time';
import type { Item } from '@/lib/types';

const MEMORY_KEY = 'rivendo.agents.memory.v1';
const PROPOSALS_KEY = 'rivendo.agents.proposals.v1';
const CHAT_KEY = 'rivendo.agents.chat.v1';
const ROUTINE_KEY = 'rivendo.agents.routine.v1';

interface CloudReport { at: number; text: string; proposals: number }

interface ChatEntry {
  role: 'user' | 'assistant';
  text: string;
  at: number;
  trace?: string[];
}

function traceLine(e: AgentEvent): string | null {
  const who = AGENT_NAMES[e.agent] ?? e.agent;
  const pad = '  '.repeat(e.depth);
  switch (e.kind) {
    case 'start': return e.depth ? `${pad}↳ ${who} prende il compito` : null;
    case 'thought': return `${pad}💭 ${who}: ${e.text}`;
    case 'tool': return e.tool === 'delega' ? null : `${pad}🔧 ${who} → ${e.tool}`;
    case 'proposal': return `${pad}📝 Proposta: ${e.proposal.summary}`;
    case 'error': return `${pad}⚠️ ${who}: ${e.text}`;
    case 'final': return e.depth ? `${pad}✓ ${who} ha finito` : null;
    default: return null;
  }
}

export default function AgentsScreen() {
  const { items, saveItem, settings, ready, syncDeps, sync } = useStore();
  const c = useColors();
  const [memory, setMemory] = useState<string[]>([]);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [chat, setChat] = useState<ChatEntry[]>([]);
  const [lastRoutine, setLastRoutine] = useState(0);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState<null | 'chat' | 'routine'>(null);
  const [live, setLive] = useState<string[]>([]);
  const [openTrace, setOpenTrace] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [reports, setReports] = useState<CloudReport[]>([]);
  const [cloudBusy, setCloudBusy] = useState(false);
  const abort = useRef<{ aborted: boolean }>({ aborted: false });

  // Agents work over several seconds: give them the latest items, not a stale render.
  const itemsRef = useRef<Item[]>(items);
  const memoryRef = useRef<string[]>([]);
  useEffect(() => { itemsRef.current = items; }, [items]);
  useEffect(() => { memoryRef.current = memory; }, [memory]);

  useEffect(() => {
    (async () => {
      const [m, p, ch, r] = await Promise.all([
        loadJson<string[]>(MEMORY_KEY, []),
        loadJson<Proposal[]>(PROPOSALS_KEY, []),
        loadJson<ChatEntry[]>(CHAT_KEY, []),
        loadJson<number>(ROUTINE_KEY, 0),
      ]);
      setMemory(m); memoryRef.current = m; setProposals(p); setChat(ch); setLastRoutine(r); setLoaded(true);
    })();
  }, []);
  useEffect(() => {
    if (!loaded) return;
    saveJson(MEMORY_KEY, memory);
    // The cloud agents follow the same preferences.
    const deps = syncDeps();
    if (deps) putMeta(deps, 'memory', memory).catch(() => {});
  }, [memory, loaded, syncDeps]);

  // Collect what the cloud agents prepared while the app was closed.
  const pullCloud = async () => {
    const deps = syncDeps();
    if (!deps) return;
    try {
      const [inbox, rep] = await Promise.all([getMeta<Proposal[]>(deps, 'inbox'), getMeta<CloudReport[]>(deps, 'reports')]);
      if (rep.data) setReports(rep.data.slice().reverse());
      if (inbox.data?.length) {
        const fresh = inbox.data;
        setProposals((p) => {
          const known = new Set(p.map((x) => x.tool + JSON.stringify(x.args)));
          return [...p, ...fresh.filter((x) => !known.has(x.tool + JSON.stringify(x.args)))];
        });
        await deleteMeta(deps, 'inbox');
      }
    } catch { /* offline: try again next time */ }
  };
  useEffect(() => {
    if (loaded && sync.key) pullCloud();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, sync.key]);

  const cloudRun = async () => {
    const deps = syncDeps();
    if (!deps || cloudBusy) return;
    setCloudBusy(true);
    try {
      const out = await runCloudRoutine(deps);
      await pullCloud();
      showAlert('Fatto nel cloud ☁️', `${out.proposals} nuove proposte.`);
    } catch (e) {
      showAlert('Cloud', e instanceof Error ? e.message : String(e));
    } finally {
      setCloudBusy(false);
    }
  };
  useEffect(() => { if (loaded) saveJson(PROPOSALS_KEY, proposals); }, [proposals, loaded]);
  useEffect(() => { if (loaded) saveJson(CHAT_KEY, chat.slice(-40)); }, [chat, loaded]);

  const ctx = useMemo<AgentContext>(() => ({
    items: () => itemsRef.current,
    saveItem: (it) => {
      itemsRef.current = itemsRef.current.some((x) => x.id === it.id) ? itemsRef.current.map((x) => (x.id === it.id ? it : x)) : [...itemsRef.current, it];
      saveItem(it);
    },
    settings,
    now: nowMs,
    memory: {
      list: () => memoryRef.current,
      add: (n) => { memoryRef.current = [...memoryRef.current, n]; setMemory(memoryRef.current); },
      remove: (i) => { memoryRef.current = memoryRef.current.filter((_, j) => j !== i); setMemory(memoryRef.current); },
    },
    market: fetchMarket,
  }), [saveItem, settings]);

  const llm = (messages: LlmMessage[]) =>
    chatComplete(messages, settings.providers, { temperature: 0.2, maxTokens: 1500, timeoutMs: 60_000 }).then((r) => r.text);

  const approveInteractive = (call: { summary: string; agent: string }) =>
    new Promise<Approval>((resolve) =>
      showAlert(`${AGENT_NAMES[call.agent] ?? call.agent} vuole:`, call.summary, [
        { text: 'Più tardi', style: 'cancel', onPress: () => resolve('propose') },
        { text: 'No', style: 'destructive', onPress: () => resolve('deny') },
        { text: 'Approva', onPress: () => resolve('approve') },
      ]),
    );

  const approve = withAutonomy(settings.agentAutonomy, approveInteractive, (call) => {
    setLive((l) => [...l.slice(-5), `✅ Fatto da solo: ${call.summary}`]);
  });

  const collect = (trace: string[]) => (e: AgentEvent) => {
    const line = traceLine(e);
    if (line) { trace.push(line); setLive(trace.slice(-6)); }
  };

  const send = async (goal: string) => {
    const text = goal.trim();
    if (!text || busy) return;
    setInput('');
    haptic();
    setChat((h) => [...h, { role: 'user', text, at: nowMs() }]);
    setBusy('chat'); setLive([]);
    abort.current = { aborted: false };
    const trace: string[] = [];
    try {
      const out = await askTeam(text, { llm, ctx, approve, onEvent: collect(trace), signal: abort.current });
      if (out.proposals.length) setProposals((p) => [...p, ...out.proposals]);
      setChat((h) => [...h, { role: 'assistant', text: out.answer, at: nowMs(), trace }]);
      haptic('success');
    } catch (e) {
      setChat((h) => [...h, { role: 'assistant', text: `⚠️ ${e instanceof Error ? e.message : String(e)}`, at: nowMs(), trace }]);
    } finally {
      setBusy(null); setLive([]);
    }
  };

  const routine = async () => {
    if (busy) return;
    setBusy('routine'); setLive([]);
    abort.current = { aborted: false };
    const trace: string[] = [];
    try {
      const out = await runRoutine({ llm, ctx, onEvent: collect(trace), signal: abort.current });
      setProposals((p) => [...p, ...out.proposals]);
      const at = nowMs();
      setLastRoutine(at); saveJson(ROUTINE_KEY, at);
      setChat((h) => [...h, { role: 'assistant', text: `🗓️ Routine giornaliera\n\n${out.answer}${out.proposals.length ? `\n\n${out.proposals.length} azioni in attesa della tua approvazione qui sopra.` : ''}`, at, trace }]);
      haptic('success');
    } catch (e) {
      showAlert('Routine', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null); setLive([]);
    }
  };

  // Autonomous: once a day, when the screen opens and there is stock to look after.
  useEffect(() => {
    if (!loaded || !ready || busy) return;
    const today = new Date(nowMs()).toDateString();
    if (routineNeeded(items, settings, nowMs()) && new Date(lastRoutine || 0).toDateString() !== today && lastRoutine !== -1) {
      setLastRoutine(-1); // run once per open even if it fails
      routine();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, ready]);

  const decide = async (p: Proposal, ok: boolean) => {
    setProposals((all) => all.filter((x) => x.id !== p.id));
    if (!ok) return;
    try {
      await executeProposal(p, ctx);
      haptic('success');
    } catch (e) {
      showAlert('Non applicata', e instanceof Error ? e.message : String(e));
    }
  };

  const approveAll = async () => {
    const list = proposals;
    setProposals([]);
    const failed: string[] = [];
    for (const p of list) {
      try { await executeProposal(p, ctx); } catch (e) { failed.push(`${p.summary}: ${e instanceof Error ? e.message : e}`); }
    }
    haptic('success');
    if (failed.length) showAlert('Alcune non applicate', failed.join('\n'));
  };

  return (
    <Screen>
      <T kind="title">Agenti</T>
      <T kind="muted">Un team di agenti AI gestisce il negozio con te: Direttore, Analista, Stratega prezzi, Copywriter, Negoziatore e Gestore vendite. Conoscono i prezzi reali di Wallapop. {settings.agentAutonomy === 'smart' ? 'Le modifiche piccole le fanno da soli; il resto lo chiedono.' : 'Prima di cambiare qualcosa chiedono il tuo ok.'}</T>

      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <T kind="h2">🗓️ Routine giornaliera</T>
            <T kind="small">
              Ogni giorno, aprendo questa pagina: ribassi, annunci da togliere, bozze. {lastRoutine > 0 ? `Ultima: ${new Date(lastRoutine).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}
            </T>
          </View>
        </Row>
        <Button title={busy === 'routine' ? 'Gli agenti lavorano…' : 'Esegui ora'} icon="⚡" loading={busy === 'routine'} disabled={!!busy || !items.length} onPress={routine} />
        {sync.key && (
          <>
            <T kind="small">{settings.cloudAutopilot ? '☁️ Nel cloud la routine gira anche ogni mattina ad app chiusa; le proposte arrivano qui.' : '☁️ Routine nel cloud spenta (Impostazioni).'}</T>
            <Button title={cloudBusy ? 'Il cloud lavora (~30 s)…' : 'Esegui nel cloud'} variant="secondary" loading={cloudBusy} disabled={cloudBusy || !items.length} onPress={cloudRun} />
          </>
        )}
        {reports.length > 0 && (
          <View style={{ gap: 4, borderTopWidth: 1, borderColor: c.border, paddingTop: 6 }}>
            <T kind="small">Ultimo rapporto dal cloud · {new Date(reports[0].at).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</T>
            <T selectable>{reports[0].text}</T>
          </View>
        )}
      </Card>

      {proposals.length > 0 && (
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <T kind="h2">📝 Da approvare ({proposals.length})</T>
            {proposals.length > 1 && <Button title="Approva tutte" variant="ghost" onPress={approveAll} style={{ paddingVertical: 4 }} />}
          </Row>
          {proposals.map((p) => (
            <View key={p.id} style={{ gap: 6, paddingVertical: 6, borderTopWidth: 1, borderColor: c.border }}>
              <Badge label={AGENT_NAMES[p.agent] ?? p.agent} color={brand.primary} />
              <T>{p.summary}</T>
              <Row>
                <Button title="Approva" color={brand.success} onPress={() => decide(p, true)} style={{ flex: 1, paddingVertical: 8 }} />
                <Button title="Scarta" variant="secondary" onPress={() => decide(p, false)} style={{ flex: 1, paddingVertical: 8 }} />
              </Row>
            </View>
          ))}
        </Card>
      )}

      <Card>
        <T kind="h2">💬 Chiedi al team</T>
        {chat.length === 0 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {QUICK_PROMPTS.map((q) => <Chip key={q} label={q} onPress={() => send(q)} />)}
          </View>
        )}
        {chat.slice(-20).map((m, i) => (
          <View key={m.at + '-' + i} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'stretch', maxWidth: m.role === 'user' ? '85%' : '100%', gap: 4 }}>
            <Pressable
              onLongPress={() => { Clipboard.setStringAsync(m.text.split('RISPOSTA:').pop()!.trim()); haptic('success'); }}
              style={{ backgroundColor: m.role === 'user' ? brand.primary : c.input, borderRadius: 14, padding: 10 }}>
              <Text selectable style={{ color: m.role === 'user' ? '#fff' : c.text, fontSize: 15, lineHeight: 21 }}>{m.text}</Text>
            </Pressable>
            {m.trace && m.trace.length > 0 && (
              <Pressable onPress={() => setOpenTrace(openTrace === i ? null : i)}>
                <T kind="small">{openTrace === i ? '▾ Nascondi ragionamento' : `▸ Come ci sono arrivati (${m.trace.length} passi)`}</T>
              </Pressable>
            )}
            {openTrace === i && m.trace && <T kind="small" selectable>{m.trace.join('\n')}</T>}
          </View>
        ))}
        {busy && (
          <View style={{ gap: 4 }}>
            <T kind="small">🤖 Al lavoro…</T>
            {live.map((l, i) => <T key={i} kind="small" numberOfLines={2}>{l}</T>)}
            <Button title="Ferma" variant="ghost" onPress={() => { abort.current.aborted = true; }} style={{ paddingVertical: 4 }} />
          </View>
        )}
        <Field
          label="Messaggio"
          value={input}
          onChangeText={setInput}
          placeholder="Es. ribassa del 10% le scarpe ferme da un mese"
          multiline
          onSubmitEditing={() => send(input)}
        />
        <Row>
          <Button title="Invia" icon="🚀" onPress={() => send(input)} disabled={!input.trim() || !!busy} style={{ flex: 2 }} />
          {chat.length > 0 && <Button title="Pulisci" variant="secondary" onPress={() => setChat([])} disabled={!!busy} style={{ flex: 1 }} />}
        </Row>
        <T kind="small">Tieni premuto un messaggio per copiarlo (per le risposte agli acquirenti copia solo il testo dopo "RISPOSTA:").</T>
      </Card>

      <Card>
        <T kind="h2">🧠 Memoria degli agenti</T>
        <T kind="small">Preferenze che il team ricorda sempre. Scrivi per esempio: "ricorda che non voglio mai scendere sotto i 10€".</T>
        {memory.length === 0 ? <T kind="muted">Vuota.</T> : memory.map((m, i) => (
          <Row key={i + m} style={{ justifyContent: 'space-between' }}>
            <T style={{ flex: 1 }}>{i + 1}. {m}</T>
            <Button title="✕" variant="ghost" onPress={() => ctx.memory.remove(i)} style={{ paddingVertical: 2, paddingHorizontal: 10 }} />
          </Row>
        ))}
      </Card>
    </Screen>
  );
}
