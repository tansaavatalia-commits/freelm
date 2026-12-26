// Wikidata: CC0. Trame da Wikipedia in italiano: CC BY-SA 4.0, con attribuzione e link salvati nella scheda.
import { withSystem } from "../db";
import { clip } from "@/lib/text";
import { chunk, getJson } from "./http";
import { isAdult, mapGenres } from "./genres";
import { saveAnime, type AnimeInput } from "./save";

type Row = Record<string, { value: string } | undefined>;
const FORMATS: Record<string, string> = {
  Q63952888: "TV", Q11086742: "TV", Q117467261: "TV", Q20650540: "MOVIE", Q220898: "OVA", Q113687694: "OVA", Q113671041: "ONA", Q1047299: "ONA", Q104775758: "SPECIAL",
};
// Alcuni anime sono classificati con tipi generici: li riconosciamo perché hanno un identificativo di database anime (P8729).
const GENERIC: Record<string, string> = { Q581714: "TV", Q5398426: "TV", Q117467246: "TV", Q202866: "MOVIE", Q11424: "MOVIE", Q29168811: "MOVIE", Q24862: "SPECIAL" };
const formatOf = (types: string[]) => types.map((t) => FORMATS[t]).find(Boolean) ?? types.map((t) => GENERIC[t]).find(Boolean) ?? null;
const TYPES = Object.keys(FORMATS).map((q) => `wd:${q}`).join(" ");
// Manga, light novel, manhwa/webtoon, videogiochi. Non i classici: la fama dell'Odissea non è quella di "Ulisse 31".
export const SOURCES = ["Q21198342", "Q8274", "Q104213567", "Q747381", "Q562214", "Q74262765", "Q7889", "Q7058673"].map((q) => `wd:${q}`).join(" ");
export const sparql = async (query: string) =>
  (await getJson<{ results: { bindings: Row[] } }>("https://query.wikidata.org/sparql", {
    method: "POST", body: new URLSearchParams({ query }), headers: { accept: "application/sparql-results+json" },
  }))!.results.bindings;
export const qid = (u: string) => u.slice(u.lastIndexOf("/") + 1);
const split = (r: Row, k: string) => (r[k]?.value ?? "").split("¦").filter(Boolean);

