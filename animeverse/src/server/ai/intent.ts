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
  [/azion|\baction|combatt|battagli|lott[ae]|scontr|menare|fight|battle/, ["azione"]], [/avventur|adventur|viaggi[oa] (?!nel tempo)/, ["avventura"]], [/commedi|comed|comic|divertent|ridere|umoris|funny|laugh/, ["commedia"]],
  [/drammatic|dram[am]|pianger|commovent|trist|\bsad\b|\bcry|emotional|tearjerk/, ["dramma"]], [/dark fantasy/, ["dark-fantasy"]], [/fantasy|magi[ae]\b|\bmagic\b|dragh|dragon/, ["fantasy"]], [/fantascien|sci-?fi|science fiction|spazi|\bspace|futur/, ["fantascienza"]],
  [/romantic|sentimental|amore|romance|love stor/, ["romance"]], [/myster|mister|giall|detective|investigat|whodunit/, ["mistero"]], [/horror|paur|spavent|scary|creepy/, ["horror"]], [/thriller|suspense|tensione/, ["thriller"]],
  [/psicologic|psychologic|mental|mind games?/, ["psicologico"]], [/soprannatural|supernatural|fantasmi|ghost|demon|spirit/, ["soprannaturale"]], [/scolastic|scuol|liceo|school/, ["scolastico"]], [/slice of life|quotidian|rilassant|tranquill|relax|cozy|cosy|calm/, ["slice-of-life"]],
  [/mecha|robot/, ["mecha"]], [/isekai|altro mondo|another world|reincarn/, ["isekai"]], [/sport|calcio|soccer|football|pallavolo|volleyball|basket|boxe|boxing|baseball|tennis/, ["sport"]], [/music|band\b|idol/, ["musica"]], [/storic|historical|samurai/, ["storico"]],
  [/maghett|mah[oō]u? sh[oō]jo|magical girl/, ["maho-shojo"]], [/post.?apocal/, ["post-apocalittico"]], [/cyberpunk/, ["cyberpunk"]], [/vampir/, ["vampiri"]], [/viaggi? nel tempo|time.travel|time loop/, ["viaggi-nel-tempo"]],
  [/harem/, ["harem"]], [/yuri/, ["yuri"]], [/yaoi|boys.? love/, ["boys-love"]], [/famigli|bambin|family|\bkids\b|children/, ["famiglia"]], [/militar|guerra|\bwars?\b/, ["militare"]],
];
const genresIn = (s: string) => [...new Set(WORDS.flatMap(([re, g]) => (re.test(s) ? g : [])))];

/** Interprete a regole per italiano e inglese: la ricerca conversazionale funziona anche senza AI. */
export function parseIntent(raw: string, year = new Date().getFullYear()): Intent {
  const s = norm(raw).replace(/[“”"«»]/g, '"').replace(/’/g, "'");
  const n = (re: RegExp) => { const m = s.match(re); return m ? Number(m[1]) : null; };
  const sim = raw.normalize("NFC").match(/(?:simil[ei] a|sullo stile di|stile|tipo|come|similar to|something like|shows? like|anime like|(?<!would )(?<!i.d )\blike(?! an? | to | some)|in the style of)\s+["“«]?([^,;.!?"”»]+?)["”»]?(?=\s+(?:con|ma|che|senza|e con|pero|però|di almeno|almeno|dove|with|but|that|and|without|at least|under)\b|[,;.!?"”»]|$)/i);
  const neg = [...s.matchAll(/(?:senza|niente|non voglio|evita|no|without|not|avoid)\s+([a-z' -]{3,40}?)(?=[,;.!?]|\s+(?:e|ma|con|and|but|with|from|in|that|del|nel)\s|$)/g)].map((m) => m[1]!).join(" ");
  const exclude = genresIn(neg);
  const body = (sim ? s.replace(norm(sim[1]!), " ") : s).replace(neg || "\0", " ");
  const decade = n(/anni '?(\d0)\b/) ?? n(/\b(?:19|20)?(\d0)'?s\b/), dec = decade === null ? null : decade < 50 ? 2000 + decade : 1900 + decade;
  const inYear = n(/\b(?:del|nel|uscit[oi] nel|from|in)\s+((?:19|20)\d\d)\b/);
  let min = n(/(?:almeno|minimo|piu di|oltre|at least|more than|over|minimum)\s+(\d{1,4})\s*(?:episod[ei]s?|puntate|ep)/), max = n(/(?:massimo|al massimo|meno di|non piu di|fino a|at most|under|less than|fewer than|up to|max(?:imum)?|no more than)\s+(\d{1,4})\s*(?:episod[ei]s?|puntate|ep)/);
  if (min === null && max === null) { if (/\b(brev[ei]|cort[aoi]|poch[ie] (episodi|puntate)|short|few episodes)\b/.test(s)) max = 13; else if (/\b(lung[aoh]+|tant[ie] (episodi|puntate)|long|many episodes)\b/.test(s)) min = 50; }
  return {
    similarTo: sim?.[1]?.trim() ?? null, genres: genresIn(body).filter((g) => !exclude.includes(g)), exclude, minEpisodes: min, maxEpisodes: max,
    yearFrom: dec ?? inYear ?? n(/(?:dopo il|dal|a partire dal|after|since)\s+((?:19|20)\d\d)/) ?? (/\b(recent[ei]?|nuov[aoi]|new|latest)\b/.test(s) ? year - 2 : null),
    yearTo: dec !== null ? dec + 9 : (inYear ?? n(/(?:prima del|fino al|before|until)\s+((?:19|20)\d\d)/)),
    format: /\bfilms?\b|\bmovies?\b|lungometragg/.test(s) ? "MOVIE" : /\bova\b/.test(s) ? "OVA" : /\bseries?\b|\bshows?\b|episod|puntate/.test(s) ? "TV" : null,
    status: /\b(conclus|finit|complet)[aoi]\b|\b(finished|completed?|ended)\b/.test(s) ? "FINISHED" : /in corso|in onda|airing|ongoing/.test(s) ? "AIRING" : /in arrivo|uscira|upcoming|coming soon/.test(s) ? "UPCOMING" : null,
    watchable: /guardar\w* (subito|qui|ora)|guardabil|disponibil\w* qui|watch\w* (it )?(right )?(now|here)|watchable|available here/.test(s), topic: null,
  };
}
/** L'AI arricchisce le regole; i numeri espliciti dell'utente restano quelli letti dalle regole. */
export const mergeIntent = (rules: Intent, ai: Intent): Intent => ({
  ...ai, similarTo: ai.similarTo ?? rules.similarTo, genres: [...new Set([...rules.genres, ...ai.genres])].slice(0, 5), exclude: [...new Set([...rules.exclude, ...ai.exclude])],
  minEpisodes: rules.minEpisodes ?? ai.minEpisodes, maxEpisodes: rules.maxEpisodes ?? ai.maxEpisodes, yearFrom: rules.yearFrom ?? ai.yearFrom, yearTo: rules.yearTo ?? ai.yearTo,
  format: rules.format ?? ai.format, status: rules.status ?? ai.status, watchable: rules.watchable || ai.watchable,
});
