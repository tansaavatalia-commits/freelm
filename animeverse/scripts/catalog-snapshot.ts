// Fotografia del catalogo pubblico (dati Wikidata CC0, Wikipedia e TVmaze CC BY-SA): un'installazione nuova parte già piena, senza ore di importazione.
//   npm run db:catalog            carica db/catalogo.json.gz se il catalogo è vuoto
//   npm run db:catalog -- --salva riscrive il file dal database attuale (mai dati degli utenti)
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import pg from "pg";

const FILE = path.join(import.meta.dirname, "../db/catalogo.json.gz");
const PUBLIC = "select id from anime where metadata_source<>'editoriale' and (metadata_source like 'Wikidata%' or metadata_source like 'TVmaze%')";
const TABLES: [string, string][] = [["genres", "true"], ["studios", "true"], ["anime", `id in (${PUBLIC})`], ["anime_genres", `anime_id in (${PUBLIC})`], ["anime_studios", `anime_id in (${PUBLIC})`], ["seasons", `anime_id in (${PUBLIC})`], ["episodes", `anime_id in (${PUBLIC})`], ["official_links", `anime_id in (${PUBLIC})`]];
const load = async () => JSON.parse(gunzipSync(await readFile(FILE)).toString()) as Record<string, Record<string, unknown>[]>;
const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
try {
  if (process.argv.includes("--salva")) {
    const out: Record<string, unknown> = {};
    // Voti e punteggi nascono dagli utenti: non si esportano.
    for (const [t, where] of TABLES) out[t] = (await c.query(`select jsonb_strip_nulls(to_jsonb(x) - array['search_text','score','score_count','rank_score','created_at','updated_at','is_premium']) r from ${t} x where ${where} order by 1`)).rows.map((r) => r.r);
    await writeFile(FILE, gzipSync(JSON.stringify(out), { level: 9 }));
    console.log(`Catalogo salvato: ${(out.anime as unknown[]).length} titoli.`);
  } else if ((await c.query("select 1 from anime where title_en is not null limit 1")).rowCount) console.log("Catalogo già presente: non tocco nulla.");
  else if ((await c.query("select 1 from anime where metadata_source<>'editoriale' limit 1")).rowCount) {
    // Catalogo di prima del sito in inglese: si aggiungono solo i testi inglesi, il resto non cambia.
    const r = await c.query(`update anime a set title_en=x.title_en,description_en=x.description_en,description_en_credit=x.description_en_credit,description_en_url=x.description_en_url,
      slug_en=case when exists (select 1 from anime o where o.id<>a.id and x.slug_en in (o.slug,o.slug_en)) then null else x.slug_en end from jsonb_populate_recordset(null::anime,$1::jsonb) x where x.slug=a.slug and x.title_en is not null`, [JSON.stringify((await load()).anime)]);
    console.log(`Testi inglesi aggiunti a ${r.rowCount} titoli.`);
  } else {
    const data = await load();
    await c.query("begin");
    for (const [t] of TABLES) {
      const rows = data[t] ?? [], cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
      if (!rows.length) continue;
      const list = cols.map((k) => `"${k}"`).join(",");
      // I generi possono già esistere dalla migrazione: gli altri inserimenti partono da tabelle vuote.
      for (let i = 0; i < rows.length; i += 2000) await c.query(`insert into ${t} (${list}) overriding system value select ${list} from jsonb_populate_recordset(null::${t}, $1::jsonb) on conflict do nothing`, [JSON.stringify(rows.slice(i, i + 2000))]);
      if (cols.includes("id")) await c.query(`select setval(pg_get_serial_sequence('${t}','id'),(select max(id) from ${t}))`);
    }
    await c.query("commit");
    console.log(`Catalogo caricato: ${data.anime!.length} titoli, ${data.episodes!.length} episodi.`);
  }
} finally { await c.end(); }