type Fame = { own: number; source: number };
/** La serie eredita la fama del manga o romanzo d'origine (P144); film, OVA e speciali contano solo per la propria. */
export const popularity = (format: string, f: Fame | undefined) => (f ? f.own + (format === "TV" || format === "ONA" ? f.source : 0) : 0);
async function fame(minSitelinks: number, recentFrom: number): Promise<Map<string, Fame>> {
  const [known, sources, recent] = await Promise.all([
    sparql(`SELECT DISTINCT ?a ?s WHERE { { VALUES ?t {${TYPES}} ?a wdt:P31 ?t } UNION { ?a wdt:P8729 [] } ?a wikibase:sitelinks ?s. FILTER(?s >= ${minSitelinks}) }`),
    sparql(`SELECT DISTINCT ?a ?o_ ?s WHERE { VALUES ?t {${TYPES}} ?a wdt:P31 ?t; wdt:P144 ?o; wikibase:sitelinks ?o_. ?o wikibase:sitelinks ?s. FILTER(?s >= ${minSitelinks + 2}) FILTER EXISTS { ?o wdt:P31 ?k. VALUES ?k {${SOURCES}} } }`),
    sparql(`SELECT DISTINCT ?a ?s WHERE { VALUES ?t {${TYPES}} ?a wdt:P31 ?t; wikibase:sitelinks ?s; wdt:P580|wdt:P577 ?d. FILTER(YEAR(?d) >= ${recentFrom}) }`),
  ]);
  const out = new Map<string, Fame>();
  const add = (id: string, own: number, source: number) => { const f = out.get(id) ?? { own: 0, source: 0 }; out.set(id, { own: Math.max(f.own, own), source: Math.max(f.source, source) }); };
  for (const r of [...known, ...recent]) add(qid(r.a!.value), Number(r.s!.value), 0);
  for (const r of sources) add(qid(r.a!.value), Number(r.o_!.value), Number(r.s!.value));
  return out;
}
/** Molti anime condividono la voce di Wikipedia con il manga d'origine: se la scheda è senza trama la prende da lì. */
export async function fillPlots({ log = console.log } = {}) {
  const todo = await withSystem((tx) => tx.many<{ id: number; q: string }>("select id,external_ids->>'wikidata' q from anime where description='' and external_ids ? 'wikidata' and format in ('TV','ONA') order by base_popularity desc"));
  const rows: Row[] = [];
  for (const group of chunk(chunk(todo.map((t) => t.q), 200), 3)) rows.push(...(await Promise.all(group.map((g) => sparql(`SELECT ?a (SAMPLE(?n) AS ?wiki) WHERE { VALUES ?a {${g.map((q) => `wd:${q}`).join(" ")}} ?a wdt:P144 ?o. ?o wdt:P31 ?k. VALUES ?k {${SOURCES}} ?w schema:about ?o; schema:isPartOf <https://it.wikipedia.org/>; schema:name ?n } GROUP BY ?a`)))).flat());
  const wiki = new Map(rows.map((r) => [qid(r.a!.value), r.wiki!.value])), plots = await wikipediaIntros([...new Set(wiki.values())]);
  let n = 0;
  await withSystem(async (tx) => {
    for (const t of todo) {
      const w = wiki.get(t.q), text = w && plots.get(w);
      if (text) n += await tx.run("update anime set description=$2,description_credit=$3,description_url=$4 where id=$1 and description=''", [t.id, text, "Wikipedia, CC BY-SA 4.0 (voce dell'opera originale)", `https://it.wikipedia.org/wiki/${encodeURIComponent(w!.replace(/ /g, "_"))}`]);
    }
  });
  log(`Trame dall'opera originale: ${n} su ${todo.length} schede senza trama`);
}
/** Ricalcola solo l'ordine di popolarità, senza riscaricare le schede. */
export async function refreshPopularity({ minSitelinks = 6, recentFrom = 2025, log = console.log } = {}) {
  const f = await fame(minSitelinks, recentFrom);
  const n = await withSystem(async (tx) => {
    const rows = await tx.many<{ id: number; format: string; q: string }>("select id,format,external_ids->>'wikidata' q from anime where external_ids ? 'wikidata'");
    return tx.run("update anime a set base_popularity=x.p from unnest($1::int[],$2::int[]) x(id,p) where a.id=x.id", [rows.map((r) => r.id), rows.map((r) => popularity(r.format, f.get(r.q)))]);
  });
  log(`Popolarità aggiornata: ${n} titoli`);
}
export async function importWikidata({ minSitelinks = 6, recentFrom = 2025, limit = 3500, log = console.log } = {}) {
  const pop = await fame(minSitelinks, recentFrom), top = (f: Fame) => Math.max(f.own, f.source);
  const ids = [...pop].sort((x, y) => top(y[1]) - top(x[1])).slice(0, limit).map(([id]) => id);
  log(`Wikidata: ${ids.length} titoli selezionati`);

  const rows: Row[] = [];
  for (const group of chunk(chunk(ids, 150), 3)) rows.push(...(await Promise.all(group.map((g) => sparql(detail(g))))).flat());
  const items = rows.map((r) => toInput(r, pop)).filter((x): x is AnimeInput & { wiki?: string } => x !== null);

  const plots = await wikipediaIntros(items.map((i) => i.wiki).filter((w): w is string => Boolean(w)));
  log(`Wikipedia: ${plots.size} trame`);
  let saved = 0;
  for (const g of chunk(items, 100)) {
    await withSystem(async (tx) => {
      for (const i of g) {
        const text = i.wiki && plots.get(i.wiki);
        const url = `https://it.wikipedia.org/wiki/${encodeURIComponent((i.wiki ?? "").replace(/ /g, "_"))}`;
        if (await saveAnime(tx, { ...i, description: text ? { text, credit: "Wikipedia, CC BY-SA 4.0", url } : null })) saved++;
      }
    });
  }
  log(`Catalogo: ${saved} schede salvate`);
  return saved;
}

const detail = (ids: string[]) => `
SELECT ?a (SAMPLE(?it) AS ?lit) (SAMPLE(?en) AS ?len) (SAMPLE(?ja) AS ?lja) (SAMPLE(?ot) AS ?orig) (GROUP_CONCAT(DISTINCT ?ty;separator="¦") AS ?types)
 (GROUP_CONCAT(DISTINCT ?gl;separator="¦") AS ?genres) (GROUP_CONCAT(DISTINCT ?sl;separator="¦") AS ?studios) (SAMPLE(?dl) AS ?director) (GROUP_CONCAT(DISTINCT ?alt;separator="¦") AS ?alts)
 (MAX(?ep) AS ?eps) (MIN(?st) AS ?start) (MIN(?pub) AS ?published) (MAX(?en_) AS ?end) (SAMPLE(?du) AS ?dur)
 (SAMPLE(?cr) AS ?crunchy) (SAMPLE(?nf) AS ?netflix) (SAMPLE(?pv) AS ?prime) (SAMPLE(?dp) AS ?disney) (SAMPLE(?tm) AS ?tvmaze) (SAMPLE(?wt) AS ?wiki) WHERE {
 VALUES ?a { ${ids.map((i) => `wd:${i}`).join(" ")} } ?a wdt:P31 ?ty.
 OPTIONAL{?a rdfs:label ?it FILTER(LANG(?it)="it")} OPTIONAL{?a rdfs:label ?en FILTER(LANG(?en)="en")} OPTIONAL{?a rdfs:label ?ja FILTER(LANG(?ja)="ja")}
 OPTIONAL{?a wdt:P1476 ?ot FILTER(LANG(?ot)="ja")} OPTIONAL{?a skos:altLabel ?alt FILTER(LANG(?alt)="en")}
 OPTIONAL{?a wdt:P136/rdfs:label ?gl FILTER(LANG(?gl)="en")} OPTIONAL{?a wdt:P272/rdfs:label ?sl FILTER(LANG(?sl)="en")} OPTIONAL{?a wdt:P57/rdfs:label ?dl FILTER(LANG(?dl)="en")}
 OPTIONAL{?a wdt:P1113 ?ep} OPTIONAL{?a wdt:P580 ?st} OPTIONAL{?a wdt:P577 ?pub} OPTIONAL{?a wdt:P582 ?en_} OPTIONAL{?a wdt:P2047 ?du}
 OPTIONAL{?a wdt:P11330 ?cr} OPTIONAL{?a wdt:P1874 ?nf} OPTIONAL{?a wdt:P14440 ?pv} OPTIONAL{?a wdt:P7595 ?dp} OPTIONAL{?a wdt:P8600 ?tm}
 OPTIONAL{?w schema:about ?a; schema:isPartOf <https://it.wikipedia.org/>; schema:name ?wt} } GROUP BY ?a`;

