import { describe, expect, it } from 'vitest';

import { DEFAULT_PROVIDERS } from '../src/lib/ai';
import { parseTurn, run, type AgentEvent, type AgentSpec, type LlmMessage } from '../src/lib/agents/runtime';
import { askTeam, executeProposal, runRoutine } from '../src/lib/agents/team';
import { cercaArticoli, impostaPrezzo, type AgentContext } from '../src/lib/agents/tools';
import { PLATFORM_IDS } from '../src/lib/platforms';
import type { Item, Settings } from '../src/lib/types';

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 9, 12).getTime();

function item(over: Partial<Item> = {}): Item {
  return {
    id: 'a1', createdAt: NOW - 40 * DAY, updatedAt: NOW, photos: ['f.jpg'],
    title: 'Carta Pokémon Magnezone EX', description: 'Buen estado', category: 'Coleccionables', brand: 'Pokémon',
    size: '', color: '', material: '', condition: 'ottime', keywords: ['pokemon'],
    cost: 2, price: 20, priceMin: 12, parcel: 'piccolo', status: 'in_vendita',
    listings: {
      vinted: { title: 'Carta Pokémon Magnezone EX', description: 'Buen estado', price: 20, published: true },
      wallapop: { title: 'Magnezone EX', description: 'Buen estado', price: 20, published: true },
    },
    notes: '', ...over,
  };
}

const settings: Settings = {
  providers: DEFAULT_PROVIDERS, platforms: PLATFORM_IDS, feeMarkup: true, autoPublish: true,
  listingLanguage: 'es', vintedCountry: 'es', signature: '', staleDays: 30,
};

function context(items: Item[]): AgentContext & { store: Item[]; notes: string[] } {
  const store = items.slice();
  const notes: string[] = [];
  return {
    store, notes, settings,
    items: () => store,
    saveItem: (it) => { const i = store.findIndex((x) => x.id === it.id); if (i >= 0) store[i] = it; else store.push(it); },
    now: () => NOW,
    memory: { list: () => notes, add: (n) => notes.push(n), remove: (i) => notes.splice(i, 1) },
  };
}

/** LLM that answers from a script and records what it was sent. */
function scripted(answers: (string | object)[]) {
  const seen: LlmMessage[][] = [];
  const llm = async (messages: LlmMessage[]) => {
    seen.push(messages.map((m) => ({ ...m })));
    const a = answers.shift();
    if (a === undefined) throw new Error('script finito');
    return typeof a === 'string' ? a : JSON.stringify(a);
  };
  return { llm, seen };
}

describe('parseTurn', () => {
  it('reads a tool call or a final answer, even wrapped in prose or code fences', () => {
    expect(parseTurn('Ecco:\n```json\n{"thought":"x","action":"cerca_articoli","args":{"testo":"poke}mon"}}\n```')).toEqual({
      thought: 'x', action: 'cerca_articoli', args: { testo: 'poke}mon' },
    });
    expect(parseTurn('{"final": "fatto"} e poi altro {}')).toEqual({ final: 'fatto' });
  });
  it('accepts raw line breaks inside strings', () => {
    expect(parseTurn('{"final": "Oggi:\n- ribasso\n- bozza"}').final).toBe('Oggi:\n- ribasso\n- bozza');
  });
  it('rejects answers without action or final', () => {
    expect(() => parseTurn('ciao')).toThrow();
    expect(() => parseTurn('{"thought":"solo pensieri"}')).toThrow(/action/);
  });
});

