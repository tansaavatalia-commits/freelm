/**
 * Tools the Rivendo agents use on the shop's data. Pure: they work on an injected
 * AgentContext (the app wires it to the store), so they are unit-tested directly.
 * Tools that change data are `risky` and go through approval (see runtime.ts).
 * Guardrails live here, not in prompts: e.g. a price can never go below the item's
 * minimum price, whatever the model says.
 */
import {
  buildListing,
  computeStats,
  CONDITION_LABELS,
  fitTitle,
  markRemoved,
  markSold,
  netProceeds,
  pendingRemovals,
  staleItems,
} from '../listing';
import { isPlatformId, PLATFORMS } from '../platforms';
import type { MarketStats } from '../market';
import type { Item, PlatformId, Settings } from '../types';
import type { ToolSpec } from './runtime';

export interface AgentContext {
  items(): Item[];
  saveItem(item: Item): void;
  settings: Settings;
  now(): number;
  memory: { list(): string[]; add(note: string): void; remove(index: number): void };
  /** Unattended daily routine: tighter rules (e.g. only stale items get cheaper). */
  mode?: 'routine';
  /** Live market prices for a search (Wallapop), if available. */
  market?: (query: string) => Promise<MarketStats>;
}

/** Is there anything for the daily routine to do? (stale items or listings to remove) */
export function routineNeeded(items: Item[], settings: Settings, now: number): boolean {
  return staleItems(items, settings.staleDays, now).length > 0 || pendingRemovals(items).length > 0;
}

type Tool = ToolSpec<AgentContext>;
const DAY_MS = 86_400_000;

const STATUS: Record<Item['status'], string> = { bozza: 'bozza', in_vendita: 'in vendita', venduto: 'venduto' };

function need(args: Record<string, unknown>, key: string): string {
  const v = args[key];
  if (v === undefined || v === null || String(v).trim() === '') throw new Error(`manca "${key}"`);
  return String(v).trim();
}
function num(args: Record<string, unknown>, key: string): number {
  const n = Number(String(args[key] ?? '').replace(',', '.').replace(/[^\d.-]/g, ''));
  if (!Number.isFinite(n)) throw new Error(`"${key}" deve essere un numero`);
  return n;
}
function findItem(ctx: AgentContext, id: string): Item {
  const items = ctx.items();
  const item = items.find((i) => i.id === id) ?? items.find((i) => i.id.startsWith(id));
  if (!item) throw new Error(`articolo "${id}" non trovato: usa cerca_articoli per gli id`);
  return item;
}
function platformArg(args: Record<string, unknown>, key = 'piattaforma'): PlatformId {
  const raw = need(args, key).toLowerCase().replace(/\s+marketplace$/, '');
  const id = (Object.keys(PLATFORMS) as PlatformId[]).find((p) => p === raw || PLATFORMS[p].name.toLowerCase() === raw);
  if (!id || !isPlatformId(id)) throw new Error(`piattaforma sconosciuta. Usa: ${Object.keys(PLATFORMS).join(', ')}`);
  return id;
}
const fold = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const label = (item: Item) => `"${item.title || 'senza titolo'}"`;

function summary(item: Item, now: number) {
  const listed = (Object.keys(item.listings) as PlatformId[]);
  return {
    id: item.id,
    titolo: item.title,
    stato: STATUS[item.status],
    prezzo: item.price,
    prezzo_minimo: item.priceMin ?? null,
    costo: item.cost ?? null,
    giorni: Math.floor((now - item.createdAt) / DAY_MS),
    pubblicato_su: listed.filter((p) => item.listings[p]?.published),
    venduto_su: item.soldOn ?? null,
  };
}

/** Same rule as the dashboard's price drop: new base price, per-platform prices rebuilt. */
export function applyPrice(item: Item, price: number, settings: Settings, now: number): Item {
  const next: Item = { ...item, price, updatedAt: now, repricedAt: now };
  const listings: Item['listings'] = {};
  for (const pid of Object.keys(item.listings) as PlatformId[]) {
    listings[pid] = { ...item.listings[pid]!, price: buildListing(next, pid, settings).price };
  }
  return { ...next, listings };
}

