import type { Tx } from "../db";
import { slugify } from "@/lib/text";
import { GENRES } from "./genres";

export type AnimeInput = {
  key: { name: "wikidata" | "tvmaze"; id: string };
  title: string; titleOriginal: string | null; titleAlt: string[]; format: string; startDate: string | null; endDate: string | null;
  episodeCount: number | null; durationMin: number | null; director: string | null; audio: string[]; popularity: number;
  genres: string[]; studios: string[]; externalIds: Record<string, string>; links: { platform: string; url: string }[];
  description?: { text: string; credit: string; url: string } | null; source: string;
};
const seasonSql = `case when $5::date is null then null else (array['WINTER','SPRING','SUMMER','FALL'])[ceil(extract(month from $5::date)/3.0)::int]::anime_season end`;

async function freeSlug(tx: Tx, base: string, id: string) {
  const s = slugify(base) || `anime-${id.toLowerCase()}`;
  return (await tx.one("select 1 from anime where slug = $1", [s])) ? `${s}-${id.toLowerCase()}`.slice(0, 100) : s;
}
/** Inserisce o aggiorna per id esterno. Le schede toccate a mano (metadata_source = 'editoriale') non vengono sovrascritte. */
export async function saveAnime(tx: Tx, a: AnimeInput): Promise<number | null> {
  const found = await tx.one<{ id: number; metadata_source: string }>(`select id, metadata_source from anime where external_ids->>'${a.key.name}' = $1`, [a.key.id]);
  if (found?.metadata_source === "editoriale") return found.id;
  const p = [a.title.slice(0, 300), a.titleOriginal, a.titleAlt.slice(0, 8), a.format, a.startDate, a.endDate, a.episodeCount, a.durationMin, a.director, a.audio, a.popularity,
    JSON.stringify({ ...a.externalIds, [a.key.name]: a.key.id }), a.source, a.description?.text ?? "", a.description?.credit ?? null, a.description?.url ?? null];
  const row = found
    ? await tx.one<{ id: number }>(`update anime set title=$1,title_original=$2,title_alt=$3,format=$4::anime_format,start_date=$5,end_date=$6,year=extract(year from $5::date),season=${seasonSql},
        episode_count=coalesce($7,episode_count),duration_min=coalesce($8,duration_min),director=$9,audio_langs=$10,base_popularity=$11,external_ids=external_ids||$12::jsonb,metadata_source=$13,
        description=case when $14='' then description else $14 end,description_credit=coalesce($15,description_credit),description_url=coalesce($16,description_url) where id=$17 returning id`, [...p, found.id])
    : await tx.one<{ id: number }>(`insert into anime (title,title_original,title_alt,format,start_date,end_date,year,season,episode_count,duration_min,director,audio_langs,base_popularity,external_ids,metadata_source,description,description_credit,description_url,slug)
        values ($1,$2,$3,$4::anime_format,$5,$6,extract(year from $5::date),${seasonSql},$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$15,$16,$17) returning id`, [...p, await freeSlug(tx, a.title, a.key.id)]);
  const id = row!.id;
  for (const g of a.genres) {
    await tx.run(`with g as (insert into genres (slug,name) values ($2,$3) on conflict (slug) do update set name=excluded.name returning id)
      insert into anime_genres select $1, id from g on conflict do nothing`, [id, g, GENRES[g] ?? g]);
  }
  for (const s of a.studios.filter((s) => slugify(s))) {
    await tx.run(`with s as (insert into studios (slug,name) values ($2,$3) on conflict (slug) do update set name=excluded.name returning id)
      insert into anime_studios select $1, id from s on conflict do nothing`, [id, slugify(s), s]);
  }
  for (const l of a.links) await tx.run("insert into official_links (anime_id,platform,url) values ($1,$2,$3) on conflict do nothing", [id, l.platform, l.url]);
  return id;
}
export type EpisodeInput = { season: number; number: number; title: string; airedAt: string | null; durationMin: number | null };
export async function saveEpisodes(tx: Tx, animeId: number, eps: EpisodeInput[], source: string) {
  for (const e of eps) {
    await tx.run(`with s as (insert into seasons (anime_id,number) values ($1,$2) on conflict (anime_id,number) do update set number=excluded.number returning id)
      insert into episodes (anime_id,season_id,number,title,aired_at,duration_sec,metadata_source) select $1,id,$3,$4,$5,$6,$7 from s
      on conflict (season_id,number) do update set title=excluded.title, aired_at=excluded.aired_at, duration_sec=coalesce(episodes.duration_sec,excluded.duration_sec)
      where episodes.metadata_source <> 'editoriale'`, [animeId, e.season, e.number, e.title, e.airedAt, e.durationMin ? e.durationMin * 60 : null, source]);
  }
}
/** Stato dedotto da date certe. Dove non basta, resta UNKNOWN invece di inventarlo. */
export const refreshStatus = (tx: Tx) => tx.run(`
  update anime a set status = x.s::anime_status from (
    select a.id, case
      when a.start_date > current_date then 'UPCOMING'
      when a.format <> 'MOVIE' and exists (select 1 from episodes e where e.anime_id=a.id and e.aired_at between now() and now()+interval '21 days') then 'AIRING'
      when a.format <> 'MOVIE' and a.external_ids->>'tvmaze_status' = 'Running' and a.start_date <= current_date then 'AIRING'
      when a.format = 'MOVIE' and a.start_date is not null then 'FINISHED'
      when a.end_date < current_date then 'FINISHED'
      when a.external_ids->>'tvmaze_status' = 'Ended' then 'FINISHED'
      when a.episode_count <= 64 and a.start_date + a.episode_count*7 + 60 < current_date then 'FINISHED'
      when a.start_date is null then case when a.external_ids->>'tvmaze_status' = 'In Development' then 'UPCOMING' else 'UNKNOWN' end
      when a.start_date > current_date - 100 then 'AIRING'
      else 'UNKNOWN' end as s from anime a where a.metadata_source <> 'editoriale') x
  where x.id = a.id and a.status::text is distinct from x.s`);
