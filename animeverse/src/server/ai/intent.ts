import { z } from "zod";
import { norm } from "@/lib/text";
import { GENRES } from "../importers/genres";

const num = z.number().int().positive().nullish().catch(null);
export const intentSchema = z.object({
  similarTo: z.string().trim().max(120).nullish().catch(null),
  genres: z.array(z.string()).catch([]), exclude: z.array(z.string()).catch([]),
  minEpisodes: num, maxEpisodes: num, yearFrom: num, yearTo: num,
  format: z.enum(["TV", "MOVIE", "OVA", "ONA", "SPECIAL"]).nullish().catch(null),
  status: z.enum(["AIRING", "FINISHED", "UPCOMING"]).nullish().catch(null),
  watchable: z.boolean().catch(false), topic: z.string().max(200).nullish().catch(null),
}).transform((i) => ({ ...i, genres: i.genres.filter((g) => g in GENRES), exclude: i.exclude.filter((g) => g in GENRES) }));
export type Intent = z.infer<typeof intentSchema>;

// Radici, non parole intere: "combattimenti", "combattere", "combatte" → azione
const WORDS: [RegExp, string[]][] = [
  [/azion|combatt|battagli|lott[ae]|scontr|menare/, ["azione"]], [/avventur|viaggi[oa] (?!nel tempo)/, ["avventura"]], [/commedi|comic|divertent|ridere|umoris/, ["commedia"]],
  [/drammatic|dramma|pianger|commovent|trist/, ["dramma"]], [/dark fantasy/, ["dark-fantasy"]], [/fantasy|magi[ae]\b|dragh/, ["fantasy"]], [/fantascien|sci-?fi|spazi|futur/, ["fantascienza"]],
  [/romantic|sentimental|amore|romance/, ["romance"]], [/myster|mister|giall|detective|investigat/, ["mistero"]], [/horror|paur|spavent/, ["horror"]], [/thriller|suspense|tensione/, ["thriller"]],
  [/psicologic|mental/, ["psicologico"]], [/soprannatural|fantasmi|demoni|spirit/, ["soprannaturale"]], [/scolastic|scuol|liceo/, ["scolastico"]], [/slice of life|quotidian|rilassant|tranquill/, ["slice-of-life"]],
  [/mecha|robot/, ["mecha"]], [/isekai|altro mondo|reincarn/, ["isekai"]], [/sport|calcio|pallavolo|basket|boxe|tennis/, ["sport"]], [/music|band\b|idol/, ["musica"]], [/storic|samurai/, ["storico"]],
  [/maghett|mah[oō]u? sh[oō]jo|magical girl/, ["maho-shojo"]], [/post.?apocal/, ["post-apocalittico"]], [/cyberpunk/, ["cyberpunk"]], [/vampir/, ["vampiri"]], [/viaggi? nel tempo/, ["viaggi-nel-tempo"]],
  [/harem/, ["harem"]], [/yuri/, ["yuri"]], [/yaoi|boys.? love/, ["boys-love"]], [/famigli|bambin/, ["famiglia"]], [/militar|guerra/, ["militare"]],
];
const genresIn = (s: string) => [...new Set(WORDS.flatMap(([re, g]) => (re.test(s) ? g : [])))];

/** Interprete a regole per italiano (e un po' di inglese): la ricerca conversazionale funziona anche senza AI. */
export function parseIntent(raw: string, year = new Date().getFullYear()): Intent {
  const s = norm(raw).replace(/[“”"«»]/g, '"').replace(/’/g, "'");
  const n = (re: RegExp) => { const m = s.match(re); return m ? Number(m[1]) : null; };
  const sim = raw.normalize("NFC").match(/(?:simil[ei] a|sullo stile di|stile|tipo|come|similar to|like)\s+["“«]?([^,;.!?"”»]+?)["”»]?(?=\s+(?:con|ma|che|senza|e con|pero|però|di almeno|almeno|dove|with|but)\b|[,;.!?"”»]|$)/i);
  const neg = [...s.matchAll(/(?:senza|niente|non voglio|evita|no)\s+([a-z' -]{3,40}?)(?=[,;.!?]|\s+(?:e|ma|con)\s|$)/g)].map((m) => m[1]!).join(" ");
  const exclude = genresIn(neg);
  const body = (sim ? s.replace(norm(sim[1]!), " ") : s).replace(neg || "\0", " ");
  const decade = n(/anni '?(\d0)\b/), dec = decade === null ? null : decade < 50 ? 2000 + decade : 1900 + decade;
  const inYear = n(/\b(?:del|nel|uscit[oi] nel)\s+((?:19|20)\d\d)\b/);
  let min = n(/(?:almeno|minimo|piu di|oltre|at least)\s+(\d{1,4})\s*(?:episodi|puntate|ep)/), max = n(/(?:massimo|al massimo|meno di|non piu di|fino a|at most)\s+(\d{1,4})\s*(?:episodi|puntate|ep)/);
  if (min === null && max === null) { if (/\b(brev[ei]|cort[aoi]|poch[ie] (episodi|puntate))\b/.test(s)) max = 13; else if (/\b(lung[aoh]+|tant[ie] (episodi|puntate))\b/.test(s)) min = 50; }
  return {
    similarTo: sim?.[1]?.trim() ?? null, genres: genresIn(body).filter((g) => !exclude.includes(g)), exclude, minEpisodes: min, maxEpisodes: max,
    yearFrom: dec ?? inYear ?? n(/(?:dopo il|dal|a partire dal)\s+((?:19|20)\d\d)/) ?? (/\b(recent[ei]|nuov[aoi])\b/.test(s) ? year - 2 : null),
    yearTo: dec !== null ? dec + 9 : (inYear ?? n(/(?:prima del|fino al)\s+((?:19|20)\d\d)/)),
    format: /\bfilm\b|lungometragg/.test(s) ? "MOVIE" : /\bova\b/.test(s) ? "OVA" : /\bserie\b|episodi|puntate/.test(s) ? "TV" : null,
    status: /\b(conclus|finit|complet)[aoi]\b/.test(s) ? "FINISHED" : /in corso|in onda/.test(s) ? "AIRING" : /in arrivo|uscira/.test(s) ? "UPCOMING" : null,
    watchable: /guardar\w* (subito|qui|ora)|guardabil|disponibil\w* qui/.test(s), topic: null,
  };
}
/** L'AI arricchisce le regole; i numeri espliciti dell'utente restano quelli letti dalle regole. */
export const mergeIntent = (rules: Intent, ai: Intent): Intent => ({
  ...ai, similarTo: ai.similarTo ?? rules.similarTo, genres: [...new Set([...rules.genres, ...ai.genres])].slice(0, 5), exclude: [...new Set([...rules.exclude, ...ai.exclude])],
  minEpisodes: rules.minEpisodes ?? ai.minEpisodes, maxEpisodes: rules.maxEpisodes ?? ai.maxEpisodes, yearFrom: rules.yearFrom ?? ai.yearFrom, yearTo: rules.yearTo ?? ai.yearTo,
  format: rules.format ?? ai.format, status: rules.status ?? ai.status, watchable: rules.watchable || ai.watchable,
});