describe('agent loop', () => {
  const agent: AgentSpec<AgentContext> = { id: 't', name: 'Test', role: 'test', tools: [cercaArticoli, impostaPrezzo] };

  it('calls a tool, reads the observation and answers', async () => {
    const ctx = context([item()]);
    const { llm, seen } = scripted([
      { thought: 'guardo', action: 'cerca_articoli', args: { testo: 'magnezone' } },
      { final: 'Hai 1 carta in vendita a €20.' },
    ]);
    const events: AgentEvent[] = [];
    const out = await run(agent, 'cosa ho?', { llm, ctx, onEvent: (e) => events.push(e) });
    expect(out.answer).toBe('Hai 1 carta in vendita a €20.');
    expect(seen[1].at(-1)!.content).toContain('"id":"a1"'); // real data fed back
    expect(seen[0][0].content).toContain('cerca_articoli');   // tools listed in the system prompt
    expect(events.map((e) => e.kind)).toEqual(['start', 'thought', 'tool', 'observation', 'final']);
  });

  it('recovers from a malformed answer and an unknown tool', async () => {
    const ctx = context([item()]);
    const { llm, seen } = scripted(['non so', { action: 'vola' }, { final: 'ok' }]);
    const out = await run(agent, 'x', { llm, ctx });
    expect(out.answer).toBe('ok');
    expect(seen[1].at(-1)!.content).toMatch(/ERRORE DI FORMATO/);
    expect(seen[2].at(-1)!.content).toMatch(/strumento sconosciuto/);
  });

  it('asks before changing data, and does nothing if the user says no', async () => {
    const ctx = context([item()]);
    const asked: string[] = [];
    const { llm, seen } = scripted([{ action: 'imposta_prezzo', args: { id: 'a1', prezzo: 15 } }, { final: 'rifiutato' }]);
    await run(agent, 'ribassa', { llm, ctx, approve: (c) => { asked.push(c.summary); return 'deny'; } });
    expect(asked[0]).toContain('€20 → €15');
    expect(ctx.store[0].price).toBe(20);
    expect(seen[1].at(-1)!.content).toContain('rifiutata');
  });

  it('applies an approved change and enforces the minimum price whatever the model says', async () => {
    const ctx = context([item()]);
    const { llm, seen } = scripted([
      { action: 'imposta_prezzo', args: { id: 'a1', prezzo: 5 } },
      { action: 'imposta_prezzo', args: { id: 'a1', prezzo: '15 €' } },
      { final: 'fatto' },
    ]);
    await run(agent, 'ribassa', { llm, ctx, approve: () => 'approve' });
    expect(seen[1].at(-1)!.content).toContain('sotto il prezzo minimo');
    expect(ctx.store[0].price).toBe(15);
    expect(ctx.store[0].listings.vinted!.price).toBe(15);
    expect(ctx.store[0].repricedAt).toBe(NOW);
  });

  it('turns risky actions into proposals when unattended, executable later', async () => {
    const ctx = context([item()]);
    const { llm } = scripted([{ action: 'imposta_prezzo', args: { id: 'a1', prezzo: 18 } }, { final: 'proposto' }]);
    const out = await run(agent, 'ribassa', { llm, ctx }); // no approve → propose
    expect(ctx.store[0].price).toBe(20);
    expect(out.proposals).toHaveLength(1);
    expect(out.proposals[0].summary).toContain('€18');
    await executeProposal(out.proposals[0], ctx);
    expect(ctx.store[0].price).toBe(18);
  });

  it('stops at the step budget and still answers', async () => {
    const ctx = context([item()]);
    const loop = Array.from({ length: 20 }, () => ({ action: 'cerca_articoli', args: {} }));
    const { llm } = scripted([...loop.slice(0, 3), { final: 'riassunto' }]);
    const out = await run(agent, 'x', { llm, ctx, budget: 3 });
    expect(out.steps).toBe(3);
    expect(out.answer).toBe('riassunto');
  });
});