export const cercaArticoli: Tool = {
  name: 'cerca_articoli',
  description: 'Elenca gli articoli (id, titolo, stato, prezzi, giorni, piattaforme). Filtri facoltativi',
  args: { testo: 'parole del titolo/marca (facoltativo)', stato: 'bozza | in_vendita | venduto (facoltativo)' },
  run: (args, ctx) => {
    const st = String(args.stato ?? '').toLowerCase().replace(' ', '_').trim();
    const pool = ctx.items().filter((i) => !st || i.status === st);
    // Any word matches, accents ignored, so "carta pokemon" finds "Tarjeta Pokémon".
    const words = fold(String(args.testo ?? '')).split(/\s+/).filter((w) => w.length > 2);
    const scored = pool
      .map((i) => {
        const hay = fold(`${i.title} ${i.brand} ${i.category} ${i.keywords.join(' ')} ${i.id}`);
        return { i, score: words.filter((w) => hay.includes(w)).length };
      })
      .filter((x) => !words.length || x.score > 0)
      .sort((a, b) => b.score - a.score);
    const found = scored.length ? scored.map((x) => x.i) : pool;
    const list = found.slice(0, 40).map((i) => summary(i, ctx.now()));
    return words.length && !scored.length
      ? { nessuna_corrispondenza: true, nota: 'nessun titolo corrisponde: ecco tutti gli articoli', totale: list.length, articoli: list }
      : { totale: list.length, articoli: list };
  },
};

export const dettaglioArticolo: Tool = {
  name: 'dettaglio_articolo',
  description: "Tutti i dati di un articolo e i suoi annunci per piattaforma",
  args: { id: 'id articolo' },
  run: (args, ctx) => {
    const i = findItem(ctx, need(args, 'id'));
    return {
      ...summary(i, ctx.now()),
      descrizione: i.description.slice(0, 600),
      categoria: i.category,
      marca: i.brand,
      taglia: i.size,
      colore: i.color,
      materiale: i.material,
      condizioni: CONDITION_LABELS[i.condition],
      parole_chiave: i.keywords,
      foto: i.photos.length,
      note: i.notes,
      annunci: Object.fromEntries(
        (Object.keys(i.listings) as PlatformId[]).map((p) => {
          const l = i.listings[p]!;
          return [p, { titolo: l.title, prezzo: l.price, pubblicato: l.published, da_rimuovere: !!l.needsRemoval, descrizione: l.description.slice(0, 400) }];
        }),
      ),
    };
  },
};

export const statistiche: Tool = {
  name: 'statistiche',
  description: 'Incassi, profitto, ROI, magazzino, mese corrente, vendite per piattaforma, ultimi 6 mesi',
  run: (_args, ctx) => {
    const s = computeStats(ctx.items(), ctx.now());
    return {
      incasso_totale: s.revenue,
      profitto_totale: s.profit,
      roi_percento: Math.round(s.roi * 100),
      venduti: s.soldCount,
      in_magazzino: s.stockCount,
      costo_magazzino: s.stockCost,
      valore_magazzino: s.stockValue,
      incasso_mese: s.monthRevenue,
      profitto_mese: s.monthProfit,
      giorni_medi_per_vendere: s.avgDaysToSell,
      per_piattaforma: s.byPlatform,
      profitto_mensile: s.monthly,
    };
  },
};

export const articoliFermi: Tool = {
  name: 'articoli_fermi',
  description: 'Articoli in vendita da troppo tempo senza ribasso, con un prezzo suggerito (-10%)',
  args: { giorni: 'soglia in giorni (facoltativo, default impostazioni)' },
  run: (args, ctx) => {
    const days = args.giorni !== undefined && args.giorni !== '' ? Math.max(1, num(args, 'giorni')) : ctx.settings.staleDays;
    return staleItems(ctx.items(), days, ctx.now()).map((s) => ({
      id: s.item.id,
      titolo: s.item.title,
      giorni_fermo: s.days,
      prezzo: s.item.price,
      prezzo_minimo: s.item.priceMin ?? null,
      costo: s.item.cost ?? null,
      prezzo_suggerito: s.suggestedPrice,
    }));
  },
};

