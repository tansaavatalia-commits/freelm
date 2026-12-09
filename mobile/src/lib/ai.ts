/**
 * Photo → listing, using only free-tier AI providers (OpenAI-compatible endpoints).
 * Providers are tried in order; a rate limit, outage, timeout or unparsable answer
 * moves on to the next one (same idea as the freelm gateway in this repo).
 */
import { PLATFORMS } from './platforms';
import type { AiProviderConfig, Condition, ListingLang, PlatformId } from './types';

export const PROVIDER_INFO: Record<
  AiProviderConfig['id'],
  { name: string; url: string; defaultModel: string; signup: string; keyless?: boolean }
> = {
  rivendo: {
    name: 'AI integrata (gratis)',
    url: '/api/ai',
    defaultModel: 'auto',
    signup: '',
    keyless: true,
  },
  gemini: {
    name: 'Google Gemini',
    url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    defaultModel: 'gemini-flash-latest',
    signup: 'https://aistudio.google.com/apikey',
  },
  openrouter: {
    name: 'OpenRouter',
    url: 'https://openrouter.ai/api/v1/chat/completions',
    defaultModel: 'google/gemma-4-31b-it:free',
    signup: 'https://openrouter.ai/settings/keys',
  },
  groq: {
    name: 'Groq',
    url: 'https://api.groq.com/openai/v1/chat/completions',
    defaultModel: 'meta-llama/llama-4-scout-17b-16e-instruct',
    signup: 'https://console.groq.com/keys',
  },
};

/**
 * Where the built-in AI lives: the same site on the web build, otherwise the
 * deployed web app's address given at build time (EXPO_PUBLIC_RIVENDO_URL).
 */
let customBase = '';
/** Address typed in Settings (native app built without EXPO_PUBLIC_RIVENDO_URL). */
export function setAppBaseUrl(url: string) {
  customBase = normalizeBaseUrl(url) ?? '';
}
export function normalizeBaseUrl(url: string): string | null {
  const t = url.trim();
  if (!t) return null;
  const withScheme = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  try {
    const u = new URL(withScheme);
    return /\./.test(u.hostname) ? u.origin : null;
  } catch {
    return null;
  }
}
export function appBaseUrl(): string | null {
  const base =
    process.env.EXPO_PUBLIC_RIVENDO_URL ||
    customBase ||
    (typeof location !== 'undefined' && /^https?:/.test(location.origin) ? location.origin : '');
  return base ? base.replace(/\/$/, '') : null;
}

export function builtinAiUrl(): string | null {
  const base = appBaseUrl();
  return base ? `${base}/api/ai` : null;
}

export function providerUrl(p: AiProviderConfig): string | null {
  return p.id === 'rivendo' ? builtinAiUrl() : PROVIDER_INFO[p.id].url;
}

/** Enabled and able to answer (a key, or the built-in AI reachable). */
export function providerReady(p: AiProviderConfig): boolean {
  if (!p.enabled) return false;
  return PROVIDER_INFO[p.id].keyless ? !!providerUrl(p) : !!p.apiKey.trim();
}