describe('team', () => {
  it('the director delegates to the negotiator, who never reveals the minimum', async () => {
    const ctx = context([item()]);
    const { llm, seen } = scripted([
      { thought: 'è una trattativa', action: 'delega', args: { agente: 'trattative', compito: 'Offerta di 10€ per la Magnezone' } },
      { action: 'cerca_articoli', args: { testo: 'magnezone' } },
      { action: 'aggiungi_nota', args: { id: 'a1', nota: 'offerta 10€' } },
      { final: 'Sotto il minimo: controproposta. RISPOSTA: ¡Hola! Te la puedo dejar en 16€.' },
      { final: 'Ecco la risposta: ¡Hola! Te la puedo dejar en 16€.' },
    ]);
    const events: AgentEvent[] = [];
    const out = await askTeam('Un acquirente offre 10€ per la Magnezone', { llm, ctx, onEvent: (e) => events.push(e) });
    expect(out.answer).toContain('16€');
    expect(seen[1][0].content).toContain('Negoziatore');        // specialist got its own prompt
    expect(seen[1][0].content).toContain('Non rivelare mai il prezzo minimo');
    expect(events.some((e) => e.kind === 'start' && e.agent === 'trattative' && e.depth === 1)).toBe(true);
    expect(ctx.store[0].notes).toContain('offerta 10€');
  });

  it('remembers preferences across runs', async () => {
    const ctx = context([item()]);
    const first = scripted([{ action: 'ricorda', args: { nota: 'Margine minimo 30%' } }, { final: 'salvato' }]);
    await askTeam('ricorda: margine minimo 30%', { llm: first.llm, ctx });
    const second = scripted([{ final: 'ok' }]);
    await askTeam('ciao', { llm: second.llm, ctx });
    expect(second.seen[0][0].content).toContain('Margine minimo 30%');
  });

  it('the daily routine only proposes: nothing changes until approved', async () => {
    const ctx = context([item()]);
    const { llm } = scripted([
      { action: 'delega', args: { agente: 'prezzi', compito: 'ribassa i fermi' } },
      { action: 'articoli_fermi', args: {} },
      { action: 'imposta_prezzo', args: { id: 'a1', prezzo: 18 } },
      { final: 'Proposto Magnezone a 18€' },
      { final: '1) Approva il ribasso della Magnezone' },
    ]);
    const out = await runRoutine({ llm, ctx });
    expect(out.proposals.map((p) => p.tool)).toEqual(['imposta_prezzo']);
    expect(ctx.store[0].price).toBe(20);
  });
});

describe('guardrails', () => {
  it('negotiation price is computed in code and never under the minimum', async () => {
    const { evaluateOffer } = await import('../src/lib/agents/tools');
    expect(evaluateOffer(45, 35, 30)).toEqual({ decisione: 'rifiuta_e_controproponi', prezzo_da_proporre: 38 });
    expect(evaluateOffer(45, 35, 41)).toEqual({ decisione: 'accetta', prezzo_da_proporre: 41 });
    expect(evaluateOffer(45, 35, 36)).toEqual({ decisione: 'controproposta', prezzo_da_proporre: 41 });
    expect(evaluateOffer(20, undefined, 5).prezzo_da_proporre).toBe(17); // no minimum: at most -15%
  });

  it('an invalid risky call is bounced back to the model, not turned into a proposal', async () => {
    const ctx = context([item()]);
    const { llm, seen } = scripted([
      { action: 'delega', args: { agente: 'copywriter', compito: 'annuncio eBay' } },
      { action: 'riscrivi_annuncio', args: { id: 'a1', piattaforma: 'ebay', titolo: 'X' } },
      { final: 'eBay non è attivo' },
      { final: 'fatto' },
    ]);
    const out = await runRoutine({ llm, ctx });
    expect(out.proposals).toHaveLength(0);
    expect(seen[2].at(-1)!.content).toContain('piattaforma sconosciuta');
  });
});

describe('routine rules', () => {
  it('runs only when there is work, and only lowers stale items', async () => {
    const { routineNeeded } = await import('../src/lib/agents/tools');
    const fresh = item({ id: 'f1', createdAt: NOW - 2 * DAY });
    expect(routineNeeded([fresh], settings, NOW)).toBe(false);
    expect(routineNeeded([item()], settings, NOW)).toBe(true);
    const ctx = context([fresh]);
    const { llm, seen } = scripted([{ action: 'delega', args: { agente: 'prezzi', compito: 'x' } }, { action: 'imposta_prezzo', args: { id: 'f1', prezzo: 15 } }, { final: 'niente' }, { final: 'ok' }]);
    const out = await runRoutine({ llm, ctx });
    expect(out.proposals).toHaveLength(0);
    expect(seen[2].at(-1)!.content).toContain('solo gli articoli fermi');
  });
});

describe('search', () => {
  it('matches any word ignoring accents, and falls back to everything', async () => {
    const ctx = context([item({ title: 'Tarjeta Pokémon Magnezone EX' }), item({ id: 'b2', title: 'Zapatillas Nike', brand: 'Nike', keywords: [], category: 'Calzado' })]);
    const r = (await cercaArticoli.run({ testo: 'carta pokemon' }, ctx, undefined as never)) as any;
    expect(r.articoli.map((a: any) => a.id)).toEqual(['a1']);
    const none = (await cercaArticoli.run({ testo: 'lampada' }, ctx, undefined as never)) as any;
    expect(none.nessuna_corrispondenza).toBe(true);
    expect(none.totale).toBe(2);
  });
});