export const daRimuovere: Tool = {
  name: 'da_rimuovere',
  description: 'Annunci ancora online di articoli già venduti altrove (rischio doppia vendita)',
  run: (_args, ctx) => pendingRemovals(ctx.items()).map(({ item, platform }) => ({ id: item.id, titolo: item.title, piattaforma: platform })),
};

export const piattaforme: Tool = {
  name: 'piattaforme',
  description: 'Piattaforme attive con commissioni, limiti di titolo/descrizione e stile',
  run: (_args, ctx) =>
    ctx.settings.platforms.map((p) => {
      const i = PLATFORMS[p];
      return { id: p, nome: i.name, commissione_percento: i.sellerFeePct * 100, commissione_fissa: i.sellerFeeFixed, titolo_max: i.titleMax, descrizione_max: i.descriptionMax, hashtag: i.hashtags, stile: i.style, ideale_per: i.bestFor };
    }),
};

export const calcolaNetto: Tool = {
  name: 'calcola_netto',
  description: 'Quanto incassi e guadagni vendendo a un prezzo su una piattaforma',
  args: { prezzo: 'prezzo di vendita in euro', piattaforma: 'id piattaforma', id: 'id articolo (facoltativo, per il profitto)' },
  run: (args, ctx) => {
    const price = num(args, 'prezzo');
    const p = platformArg(args);
    const net = netProceeds(price, p);
    const item = args.id ? findItem(ctx, String(args.id)) : null;
    return { prezzo: price, piattaforma: p, incasso_netto: net, profitto: item?.cost != null ? Math.round((net - item.cost) * 100) / 100 : null };
  },
};

export const impostaPrezzo: Tool = {
  name: 'imposta_prezzo',
  description: 'Cambia il prezzo base di un articolo (i prezzi per piattaforma si aggiornano). Mai sotto il prezzo minimo',
  args: { id: 'id articolo', prezzo: 'nuovo prezzo in euro' },
  risky: true,
  safe: (args, ctx) => {
    const item = ctx.items().find((i) => i.id === String(args.id));
    const p = Number(args.prezzo);
    return !!item && Number.isFinite(p) && Math.abs(p - item.price) <= item.price * 0.15;
  },
  summarize: (args, ctx) => {
    try {
      const i = findItem(ctx, String(args.id));
      return `Prezzo di ${label(i)}: €${i.price} → €${args.prezzo}`;
    } catch {
      return `Cambia prezzo di ${args.id} a €${args.prezzo}`;
    }
  },
  run: (args, ctx) => {
    const item = findItem(ctx, need(args, 'id'));
    const price = Math.round(num(args, 'prezzo'));
    if (price < 1) throw new Error('prezzo non valido');
    if (item.status === 'venduto') throw new Error("l'articolo è già venduto");
    if (item.priceMin && price < item.priceMin) throw new Error(`sotto il prezzo minimo (€${item.priceMin}): scegli almeno €${item.priceMin}`);
    if (ctx.mode === 'routine' && price < item.price && !staleItems(ctx.items(), ctx.settings.staleDays, ctx.now()).some((s) => s.item.id === item.id)) {
      throw new Error('nella routine si ribassano solo gli articoli fermi (vedi articoli_fermi)');
    }
    ctx.saveItem(applyPrice(item, price, ctx.settings, ctx.now()));
    return { ok: true, articolo: item.title, prima: item.price, dopo: price };
  },
};

export const impostaPrezzoMinimo: Tool = {
  name: 'imposta_prezzo_minimo',
  description: 'Imposta il prezzo minimo sotto cui non scendere mai (trattative e ribassi)',
  args: { id: 'id articolo', prezzo: 'prezzo minimo in euro' },
  risky: true,
  safe: (args, ctx) => {
    const item = ctx.items().find((i) => i.id === String(args.id));
    return !!item && Number(args.prezzo) <= item.price;
  },
  summarize: (args, ctx) => {
    try {
      return `Prezzo minimo di ${label(findItem(ctx, String(args.id)))}: €${args.prezzo}`;
    } catch {
      return `Prezzo minimo di ${args.id}: €${args.prezzo}`;
    }
  },
  run: (args, ctx) => {
    const item = findItem(ctx, need(args, 'id'));
    const min = Math.round(num(args, 'prezzo'));
    if (min < 0) throw new Error('prezzo non valido');
    ctx.saveItem({ ...item, priceMin: min, updatedAt: ctx.now() });
    return { ok: true, articolo: item.title, prezzo_minimo: min };
  },
};

