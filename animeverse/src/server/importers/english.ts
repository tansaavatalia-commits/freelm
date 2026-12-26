// Versione inglese delle schede: titoli da Wikidata (CC0), trame da Wikipedia in inglese (CC BY-SA 4.0) con attribuzione e link.
import { withSystem } from "../db";
import { clip, slugify } from "@/lib/text";
import { chunk, getJson } from "./http";
import { seriesTitle, sparql, tidy, qid, SOURCES } from "./wikidata";

/** Le voci di Wikipedia tra parentesi ("Naruto (TV series)") servono solo a distinguerle. */
const plain = (s: string) => seriesTitle(s.replace(/ \((?:[^)]*(?:anime|TV series|film|OVA|series|manga|franchise|video game)[^)]*)\)$/i, "").trim());
const LATIN = /^[\p{Script=Latin}\p{N}\p{P}\p{S}\s]+$/u;

/** Toglie dalle trame le parentesi con pronuncia e titolo in giapponese: il titolo originale è già nella scheda. */
export const readable = (s: string) => s.replace(/\s*\((?=(?:[^()]|\([^()]*\))*(?:[ぁ-んァ-ヶ一-龯]|Japanese:|Hepburn:|lit\. |rgh\. ))(?:[^()]|\([^()]*\))*\)/g, "").replace(/\s*\( [^()]*\)/g, "").replace(/ +([,.;])/g, "$1").trim();

