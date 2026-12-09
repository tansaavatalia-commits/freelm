/**
 * The Rivendo agent team: a director that plans and delegates, and five specialists
 * with their own tools and rules. Also: the autonomous daily routine and the
 * execution of approved proposals.
 */
import { delegateTool, parallelDelegateTool, run, type ApprovalRequest, type AgentSpec, type Approval, type AgentEvent, type Llm, type Proposal, type RunResult } from './runtime';
import {
  aggiungiNota,
  ALL_TOOLS,
  articoliFermi,
  calcolaNetto,
  cercaArticoli,
  daRimuovere,
  dettaglioArticolo,
  dimentica,
  impostaPrezzo,
  impostaPrezzoMinimo,
  piattaforme,
  prezziMercato,
  ricorda,
  riscriviAnnuncio,
  segnaRimosso,
  segnaVenduto,
  statistiche,
  valutaOfferta,
  type AgentContext,
} from './tools';

type Agent = AgentSpec<AgentContext>;

export const ANALISTA: Agent = {
  id: 'analista',
  name: 'Analista',
  role: `Analizzi i numeri del negozio: incassi, profitti, ROI, magazzino, cosa vende e dove. Rispondi con cifre precise prese dagli strumenti e una conclusione pratica (cosa fare).`,
  tools: [statistiche, cercaArticoli, dettaglioArticolo, articoliFermi, piattaforme, calcolaNetto, prezziMercato],
};

export const PREZZI: Agent = {
  id: 'prezzi',
  name: 'Stratega prezzi',
  role: `Decidi i prezzi. Prima di cambiare un prezzo guarda il mercato reale con prezzi_mercato (marca + modello). Se l'articolo è già sotto la fascia centrale del mercato NON ribassarlo: proponi piuttosto di alzarlo verso il prezzo consigliato. Regole: mai sotto il prezzo minimo; se c'è il costo, evita di vendere in perdita salvo richiesta esplicita; un articolo fermo oltre la soglia scende di circa il 10% (usa il prezzo suggerito); tieni conto delle commissioni (calcola_netto); prezzi tondi (12, 15, 19, 25…). Applica i cambi con imposta_prezzo, uno per articolo, e riassumi prima→dopo.`,
  tools: [cercaArticoli, dettaglioArticolo, articoliFermi, prezziMercato, piattaforme, calcolaNetto, impostaPrezzo, impostaPrezzoMinimo],
  maxSteps: 10,
};

export const COPYWRITER: Agent = {
  id: 'copywriter',
  name: 'Copywriter',
  role: `Migliori titoli e descrizioni degli annunci perché vendano di più. Scrivi nella lingua degli annunci dell'utente (di solito spagnolo di Spagna), rispettando titolo_max e descrizione_max di ogni piattaforma (piattaforme). Titolo: articolo + marca + modello/taglia + parola chiave forte. Descrizione: onesta (difetti inclusi), dettagli concreti, spedizione. Niente maiuscole urlate né emoji in eccesso. Salva con riscrivi_annuncio.`,
  tools: [cercaArticoli, dettaglioArticolo, piattaforme, riscriviAnnuncio],
  maxSteps: 10,
};

export const TRATTATIVE: Agent = {
  id: 'trattative',
  name: 'Negoziatore',
  role: `Gestisci i messaggi degli acquirenti. Trova l'articolo (cerca_articoli), leggi prezzo e prezzo minimo, poi scrivi la risposta da mandare NELLA LINGUA DELL'ACQUIRENTE (di solito spagnolo), cordiale e breve. Se c'è un'offerta usa SEMPRE valuta_offerta e proponi ESATTAMENTE il suo prezzo_da_proporre (mai un altro numero). Non rivelare mai il prezzo minimo. Per domande senza offerta (disponibilità, spedizione, taglia) rispondi con i dati dell'articolo. Registra le offerte con aggiungi_nota. Nella risposta finale metti: una riga di spiegazione in italiano, poi "RISPOSTA:" e il testo pronto da copiare.`,
  tools: [cercaArticoli, dettaglioArticolo, valutaOfferta, prezziMercato, calcolaNetto, aggiungiNota],
};

export const VENDITE: Agent = {
  id: 'vendite',
  name: 'Gestore vendite',
  role: `Gestisci il ciclo di vendita: registri le vendite (segna_venduto), tieni sotto controllo gli annunci da togliere dalle altre piattaforme per evitare doppie vendite (da_rimuovere) e li segni come rimossi quando l'utente conferma di averli tolti.`,
  tools: [cercaArticoli, dettaglioArticolo, segnaVenduto, daRimuovere, segnaRimosso],
};

export const SPECIALISTS: Agent[] = [ANALISTA, PREZZI, COPYWRITER, TRATTATIVE, VENDITE];