export const riscriviAnnuncio: Tool = {
  name: 'riscrivi_annuncio',
  description: 'Sostituisce titolo e/o descrizione di un annuncio su una piattaforma (limiti di caratteri applicati)',
  args: { id: 'id articolo', piattaforma: 'id piattaforma', titolo: 'nuovo titolo (facoltativo)', descrizione: 'nuova descrizione (facoltativo)' },
  risky: true,
  safe: () => true,
  summarize: (args, ctx) => {
    let name = String(args.id);
    try {
      name = label(findItem(ctx, String(args.id)));
    } catch {
      // keep id
    }
    return `Nuovo annuncio ${args.piattaforma} per ${name}${args.titolo ? `: "${String(args.titolo).slice(0, 70)}"` : ''}`;
  },
  run: (args, ctx) => {
    const item = findItem(ctx, need(args, 'id'));
    const p = platformArg(args);
    const info = PLATFORMS[p];
    const current = item.listings[p] ?? buildListing(item, p, ctx.settings);
    const title = args.titolo ? (info.titleMax ? fitTitle(String(args.titolo), info.titleMax) : '') : current.title;
    const description = args.descrizione ? String(args.descrizione).slice(0, info.descriptionMax) : current.description;
    if (!args.titolo && !args.descrizione) throw new Error('serve "titolo" o "descrizione"');
    ctx.saveItem({ ...item, updatedAt: ctx.now(), listings: { ...item.listings, [p]: { ...current, title, description } } });
    return { ok: true, piattaforma: p, titolo: title, caratteri_descrizione: description.length };
  },
};

export const segnaVenduto: Tool = {
  name: 'segna_venduto',
  description: "Registra la vendita (le altre piattaforme diventano 'da rimuovere')",
  args: { id: 'id articolo', piattaforma: 'dove è stato venduto', prezzo: 'prezzo incassato' },
  risky: true,
  summarize: (args, ctx) => {
    try {
      return `Venduto ${label(findItem(ctx, String(args.id)))} su ${args.piattaforma} a €${args.prezzo}`;
    } catch {
      return `Venduto ${args.id} su ${args.piattaforma} a €${args.prezzo}`;
    }
  },
  run: (args, ctx) => {
    if (ctx.mode === 'routine') throw new Error("solo l'utente sa cosa ha venduto o rimosso: non proporlo nella routine");
    const item = findItem(ctx, need(args, 'id'));
    if (item.status === 'venduto') throw new Error('già venduto');
    const p = platformArg(args);
    const price = num(args, 'prezzo');
    const next = markSold(item, p, price, ctx.now());
    ctx.saveItem(next);
    const remove = (Object.keys(next.listings) as PlatformId[]).filter((x) => next.listings[x]?.needsRemoval);
    return { ok: true, da_rimuovere: remove };
  },
};

export const segnaRimosso: Tool = {
  name: 'segna_rimosso',
  description: "Segna che l'annuncio su una piattaforma è stato tolto",
  args: { id: 'id articolo', piattaforma: 'id piattaforma' },
  risky: true,
  summarize: (args) => `Annuncio ${args.piattaforma} di ${args.id} segnato come rimosso`,
  run: (args, ctx) => {
    if (ctx.mode === 'routine') throw new Error("solo l'utente sa cosa ha venduto o rimosso: non proporlo nella routine");
    const item = findItem(ctx, need(args, 'id'));
    const p = platformArg(args);
    ctx.saveItem(markRemoved(item, p, ctx.now()));
    return { ok: true };
  },
};