export function providerHeaders(p: AiProviderConfig): Record<string, string> {
  if (p.id === 'rivendo') return { 'Content-Type': 'application/json', 'x-rivendo': '1' };
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${p.apiKey.trim()}`,
    ...(p.id === 'openrouter' ? { 'X-Title': 'Rivendo' } : {}),
  };
}

export const DEFAULT_PROVIDERS: AiProviderConfig[] = (
  ['gemini', 'openrouter', 'groq', 'rivendo'] as const
).map((id) => ({ id, apiKey: '', model: PROVIDER_INFO[id].defaultModel, enabled: true }));

const CONDITIONS: Condition[] = [
  'nuovo_con_cartellino',
  'nuovo_senza_cartellino',
  'ottime',
  'buone',
  'discrete',
];

export interface AiResult {
  title: string;
  description: string;
  category: string;
  brand: string;
  size: string;
  color: string;
  material: string;
  condition: Condition;
  keywords: string[];
  price: { min: number; recommended: number; max: number };
  parcel: 'piccolo' | 'medio' | 'grande';
  platforms: Partial<Record<PlatformId, { title?: string; description?: string }>>;
  /** Anything the AI could not see and the user should check (e.g. "taglia non visibile"). */
  warnings: string[];
}

export class AiError extends Error {
  constructor(
    message: string,
    public attempts: string[],
  ) {
    super(message);
  }
}

const LANG_NAMES: Record<ListingLang, string> = {
  es: 'spagnolo (castellano di Spagna)',
  ca: 'catalano',
  en: 'inglese',
  it: 'italiano',
  hr: 'croato',
};

const LANG_EN: Record<ListingLang, string> = {
  es: 'Spanish (Spain)',
  ca: 'Catalan',
  en: 'English',
  it: 'Italian',
  hr: 'Croatian',
};

export function buildPrompt(platforms: PlatformId[], hints: string, lang: ListingLang = 'es'): string {
  const per = platforms
    .map((id) => {
      const p = PLATFORMS[id];
      const t = p.titleMax ? `titolo max ${p.titleMax} caratteri` : 'nessun titolo (la prima riga della descrizione fa da titolo)';
      return `- "${id}" (${p.name}): ${t}; stile: ${p.style}`;
    })
    .join('\n');
  return `Sei un esperto di compravendita dell'usato in Spagna. Analizza le foto dell'articolo da vendere.
Identifica con precisione: tipo di articolo, marca (logo, etichette, cartellini), modello, taglia (leggila dall'etichetta se visibile), colore, materiale, condizioni (difetti visibili: macchie, usura, pilling, graffi).
Stima un prezzo realistico di vendita dell'usato sul mercato spagnolo in euro (guarda a Wallapop e Vinted Spagna) (non il prezzo da nuovo), basato su marca, condizioni e domanda.
${hints ? `Informazioni dal venditore (hanno la precedenza sulle foto): ${hints}\n` : ''}
Scrivi TITOLI, DESCRIZIONI, CATEGORIA, COLORE, MATERIALE e PAROLE CHIAVE in ${LANG_NAMES[lang]}, con i termini che usano davvero gli acquirenti ${lang === 'hr' ? 'in Croazia (es. "veličina", "tenisice", "dostava")' : 'in Spagna (es. "talla", "zapatillas", "envío")'}. Scrivi invece gli avvisi in "warnings" in italiano. Non inventare dettagli non visibili: se la taglia o la marca non si vedono lascia il campo vuoto e aggiungi un avviso in "warnings". Sii onesto sui difetti.
Per ogni piattaforma scrivi un titolo e una descrizione adatti:
${per}

Rispondi SOLO con un oggetto JSON valido, senza testo prima o dopo, con questa forma:
{"title":"titolo generico ricco di parole chiave","description":"descrizione generica","category":"es. Mujer > Calzado > Zapatillas","brand":"","size":"","color":"","material":"","condition":"${CONDITIONS.join('|')}","keywords":["parole chiave per la ricerca"],"price":{"min":0,"recommended":0,"max":0},"parcel":"piccolo|medio|grande","warnings":[],"platforms":{${platforms.map((id) => `"${id}":{"title":"","description":""}`).join(',')}}}

IMPORTANT / IMPORTANTE: every "title", "description", "category" and "keywords" value — including inside "platforms" — must be written in ${LANG_EN[lang]}, NOT in Italian. Only "warnings" are in Italian.`;
}

/** Extract and validate the JSON object from a model answer (tolerates ``` fences / prose). */
export function parseAiJson(text: string): AiResult {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('risposta senza JSON');
  const raw = JSON.parse(text.slice(start, end + 1));
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
  const num = (v: unknown) => {
    const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
  };
  const title = str(raw.title);
  if (!title) throw new Error('titolo mancante');
  let recommended = num(raw.price?.recommended ?? raw.price);
  let min = num(raw.price?.min);
  let max = num(raw.price?.max);
  if (!recommended) recommended = min && max ? Math.round((min + max) / 2) : min || max || 10;
  if (!min || min > recommended) min = Math.max(1, Math.round(recommended * 0.75));
  if (!max || max < recommended) max = Math.round(recommended * 1.3);
  const platforms: AiResult['platforms'] = {};
  if (raw.platforms && typeof raw.platforms === 'object') {
    for (const id of Object.keys(PLATFORMS) as PlatformId[]) {
      const p = raw.platforms[id];
      if (p && typeof p === 'object') platforms[id] = { title: str(p.title), description: str(p.description) };
    }
  }
  const parcel = ['piccolo', 'medio', 'grande'].includes(raw.parcel) ? raw.parcel : 'medio';
  return {
    title,
    description: str(raw.description),
    category: str(raw.category),
    brand: str(raw.brand),
    size: str(raw.size),
    color: str(raw.color),
    material: str(raw.material),
    condition: CONDITIONS.includes(raw.condition) ? raw.condition : 'buone',
    keywords: Array.isArray(raw.keywords) ? raw.keywords.map(str).filter(Boolean).slice(0, 15) : [],
    price: { min, recommended, max },
    parcel,
    platforms,
    warnings: Array.isArray(raw.warnings) ? raw.warnings.map(str).filter(Boolean) : [],
  };
}

type FetchLike = typeof fetch;

/**
 * Analyse photos (base64 JPEG, already resized) and write listings for `platforms`.
 * Tries every enabled provider with a key until one returns a valid answer.
 */
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | Record<string, unknown>[];
}