export function toInput(r: Row, pop: Map<string, Fame>): (AnimeInput & { wiki?: string }) | null {
  const id = qid(r.a!.value), v = (k: string) => r[k]?.value;
  const raw = v("lit") ?? v("len") ?? v("lja"), title = raw && seriesTitle(raw), genres = split(r, "genres");
  const format = formatOf(split(r, "types").map(qid));
  if (!title || !format || isAdult(genres)) return null;
  const date = (s?: string) => (s && /^\d{4}-\d\d-\d\dT/.test(s) ? s.slice(0, 10) : null);
  const eps = Math.round(Number(v("eps"))) || null, dur = Math.round(Number(v("dur"))) || null;
  const links = [
    v("crunchy") && { platform: "Crunchyroll", url: `https://www.crunchyroll.com/series/${encodeURIComponent(v("crunchy")!)}` },
    v("netflix") && { platform: "Netflix", url: `https://www.netflix.com/title/${encodeURIComponent(v("netflix")!)}` },
    v("prime") && { platform: "Prime Video", url: `https://www.primevideo.com/detail/${encodeURIComponent(v("prime")!)}` },
    v("disney") && { platform: "Disney+", url: `https://www.disneyplus.com/movies/wd/${encodeURIComponent(v("disney")!)}` },
  ].filter((x): x is { platform: string; url: string } => Boolean(x));
  return {
    key: { name: "wikidata", id }, title, titleOriginal: v("orig") ?? v("lja") ?? null, titleAlt: [...new Set([v("len"), ...split(r, "alts")])].filter((t): t is string => !!t && t !== title),
    format, startDate: date(v("start")) ?? date(v("published")), endDate: date(v("end")), episodeCount: format === "MOVIE" ? null : eps, durationMin: dur && dur < 400 ? dur : null,
    director: v("director") ?? null, audio: ["ja"], popularity: popularity(format, pop.get(id)), genres: mapGenres(genres), studios: split(r, "studios").slice(0, 3),
    externalIds: v("tvmaze") ? { tvmaze: v("tvmaze")! } : {}, links, source: "Wikidata (CC0)", wiki: v("wiki"),
  };
}

/** Il testo semplice di Wikipedia lascia un "?" al posto del rimando sulle letture giapponesi: "(ナルト?, Naruto)". */
/** Alcune voci portano il nome della pagina-elenco: "Episodi di Shaman King (2021)" è la serie Shaman King (2021). */
export const seriesTitle = (t: string) => { const x = t.replace(/^episodi di /i, ""); return x === t ? t : x.charAt(0).toUpperCase() + x.slice(1); };
export const tidy = (t: string) => t.replace(/([ぁ-んァ-ヶ一-龯ー々])\?(?=[,);])/g, "$1");
async function wikipediaIntros(titles: string[]): Promise<Map<string, string>> {
  type Page = { title: string; extract?: string };
  const out = new Map<string, string>();
  for (const group of chunk(chunk(titles, 20), 4)) {
    await Promise.all(group.map(async (g) => {
      const q = new URLSearchParams({ action: "query", format: "json", formatversion: "2", prop: "extracts", exintro: "1", explaintext: "1", exlimit: "20", titles: g.join("|"), maxlag: "5" });
      const d = await getJson<{ query?: { pages: Page[]; normalized?: { from: string; to: string }[] } }>("https://it.wikipedia.org/w/api.php", { method: "POST", body: q });
      const back = new Map(d?.query?.normalized?.map((n) => [n.to, n.from]));
      for (const p of d?.query?.pages ?? []) if (p.extract && p.extract.length > 80) out.set(back.get(p.title) ?? p.title, clip(tidy(p.extract), 1100));
    }));
  }
  return out;
}