export const aggiungiNota: Tool = {
  name: 'aggiungi_nota',
  description: "Aggiunge una nota a un articolo (es. 'offerta di 20€ da Marta su Vinted')",
  args: { id: 'id articolo', nota: 'testo' },
  run: (args, ctx) => {
    const item = findItem(ctx, need(args, 'id'));
    const note = need(args, 'nota').slice(0, 300);
    ctx.saveItem({ ...item, notes: [item.notes, note].filter(Boolean).join('\n'), updatedAt: ctx.now() });
    return { ok: true };
  },
};

/** Deterministic negotiation rule, so the model can never go under the minimum. */
export function evaluateOffer(price: number, min: number | undefined, offer: number) {
  const floor = min && min > 0 ? min : Math.round(price * 0.85);
  if (offer >= price) return { decisione: 'accetta' as const, prezzo_da_proporre: price };
  if (offer >= price * 0.9 && offer >= floor) return { decisione: 'accetta' as const, prezzo_da_proporre: Math.ceil(offer) };
  const counter = Math.min(price, Math.max(floor, Math.ceil((offer + price) / 2)));
  return { decisione: offer >= floor ? ('controproposta' as const) : ('rifiuta_e_controproponi' as const), prezzo_da_proporre: counter };
}

export const valutaOfferta: Tool = {
  name: 'valuta_offerta',
  description: "Decide come rispondere a un'offerta: accetta o controproposta, con il prezzo esatto da proporre (rispetta il minimo)",
  args: { id: 'id articolo', offerta: "importo offerto dall'acquirente in euro" },
  run: (args, ctx) => {
    const item = findItem(ctx, need(args, 'id'));
    const offer = num(args, 'offerta');
    return { articolo: item.title, prezzo: item.price, offerta: offer, ...evaluateOffer(item.price, item.priceMin, offer), nota: 'Non rivelare il prezzo minimo.' };
  },
};

export const prezziMercato: Tool = {
  name: 'prezzi_mercato',
  description: 'Prezzi reali degli annunci simili su Wallapop (mediana, quartili, esempi). Usalo prima di decidere un prezzo',
  args: { ricerca: 'parole da cercare, es. "nike air max 90" (marca + modello, in spagnolo)' },
  run: async (args, ctx) => {
    if (!ctx.market) throw new Error('ricerca di mercato non disponibile qui');
    const m = await ctx.market(need(args, 'ricerca'));
    if (!m.count) return { annunci_trovati: 0, nota: 'nessun annuncio simile: prova parole più generiche' };
    return { annunci_trovati: m.count, mediana: m.median, fascia_centrale: [m.p25, m.p75], minimo: m.min, massimo: m.max, prezzo_consigliato: m.suggested, esempi: m.examples.slice(0, 5).map((e) => `${e.title} — €${e.price}`) };
  },
};

export const ricorda: Tool = {
  name: 'ricorda',
  description: "Salva in memoria una preferenza o un fatto utile per il futuro (es. 'non scendere mai sotto il 30% di margine')",
  args: { nota: 'cosa ricordare' },
  run: (args, ctx) => {
    const note = need(args, 'nota').slice(0, 200);
    if (ctx.memory.list().length >= 50) throw new Error('memoria piena: usa dimentica');
    ctx.memory.add(note);
    return { ok: true, memoria: ctx.memory.list().length };
  },
};

export const dimentica: Tool = {
  name: 'dimentica',
  description: 'Cancella una nota dalla memoria (numero da 1)',
  args: { numero: 'posizione della nota, da 1' },
  run: (args, ctx) => {
    const n = num(args, 'numero');
    const list = ctx.memory.list();
    if (n < 1 || n > list.length) throw new Error(`numero tra 1 e ${list.length}`);
    ctx.memory.remove(n - 1);
    return { ok: true };
  },
};

export const ALL_TOOLS: Tool[] = [
  prezziMercato, valutaOfferta, cercaArticoli, dettaglioArticolo, statistiche, articoliFermi, daRimuovere, piattaforme, calcolaNetto,
  impostaPrezzo, impostaPrezzoMinimo, riscriviAnnuncio, segnaVenduto, segnaRimosso, aggiungiNota, ricorda, dimentica,
];