export interface ChatOptions<T> {
  fetch?: FetchLike;
  timeoutMs?: number;
  onAttempt?: (name: string) => void;
  maxTokens?: number;
  temperature?: number;
  /** Turns the text into a value; throwing moves on to the next provider. */
  parse?: (text: string) => T;
}

/**
 * One chat completion over the provider chain: providers are tried in order and a
 * rate limit, outage, timeout, error body or unparsable answer moves on to the next.
 * Shared by the photo analysis and the agents.
 */
export async function chatComplete<T = string>(
  messages: ChatMessage[],
  providers: AiProviderConfig[],
  opts: ChatOptions<T> = {},
): Promise<{ value: T; text: string; provider: string }> {
  const doFetch = opts.fetch ?? fetch;
  const usable = providers.filter(providerReady);
  if (!usable.length) {
    throw new AiError(
      "Nessuna AI attiva. In Impostazioni accendi l'AI integrata o aggiungi una chiave gratuita.",
      [],
    );
  }
  const attempts: string[] = [];
  for (const p of usable) {
    const info = PROVIDER_INFO[p.id];
    opts.onAttempt?.(info.name);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 90_000);
    try {
      const res = await doFetch(providerUrl(p)!, {
        method: 'POST',
        signal: ctrl.signal,
        headers: providerHeaders(p),
        body: JSON.stringify({
          model: p.model || info.defaultModel,
          temperature: opts.temperature ?? 0.4,
          max_tokens: opts.maxTokens ?? 3000,
          messages,
        }),
      });
      const bodyText = await res.text();
      if (!res.ok) {
        attempts.push(`${info.name}: ${describeStatus(res.status, bodyText)}`);
        continue;
      }
      const data = JSON.parse(bodyText);
      if (data.error) {
        attempts.push(`${info.name}: ${String(data.error.message ?? 'errore').slice(0, 120)}`);
        continue;
      }
      const text: string = data.choices?.[0]?.message?.content ?? '';
      const value = opts.parse ? opts.parse(text) : (text as unknown as T);
      return { value, text, provider: info.name };
    } catch (e) {
      const msg = e instanceof Error ? (e.name === 'AbortError' ? 'tempo scaduto' : e.message) : String(e);
      attempts.push(`${info.name}: ${msg}`);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new AiError(`L'AI non ha risposto:\n${attempts.join('\n')}`, attempts);
}

export async function analyzeItem(
  photosBase64: string[],
  platforms: PlatformId[],
  providers: AiProviderConfig[],
  hints = '',
  opts: { fetch?: FetchLike; timeoutMs?: number; onAttempt?: (name: string) => void; lang?: ListingLang } = {},
): Promise<{ result: AiResult; provider: string }> {
  const prompt = buildPrompt(platforms, hints.trim(), opts.lang ?? 'es');
  const content = [
    { type: 'text', text: prompt },
    ...photosBase64.slice(0, 4).map((b64) => ({
      type: 'image_url',
      image_url: { url: `data:image/jpeg;base64,${b64}` },
    })),
  ];
  try {
    const out = await chatComplete([{ role: 'user', content }], providers, { ...opts, parse: parseAiJson });
    return { result: out.value, provider: out.provider };
  } catch (e) {
    if (e instanceof AiError && e.attempts.length) {
      throw new AiError(`L'analisi AI non è riuscita:\n${e.attempts.join('\n')}`, e.attempts);
    }
    throw e;
  }
}

export function describeStatus(status: number, body: string): string {
  if (status === 401 || status === 403) return 'chiave non valida o senza permessi';
  if (status === 429) return /day|daily|giorn/i.test(body) ? 'quota giornaliera esaurita' : 'troppe richieste, riprova tra poco';
  if (status === 404) return 'modello non trovato (cambialo in Impostazioni)';
  if (status === 413) return 'foto troppo grandi';
  if (status >= 500) return 'servizio momentaneamente non disponibile';
  return `errore ${status}`;
}
