// Episodi pubblicati dai titolari sui propri canali YouTube. L'elenco è in db/official-videos.json, controllato a mano.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { withSystem, type Tx } from "../db";
import { oembed, sameChannel } from "../youtube";
import { youtubeId } from "@/lib/youtube";
import { GENRES } from "./genres";

const episode = z.tuple([z.number().int().min(0), z.string().refine((s) => youtubeId(s) === s, "ID non valido"), z.string().max(300)]).or(z.tuple([z.number().int().min(0), z.string(), z.string().max(300), z.number().int().min(0), z.number().int().positive()]));
export const manifest = z.object({
  checked: z.string(), trending: z.array(z.string()), twins: z.array(z.tuple([z.string(), z.string()])),
  channels: z.record(z.string(), z.object({ name: z.string(), url: z.url(), holder: z.string(), until: z.string().optional() })),
  titles: z.record(z.string(), z.object({ title: z.string(), original: z.string().nullable(), year: z.number().nullable(), episodes: z.number().nullable(), genres: z.array(z.string()), format: z.string(), status: z.string(), count: z.number().int().positive().optional(), about: z.object({ it: z.string(), en: z.string() }).optional() })),
  series: z.array(z.object({ slug: z.string(), season: z.number().int().min(0), channel: z.string(), audio: z.string(), subs: z.array(z.string()), name: z.string().max(100).optional(), episodes: z.array(episode).min(1) })),
}).superRefine((m, c) => { for (const s of m.series) if (!m.channels[s.channel] || !m.titles[s.slug]) c.addIssue({ code: "custom", message: `${s.slug}: canale o scheda mancante` }); });
export type Manifest = z.infer<typeof manifest>;
export const loadManifest = async (file = path.join(import.meta.dirname, "../../../db/official-videos.json")) => manifest.parse(JSON.parse(await readFile(file, "utf8")));

/** Stesso titolo e anno da Wikidata e da TVmaze: resta la scheda in italiano, con gli episodi dell'altra. */
export async function mergeTwins(tx: Tx, extra: [string, string][] = []) {
  const pairs = await tx.many<{ keep: number; gone: number; slug: string }>(`select k.id keep,g.id gone,g.slug from anime k join anime g on app.norm(k.title)=app.norm(g.title) and k.year=g.year
    where k.metadata_source like 'Wikidata%' and g.metadata_source like 'TVmaze%' and k.format in ('TV','ONA') and g.format in ('TV','ONA')`);
  for (const [a, b] of extra) { const p = await tx.one<{ keep: number; gone: number; slug: string }>("select k.id keep,g.id gone,k.slug from anime k,anime g where k.slug=$1 and g.slug=$2", [a, b]); if (p) pairs.push(p); }
  for (const p of pairs) { await tx.run("select app.merge_anime($1,$2)", [p.keep, p.gone]); await tx.run("update anime set slug=$2 where id=$1", [p.keep, p.slug]); }
  return pairs.length;
}
const priority = (audio: string[], subs: string[], i: number) => (audio[0] === "it" ? 0 : subs.includes("it") ? 100 : 200) + Math.min(i, 99);