async function intros(titles: string[], each: (m: Map<string, string>) => Promise<void>) {
  for (const g of chunk(titles, 20)) {
    const q = new URLSearchParams({ action: "query", format: "json", formatversion: "2", prop: "extracts", exintro: "1", explaintext: "1", exlimit: "20", redirects: "1", titles: g.join("|"), maxlag: "5" });
    const d = await getJson<{ query?: { pages: { title: string; extract?: string }[]; normalized?: { from: string; to: string }[]; redirects?: { from: string; to: string }[] } }>("https://en.wikipedia.org/w/api.php", { method: "POST", body: q }, 12);
    const back = new Map<string, string[]>(), link = (to: string, from: string) => back.set(to, [...(back.get(to) ?? [to]), from]);
    for (const n of d?.query?.normalized ?? []) link(n.to, n.from);
    for (const r of d?.query?.redirects ?? []) for (const f of back.get(r.from) ?? [r.from]) link(r.to, f);
    const out = new Map<string, string>();
    for (const p of d?.query?.pages ?? []) if (p.extract && p.extract.length > 80) for (const t of back.get(p.title) ?? [p.title]) out.set(t, clip(readable(tidy(p.extract)), 1100));
    await each(out);
  }
}
export async function importEnglish({ log = console.log } = {}) {
  const all = await withSystem((tx) => tx.many<{ id: number; q: string; title: string }>("select id,external_ids->>'wikidata' q,title from anime where title_en is null and external_ids ? 'wikidata' order by trend desc,base_popularity desc"));
  let n = 0;
  for (const g of chunk(all, 200)) {
    const rows = await sparql(`SELECT ?a (SAMPLE(?l) AS ?en) (SAMPLE(?n) AS ?wiki) WHERE { VALUES ?a {${g.map((x) => `wd:${x.q}`).join(" ")}} OPTIONAL{?a rdfs:label ?l FILTER(LANG(?l)="en")} OPTIONAL{?w schema:about ?a; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?n} } GROUP BY ?a`);
    const by = new Map(rows.map((r) => [qid(r.a!.value), r]));
    await withSystem(async (tx) => { for (const x of g) {
      const r = by.get(x.q), raw = r?.en?.value ?? r?.wiki?.value, title = raw && LATIN.test(raw) ? plain(raw) : x.title;
      n += await tx.run("update anime set title_en=$2,external_ids=case when $3::text is null then external_ids else external_ids||jsonb_build_object('enwiki',$3::text) end where id=$1", [x.id, title, r?.wiki?.value ?? null]);
    } });
  }
  log(`Titoli in inglese: ${n}`);
  await slugs();

  // Senza voce propria: la trama è quella dell'opera originale, dichiarata come tale.
  const bare = await withSystem((tx) => tx.many<{ id: number; q: string }>("select id,external_ids->>'wikidata' q from anime where description_en is null and external_ids ? 'wikidata' and not external_ids ? 'enwiki' and not external_ids ? 'enwiki_source' and format in ('TV','ONA') order by trend desc,base_popularity desc"));
  for (const g of chunk(bare, 200)) {
    const rows = await sparql(`SELECT ?a (SAMPLE(?n) AS ?wiki) WHERE { VALUES ?a {${g.map((x) => `wd:${x.q}`).join(" ")}} ?a wdt:P144 ?o. ?o wdt:P31 ?k. VALUES ?k {${SOURCES}} ?w schema:about ?o; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?n } GROUP BY ?a`);
    const by = new Map(rows.map((r) => [qid(r.a!.value), r.wiki!.value]));
    await withSystem(async (tx) => { for (const x of g) if (by.has(x.q)) await tx.run("update anime set external_ids=external_ids||jsonb_build_object('enwiki_source',$2::text) where id=$1", [x.id, by.get(x.q)]); });
  }
  const todo = await withSystem((tx) => tx.many<{ id: number; own: string | null; src: string | null }>("select id,external_ids->>'enwiki' own,external_ids->>'enwiki_source' src from anime where description_en is null and (external_ids ? 'enwiki' or external_ids ? 'enwiki_source') order by trend desc,base_popularity desc"));
  const want = new Map<string, { id: number; own: boolean }[]>();
  for (const t of todo) { const k = t.own ?? t.src!; want.set(k, [...(want.get(k) ?? []), { id: t.id, own: Boolean(t.own) }]); }
  let plots = 0;
  await intros([...want.keys()], (m) => withSystem(async (tx) => { for (const [w, text] of m) for (const t of want.get(w) ?? [])
    plots += await tx.run("update anime set description_en=$2,description_en_credit=$3,description_en_url=$4 where id=$1 and description_en is null", [t.id, text, t.own ? "Wikipedia, CC BY-SA 4.0" : "Wikipedia, CC BY-SA 4.0 (article on the original work)", `https://en.wikipedia.org/wiki/${encodeURIComponent(w.replace(/ /g, "_"))}`]); }));
  await withSystem((tx) => tx.run("update anime set description_en=description,description_en_credit=replace(description_credit,' (in inglese)',''),description_en_url=description_url where description_en is null and description_credit like '%in inglese%'"));
  await withSystem(async (tx) => { for (const a of await tx.many<{ id: number; d: string }>("select id,description_en d from anime where description_en ~ '\\(( |[^)]*([ぁ-んァ-ヶ一-龯]|Japanese:|Hepburn:))'")) { const d = readable(a.d); if (d !== a.d) await tx.run("update anime set description_en=$2 where id=$1", [a.id, d]); } });
  log(`Trame in inglese: ${plots} su ${todo.length}`);
}
/** Indirizzi in inglese: solo dove cambiano davvero e senza scontrarsi con altri. */
async function slugs() {
  await withSystem(async (tx) => {
    const rows = await tx.many<{ id: number; slug: string; title: string; year: number | null; format: string }>("select id,slug,coalesce(title_en,title) title,year,format from anime where slug_en is null order by trend desc,base_popularity desc,id");
    const taken = new Set((await tx.many<{ s: string }>("select slug s from anime union select slug_en from anime where slug_en is not null")).map((r) => r.s));
    for (const r of rows) {
      const base = slugify(r.title); if (!base || base === r.slug || r.slug.startsWith(`${base}-q`)) continue;
      const s = [base, `${base}-${r.format.toLowerCase()}`, `${base}-${r.year}`].find((x) => !taken.has(x) && !x.endsWith("-null"));
      if (s) { taken.add(s); await tx.run("update anime set slug_en=$2 where id=$1", [r.id, s]); }
    }
  });
}