export const DIRETTORE: Agent = {
  id: 'direttore',
  name: 'Direttore',
  role: `Coordini un team di specialisti per gestire il negozio dell'utente. Per domande semplici usa direttamente gli strumenti; per compiti specifici delega: numeri → analista; prezzi e ribassi → prezzi; testi degli annunci → copywriter; messaggi di acquirenti e offerte → trattative; vendite e rimozioni → vendite. Per richieste complesse spezzale in passi: i compiti indipendenti affidali insieme con delega_in_parallelo (più veloce), quelli che dipendono uno dall'altro uno alla volta con delega; poi unisci i risultati. Quando l'utente esprime una preferenza duratura, salvala con ricorda. Nella risposta finale riporta quello che hanno fatto gli specialisti (incluse le azioni in attesa di approvazione) e, se serve, il testo pronto da copiare.`,
  tools: [delegateTool(SPECIALISTS), parallelDelegateTool(SPECIALISTS), statistiche, cercaArticoli, dettaglioArticolo, ricorda, dimentica],
  maxSteps: 10,
};

export const ROUTINE_GOAL = `Routine giornaliera del negozio. 1) Delega a "prezzi": per gli articoli fermi oltre la soglia confronta il prezzo con il mercato (prezzi_mercato) e proponi un ribasso solo se sono sopra il mercato; per gli articoli sotto il mercato proponi un aumento verso il prezzo consigliato (un imposta_prezzo per articolo, rispettando i minimi). 2) Controlla se ci sono annunci da togliere e ricordali all'utente (non segnare vendite o rimozioni: solo l'utente sa cosa ha venduto). 3) Controlla le bozze non ancora pubblicate. Le modifiche diventano PROPOSTE che l'utente approverà: nel riepilogo chiamale "proposte", non azioni fatte. Lavora solo sulle piattaforme attive dell'utente. Infine dammi un riepilogo breve con le 3 cose più importanti da fare oggi.`;

export const QUICK_PROMPTS = [
  'Come sta andando il negozio questo mese?',
  'Ribassa gli articoli fermi da troppo tempo',
  'Migliora i titoli degli annunci su Vinted',
  'Un acquirente mi scrive: "Hola, ¿me lo dejas en 10€?" — rispondi tu',
  'Cosa devo togliere dalle altre piattaforme?',
];

export interface TeamRunOptions {
  llm: Llm;
  ctx: AgentContext;
  approve?: (call: ApprovalRequest) => Promise<Approval> | Approval;
  onEvent?: (e: AgentEvent) => void;
  signal?: { aborted: boolean };
}

/**
 * Autonomy policy: with 'smart', calls the tool marks as safe (small price changes,
 * listing rewrites) are approved directly and `onAuto` is told; everything else asks.
 */
export function withAutonomy(
  level: 'ask' | 'smart',
  ask: (call: ApprovalRequest) => Promise<Approval> | Approval,
  onAuto?: (call: ApprovalRequest) => void,
): (call: ApprovalRequest) => Promise<Approval> | Approval {
  return (call) => {
    if (level === 'smart' && call.safe) {
      onAuto?.(call);
      return 'approve';
    }
    return ask(call);
  };
}

/** Same context with writes disabled, for dry-running risky calls. */
export function dryRunContext(ctx: AgentContext): AgentContext {
  return { ...ctx, saveItem: () => {}, memory: { list: ctx.memory.list, add: () => {}, remove: () => {} } };
}

export function askTeam(goal: string, o: TeamRunOptions): Promise<RunResult> {
  return run(DIRETTORE, goal, { ...o, dryRun: dryRunContext, memory: o.ctx.memory.list(), now: o.ctx.now });
}

/** Autonomous run: risky actions become proposals for the user to approve. */
export function runRoutine(o: Omit<TeamRunOptions, 'approve'>): Promise<RunResult> {
  return run(DIRETTORE, ROUTINE_GOAL, { ...o, ctx: { ...o.ctx, mode: 'routine' }, approve: () => 'propose', dryRun: dryRunContext, memory: o.ctx.memory.list(), now: o.ctx.now, budget: 40 });
}

/** Execute an approved proposal with the same tool (and guardrails) the agent asked for. */
export async function executeProposal(p: Proposal, ctx: AgentContext): Promise<unknown> {
  const tool = ALL_TOOLS.find((t) => t.name === p.tool);
  if (!tool) throw new Error(`strumento ${p.tool} non disponibile`);
  return tool.run(p.args, ctx, undefined as never);
}

export const AGENT_NAMES: Record<string, string> = Object.fromEntries(
  [DIRETTORE, ...SPECIALISTS].map((a) => [a.id, a.name]),
);