/** Idempotente: aggiunge ciò che manca, spegne ciò che è uscito dall'elenco, non tocca i testi scritti in redazione. */
export async function applyOfficial(m: Manifest, log: (s: string) => void = console.log) {
  let added = 0;
  const merged = await withSystem((tx) => mergeTwins(tx, m.twins));
  await withSystem(async (tx) => {
    await tx.run("select set_config('app.quiet','on',true)");
    const lic: Record<string, number> = {};
    for (const [k, c] of Object.entries(m.channels)) {
      const name = `Canale YouTube ufficiale: ${c.name}`, vals = [name, c.holder, c.url, `Video di ${c.name.replace(/ \(.*/, "")} su YouTube`, c.until ?? null];
      lic[k] = (await tx.one<{ id: number }>("update licenses set holder=$2,proof_url=$3,attribution=$4,ends_at=$5 where name=$1 and kind='EMBED' returning id", vals))?.id
        ?? (await tx.one<{ id: number }>("insert into licenses (name,kind,holder,proof_url,attribution,ends_at,watch_party_allowed) values ($1,'EMBED',$2,$3,$4,$5,false) returning id", vals))!.id;
    }
    const anime: Record<string, number> = {};
    for (const [slug, t] of Object.entries(m.titles)) {
      let id = (await tx.one<{ id: number }>("select id from anime where slug=$1", [slug]))?.id;
      if (!id) {
        id = (await tx.one<{ id: number }>("insert into anime (slug,title,title_original,format,status,year,episode_count,metadata_source) values ($1,$2,$3,$4::anime_format,$5::anime_status,$6,$7,'editoriale') returning id", [slug, t.title, t.original, t.format, t.status, t.year, t.episodes]))!.id;
        for (const g of t.genres) if (g in GENRES) await tx.run("with g as (insert into genres (slug,name) values ($2,$3) on conflict (slug) do update set name=excluded.name returning id) insert into anime_genres select $1,id from g on conflict do nothing", [id, g, GENRES[g as keyof typeof GENRES]]);
      }
      // `count` corregge il totale quando la fonte del catalogo è indietro o conta un'altra edizione.
      if (t.count) await tx.run("update anime set episode_count=$2 where id=$1 and episode_count is distinct from $2", [id, t.count]);
      // Trama scritta da noi per le schede nate da questo elenco: un testo già presente non si tocca.
      if (t.about) await tx.run("update anime set description=case when description='' then $2 else description end,description_en=coalesce(nullif(description_en,''),$3) where id=$1 and metadata_source='editoriale'", [id, t.about.it, t.about.en]);
      anime[slug] = id;
    }
    // Chi finisce gli episodi gratuiti di Crunchyroll deve trovare dove continuare: la ricerca, quando manca il link diretto.
    const cr = Object.keys(m.channels).filter((k) => m.channels[k]!.holder.startsWith("Crunchyroll"));
    for (const slug of new Set(m.series.filter((s) => cr.includes(s.channel)).map((s) => s.slug)))
      await tx.run("insert into official_links (anime_id,platform,url) select $1,'Crunchyroll',$2 where not exists(select 1 from official_links where anime_id=$1 and platform='Crunchyroll')", [anime[slug], `https://www.crunchyroll.com/it/search?q=${encodeURIComponent(m.titles[slug]!.title)}`]);
    const kept: number[] = [];
    for (const [i, s] of m.series.entries()) {
      const id = anime[s.slug]!, audio = s.audio.split(","), season = (await tx.one<{ id: number }>("insert into seasons (anime_id,number) values ($1,$2) on conflict (anime_id,number) do update set number=excluded.number returning id", [id, s.season]))!.id;
      if (s.name) await tx.run("update seasons set title=$2 where id=$1 and title=''", [season, s.name]);
      for (const [n, ref, title, start = null, end = null] of s.episodes) {
        const e = (await tx.one<{ id: number }>(`insert into episodes (anime_id,season_id,number,title,metadata_source) values ($1,$2,$3,$4,'YouTube') on conflict (season_id,number) do update set title=case when episodes.title='' then excluded.title else episodes.title end returning id`, [id, season, n, title]))!.id;
        // is_active non si tocca: se il controllo o la redazione ha spento un video, resta spento.
        const r = (await tx.one<{ id: number; fresh: boolean }>(`insert into video_sources (episode_id,license_id,provider,ref,priority,audio,subs,start_sec,end_sec) values ($1,$2,'YOUTUBE',$3,$4,$5,$6,$7,$8)
          on conflict (episode_id,provider,ref,(coalesce(start_sec,0))) do update set license_id=excluded.license_id,priority=excluded.priority,audio=excluded.audio,subs=excluded.subs,end_sec=excluded.end_sec returning id,(xmax=0) fresh`, [e, lic[s.channel], ref, priority(audio, s.subs, i), audio, s.subs, start, end]))!;
        kept.push(r.id); if (r.fresh) added++;
      }
    }
    await tx.run("delete from video_sources s using licenses l where l.id=s.license_id and l.id=any($1::int[]) and s.provider='YOUTUBE' and s.id<>all($2::int[]) and s.priority<1000", [Object.values(lic), kept]);
    await tx.run(`update anime a set audio_langs=array(select distinct x from unnest(a.audio_langs||q.audio) x order by 1),subtitle_langs=array(select distinct x from unnest(a.subtitle_langs||q.subs) x order by 1)
      from (select e.anime_id,array_agg(distinct au) filter (where au is not null) audio,array_agg(distinct su) filter (where su is not null) subs from video_sources s join episodes e on e.id=s.episode_id left join unnest(s.audio) au on true left join unnest(s.subs) su on true where s.provider='YOUTUBE' group by 1) q where a.id=q.anime_id`);
    await tx.run("update anime set trend=0 where trend<>0 and metadata_source is not null");
    await tx.run("update anime a set trend=100-t.n::int from unnest($1::text[]) with ordinality t(slug,n) where a.slug=t.slug", [m.trending]);
    // Il segnale di prova e il banner dimostrativo servono solo finché non c'è altro da guardare.
    await tx.run("update anime set is_published=false where slug='prova-tecnica'");
    await tx.run("update banners set is_active=false where anime_id=(select id from anime where slug='cinema-aperto-blender') and kicker='Guardalo ora, gratis'");
  });
  log(`Video ufficiali: ${added} nuovi, ${Object.keys(m.titles).length} titoli${merged ? `, ${merged} schede doppie unite` : ""}`);
  return { added, merged };
}

/** Ricontrolla che ogni video esista ancora, sia incorporabile e appartenga al canale dichiarato. */
export async function verifyOfficial(log: (s: string) => void = console.log, check = oembed) {
  const todo = await withSystem((tx) => tx.many<{ ref: string; channel: string }>("select distinct s.ref,l.proof_url channel from video_sources s join licenses l on l.id=s.license_id where s.provider='YOUTUBE'"));
  const off: string[] = [], on: string[] = []; let i = 0, unknown = 0;
  await Promise.all(Array.from({ length: 12 }, async () => { while (i < todo.length) { const t = todo[i++]!, r = await check(t.ref); if (r.state === "unknown") unknown++; else (r.state === "ok" && sameChannel(r.channel, t.channel) ? on : off).push(t.ref); } }));
  await withSystem(async (tx) => {
    await tx.run("update video_sources set checked_at=now() where provider='YOUTUBE' and ref=any($1::text[])", [on]);
    await tx.run("update video_sources set is_active=false,checked_at=now() where provider='YOUTUBE' and ref=any($1::text[])", [off]);
  });
  log(`Controllati ${todo.length} video: ${on.length} a posto, ${off.length} spenti${unknown ? `, ${unknown} da ricontrollare (YouTube non ha risposto)` : ""}${off.length ? `: ${off.join(", ")}` : ""}`);
  return { ok: on.length, off, unknown };
}
