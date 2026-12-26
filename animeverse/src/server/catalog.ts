import type { Lang } from "@/i18n/core";
import { z } from "zod";
import { withActor, type Actor, type Tx } from "./db";
import { FORMAT, SEASON, SORT, STATUS, type Format, type Season, type Status } from "@/lib/labels";
import { norm } from "@/lib/text";

export type Card = {
  id: number; slug: string; title: string; title_original: string | null; format: Format; status: Status; year: number | null; episode_count: number | null;
  score: number | null; poster_url: string | null; genres: string[]; watchable: boolean; watch: WatchInfo | null;
};
/** Cosa si può guardare qui: numero di episodi, doppiaggio e sottotitoli italiani, primo episodio, video per l'anteprima. */
export type WatchInfo = { n: number; dub: boolean; sub: boolean; dub_en: boolean; sub_en: boolean; first_id: number | null; thumb: string | null };
export const CARD = `a.id,a.slug,a.title,a.title_original,a.format,a.status,a.year,a.episode_count,a.score::float,a.poster_url,
  array(select g.name from anime_genres ag join genres g on g.id=ag.genre_id where ag.anime_id=a.id order by g.id limit 3) as genres,
  a.id in (select app.watchable_anime()) as watchable,(select to_jsonb(w) from app.watch_info(a.id) w where w.n>0) as watch`;

const csv = z.preprocess((v) => (Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : []).filter(Boolean), z.array(z.string().max(60)).max(12));
const int = (min: number, max: number) => z.preprocess((v) => (v === "" || v == null ? undefined : Number(v)), z.number().int().min(min).max(max).optional()).catch(undefined);
const pick = <T extends string>(o: Record<T, string>) => z.preprocess((v) => (Array.isArray(v) ? v[0] : v) || undefined, z.enum(Object.keys(o) as [T, ...T[]]).optional()).catch(undefined);
const text = z.preprocess((v) => (Array.isArray(v) ? v[0] : v), z.string().trim().max(120).optional()).catch(undefined);

/** Filtri letti dalla query string: valori non validi vengono ignorati, mai un errore 500. */
export const filterSchema = z.object({
  q: text, genere: csv.catch([]), escludi: csv.catch([]), studio: text, anno: int(1900, 2100), dal: int(1900, 2100), al: int(1900, 2100),
  stagione: pick(SEASON), stato: pick(STATUS), formato: pick(FORMAT), lingua: text, episodi_min: int(1, 5000), episodi_max: int(1, 5000),
  tutti: z.preprocess((v) => v === "1", z.boolean()), ordina: pick(SORT), pagina: int(1, 500),
});
/** `guardabili` non arriva dall'indirizzo: il catalogo lo accende da solo, tranne nelle ricerche per nome e con `tutti=1`. */
export type Filters = z.infer<typeof filterSchema> & { guardabili?: boolean };
export const PAGE_SIZE = 36;

export function buildWhere(f: Partial<Filters>) {
  const where: string[] = ["true"], params: unknown[] = [];
  const add = (sql: string, v: unknown) => { params.push(v); where.push(sql.replaceAll("?", `$${params.length}`)); };
  if (f.q) add("(a.search_text like '%'||replace(replace(replace(app.norm(?::text),'\\','\\\\'),'%','\\%'),'_','\\_')||'%' or word_similarity(app.norm(?::text),a.search_text) > 0.55)", f.q);
  if (f.genere?.length) add("(select count(*) from anime_genres x join genres g on g.id=x.genre_id where x.anime_id=a.id and g.slug=any(?::text[])) = cardinality(?::text[])", [...new Set(f.genere)]);
  if (f.escludi?.length) add("not exists (select 1 from anime_genres x join genres g on g.id=x.genre_id where x.anime_id=a.id and g.slug=any(?::text[]))", f.escludi);
  if (f.studio) add("exists (select 1 from anime_studios x join studios s on s.id=x.studio_id where x.anime_id=a.id and (s.slug=? or app.norm(s.name) like '%'||app.norm(?)||'%'))", f.studio);
  if (f.anno) add("a.year=?", f.anno);
  if (f.dal) add("a.year>=?", f.dal);
  if (f.al) add("a.year<=?", f.al);
  if (f.stagione) add("a.season=?::anime_season", f.stagione);
  if (f.stato) add("a.status=?::anime_status", f.stato);
  if (f.formato) add("a.format=?::anime_format", f.formato);
  if (f.lingua) add("(?=any(a.audio_langs) or ?=any(a.subtitle_langs))", f.lingua);
  if (f.episodi_min) add("a.episode_count>=?", f.episodi_min);
  if (f.episodi_max) add("a.episode_count<=?", f.episodi_max);
  if (f.guardabili) where.push("a.id in (select app.watchable_anime())");
  return { where: where.join(" and "), params };
}
const ORDER: Record<string, string> = {
  popolari: "a.trend desc,a.base_popularity desc,a.id", valutazione: "a.rank_score desc,a.base_popularity desc,a.id", aggiornati: "a.updated_at desc,a.id",
  recenti: "a.start_date desc nulls last,a.id", titolo: "a.title,a.id",
};
export async function searchCatalog(actor: Actor, f: Partial<Filters>) {
  const { where, params } = buildWhere(f);
  const page = f.pagina ?? 1;
  let order = ORDER[f.ordina ?? "popolari"]!;
  if (f.q && !f.ordina) { params.push(norm(f.q)); order = `(a.id in (select app.watchable_anime())) desc, (a.search_text like $${params.length}||'%') desc, word_similarity($${params.length},a.search_text) desc, ${order}`; }
  return withActor(actor, async (tx) => {
    const total = (await tx.one<{ n: number }>(`select count(*)::int n from anime a where ${where}`, f.q && !f.ordina ? params.slice(0, -1) : params))!.n;
    const items = await tx.many<Card>(`select ${CARD} from anime a where ${where} order by ${order} limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE}`, params);
    return { items, total, page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
  });
}
export const suggest = (actor: Actor, q: string) => withActor(actor, (tx) => tx.many<Pick<Card, "slug" | "title" | "year" | "format">>(
  `select a.slug,a.title,a.year,a.format from anime a where ${buildWhere({ q }).where} order by (a.search_text like app.norm($1)||'%') desc, a.base_popularity desc limit 7`, [q]));

export const facets = (actor: Actor) => withActor(actor, async (tx) => ({
  genres: await tx.many<{ slug: string; name: string; n: number; ready: number }>("select g.slug,g.name,count(*)::int n,count(*) filter (where a.id in (select app.watchable_anime()))::int ready from genres g join anime_genres x on x.genre_id=g.id join anime a on a.id=x.anime_id group by g.id,g.slug,g.name order by n desc"),
  langs: (await tx.many<{ l: string }>("select distinct unnest(audio_langs||subtitle_langs) l from anime order by 1")).map((r) => r.l),
  studios: (await tx.many<{ name: string }>("select s.name from studios s join anime_studios x on x.studio_id=s.id group by s.id order by count(*) desc limit 80")).map((r) => r.name),
}));

export type AnimeDetail = Card & {
  title_alt: string[]; description: string; description_credit: string | null; description_url: string | null; season: Season | null; start_date: string | null; end_date: string | null;
  duration_min: number | null; age_rating: string | null; director: string | null; audio_langs: string[]; subtitle_langs: string[]; territories: string[]; banner_url: string | null; image_rights: string | null;
  trailer_url: string | null; score_count: number; base_popularity: number; metadata_source: string; is_published: boolean; updated_at: Date;
  all_genres: { slug: string; name: string }[]; studios: { slug: string; name: string }[]; links: { id: number; platform: string; url: string }[];
};
export const getAnime = (actor: Actor, slug: string) => withActor(actor, (tx) => tx.one<AnimeDetail>(`
  select a.*, ${CARD.replace("a.id,a.slug,", "")},
    coalesce((select jsonb_agg(jsonb_build_object('slug',g.slug,'name',g.name) order by g.id) from anime_genres x join genres g on g.id=x.genre_id where x.anime_id=a.id),'[]') all_genres,
    coalesce((select jsonb_agg(jsonb_build_object('slug',s.slug,'name',s.name)) from anime_studios x join studios s on s.id=x.studio_id where x.anime_id=a.id),'[]') studios,
    coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'platform',l.platform,'url',l.url) order by l.platform) from official_links l where l.anime_id=a.id),'[]') links
  from anime a where a.slug=$1`, [slug]));

/** Una scheda ha due indirizzi, uno per lingua: da quello dell'altra lingua si passa a quello giusto. */
export const otherSlug = (slug: string) => withActor(null, (tx) => tx.one<{ slug: string }>("select a.slug from anime a join public.anime p on p.id=a.id where p.slug=$1 or p.slug_en=$1", [slug]));
export type EpisodeRow = {
  id: number; season: number; season_title: string; number: number; title: string; synopsis: string; duration_sec: number | null; aired_at: Date | null; is_premium: boolean; playable: boolean; thumb: string | null;
  position_sec: number | null; progress_duration: number | null; completed: boolean | null;
};
export const EPISODES = `select e.id,s.number season,s.title season_title,e.number,e.title,e.synopsis,e.duration_sec,e.aired_at,e.is_premium,app.playable(e.id) playable,app.episode_thumb(e.id) thumb,
  w.position_sec,w.duration_sec progress_duration,w.completed from episodes e join seasons s on s.id=e.season_id left join watch_progress w on w.episode_id=e.id and w.user_id=app.uid()`;
export const getEpisodes = (actor: Actor, animeId: number, season?: number) => withActor(actor, async (tx) => {
  const seasons = await tx.many<{ number: number; title: string; n: number }>("select s.number,s.title,count(e.id)::int n from seasons s join episodes e on e.season_id=s.id where s.anime_id=$1 group by s.id,s.number,s.title order by s.number=0,s.number", [animeId]);
  const current = seasons.find((s) => s.number === season) ?? seasons[0];
  const items = current ? await tx.many<EpisodeRow>(`${EPISODES} where e.anime_id=$1 and s.number=$2 order by e.number`, [animeId, current.number]) : [];
  return { seasons, current: current?.number ?? null, items };
});

const list = (tx: Tx, tail: string, params: unknown[] = []) => tx.many<Card>(`select ${CARD} from anime a ${tail}`, params);
export type RecentEpisode = { id: number; number: number; season: number; title: string; aired_at: Date; slug: string; anime_title: string; poster_url: string | null; genres: string[]; playable: boolean };
export type HomeKey = "continue" | "featured" | "recent_episodes" | "for_you" | "season" | "weekly" | "watchable" | "watch_ita" | "watch_new" | "watch_full" | "popular" | "latest" | "my_list" | "upcoming" | "community";

export function currentSeason(d = new Date()): { season: Season; year: number } {
  const m = d.getUTCMonth();
  return { season: (["WINTER", "SPRING", "SUMMER", "FALL"] as const)[Math.floor(m / 3)]!, year: d.getUTCFullYear() };
}
/** Serie di cui si possono guardare tutti gli episodi. */
const WHOLE = "a.id in (select app.watchable_anime()) and a.episode_count>1 and (select w.n from app.watch_info(a.id) w)>=a.episode_count";
/** Schede richieste per nome, in italiano o in inglese: le guide citano sempre lo stesso indirizzo. */
export async function cardsBySlug(tx: Tx, slugs: string[]): Promise<Map<string, Card>> {
  if (!slugs.length) return new Map();
  const ids = await tx.many<{ id: number; slug: string; slug_en: string | null }>("select id,slug,slug_en from public.anime where slug=any($1::text[]) or slug_en=any($1::text[])", [slugs]);
  const cards = new Map((await list(tx, "where a.id=any($1::bigint[])", [ids.map((r) => r.id)])).map((c) => [String(c.id), c]));
  // Lo stesso nome può essere l'indirizzo italiano di un titolo e quello inglese di un altro: nelle guide vale l'inglese.
  return new Map(slugs.flatMap((s) => { const id = (ids.find((r) => r.slug_en === s) ?? ids.find((r) => r.slug === s))?.id, c = cards.get(String(id)); return c ? [[s, c] as const] : []; }));
}
export const rails = {
  popular: (tx: Tx) => list(tx, "where a.id in (select app.watchable_anime()) order by a.base_popularity desc,a.id limit 18"),
  season: (tx: Tx) => { const c = currentSeason(); return list(tx, "where a.year=$1 and a.season=$2::anime_season and a.id in (select app.watchable_anime()) order by a.base_popularity desc,a.id limit 18", [c.year, c.season]); },
  latest: (tx: Tx) => list(tx, "where a.start_date<=current_date and a.id in (select app.watchable_anime()) order by a.start_date desc,a.id limit 18"),
  upcoming: (tx: Tx) => list(tx, "where a.status='UPCOMING' order by a.start_date nulls last,a.base_popularity desc limit 18"),
  watchable: (tx: Tx) => list(tx, "where a.id in (select app.watchable_anime()) order by a.trend desc,a.base_popularity desc,a.id limit 24"),
  watch_ita: (tx: Tx) => list(tx, "where a.id in (select app.watchable_it()) order by (select w.dub from app.watch_info(a.id) w) desc,a.trend desc,a.year desc nulls last,a.id limit 24"),
  watch_eng: (tx: Tx) => list(tx, "where a.id in (select app.watchable_anime()) and (select w.dub_en from app.watch_info(a.id) w) order by a.trend desc,a.base_popularity desc,a.id limit 24"),
  watch_new: (tx: Tx) => list(tx, "where a.id in (select app.watchable_anime()) and a.year>=extract(year from now())-1 order by a.start_date desc nulls last,a.trend desc,a.id limit 24"),
  watch_full: (tx: Tx) => list(tx, `where ${WHOLE} order by a.id in (select app.watchable_it()) desc,a.trend desc,a.base_popularity desc,a.id limit 24`),
  featured: (tx: Tx) => list(tx, "order by (a.id in (select anime_id from banners where is_active and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now()))) desc,(a.status='AIRING') desc,a.base_popularity desc,a.id limit 12"),
  weekly: (tx: Tx) => list(tx, "join app.weekly_ranking(50) w on w.anime_id=a.id where a.id in (select app.watchable_anime()) order by w.points desc,a.id limit 10"),
  my_list: (tx: Tx) => list(tx, "join list_entries l on l.anime_id=a.id and l.user_id=app.uid() where l.status in ('PLANNED','WATCHING') order by l.updated_at desc limit 18"),
};
export const recentEpisodes = (tx: Tx) => tx.many<RecentEpisode>(`select * from (select distinct on (a.id) e.id,e.number,s.number season,e.title,e.aired_at,a.slug,a.title anime_title,a.poster_url,
  array(select g.name from anime_genres ag join genres g on g.id=ag.genre_id where ag.anime_id=a.id order by g.id limit 3) genres,app.playable(e.id) playable
  from episodes e join anime a on a.id=e.anime_id join seasons s on s.id=e.season_id where e.aired_at between now()-interval '10 days' and now() order by a.id,e.aired_at desc) x order by aired_at desc limit 16`);

export type Hero = { thumb: string | null; anime_id: number; slug: string; title: string; title_original: string | null; description: string; format: Format; year: number | null; episode_count: number | null; score: number | null; banner_url: string | null; genres: string[]; kicker: string; tagline: string; watch_id: number | null };
/** Prima i banner scelti in redazione, poi i titoli del momento che si possono guardare subito, poi quelli in corso. */
export async function heroes(tx: Tx, lang: Lang = "it"): Promise<Hero[]> {
  const cols = `a.id anime_id,a.slug,a.title,a.title_original,a.description,a.format,a.year,a.episode_count,a.score::float,a.banner_url,
    array(select g.name from anime_genres ag join genres g on g.id=ag.genre_id where ag.anime_id=a.id order by g.id limit 3) genres,
    (select e.id from episodes e join seasons s on s.id=e.season_id where e.anime_id=a.id and app.playable(e.id) order by s.number,e.number limit 1) watch_id,
    (select w.thumb from app.watch_info(a.id) w) thumb`;
  const own = await tx.many<Hero>(`select ${cols},b.kicker,b.tagline from banners b join anime a on a.id=b.anime_id where b.is_active and (b.starts_at is null or b.starts_at<=now()) and (b.ends_at is null or b.ends_at>now()) order by b.position,b.id limit 6`);
  const fill = (kicker: string, where: string, got: Hero[]) => got.length >= 6 ? Promise.resolve([]) : tx.many<Hero>(`select ${cols},${kicker} kicker,'' tagline from anime a where a.description<>'' and a.id<>all($1) and ${where} order by a.trend desc,a.base_popularity desc,a.id limit $2`, [got.map((h) => h.anime_id), 6 - got.length]);
  const now = [...own, ...(await fill(lang === "it" ? "(select case when w.dub then 'Da guardare ora, doppiato in italiano' when w.sub then 'Da guardare ora, sottotitoli in italiano' else 'Da guardare ora' end from app.watch_info(a.id) w)" : "(select case when w.sub_en then 'Da guardare ora, sottotitoli in inglese' else 'Da guardare ora, doppiato in inglese' end from app.watch_info(a.id) w)", lang === "it" ? "a.trend>0 and a.id in (select app.watchable_anime()) and coalesce(a.description_credit,'') not like '%inglese%'" : "a.trend>0 and exists (select 1 from app.watch_info(a.id) w where w.sub_en or w.dub_en)", own))];
  return now.length >= 3 ? now : [...now, ...(await fill("'In corso'", "a.status='AIRING'", now)).slice(0, 5 - now.length)];
}
export type Continue = { episode_id: number; number: number; season: number; episode_title: string; slug: string; title: string; poster_url: string | null; position_sec: number; duration_sec: number };
/** L'ultimo episodio lasciato a metà per serie, oppure il successivo se l'ultimo è finito. */
export const continueWatching = (tx: Tx) => tx.many<Continue>(`
  with last as (select distinct on (e.anime_id) e.anime_id,e.id,s.number sn,e.number en,w.completed,w.position_sec,w.duration_sec,w.updated_at
    from watch_progress w join episodes e on e.id=w.episode_id join seasons s on s.id=e.season_id where w.user_id=app.uid() order by e.anime_id,w.updated_at desc)
  select n.id episode_id,n.number,n.sn season,n.title episode_title,a.slug,a.title,a.poster_url,
    case when n.id=l.id then l.position_sec else 0 end position_sec,case when n.id=l.id then l.duration_sec else coalesce(n.duration_sec,1) end duration_sec
  from last l join anime a on a.id=l.anime_id join lateral (
    select e.id,e.number,s.number sn,e.title,e.duration_sec from episodes e join seasons s on s.id=e.season_id
    where e.anime_id=l.anime_id and app.playable(e.id) and ((not l.completed and e.id=l.id) or (l.completed and (s.number,e.number)>(l.sn,l.en))) order by s.number,e.number limit 1) n on true
  order by l.updated_at desc limit 12`);

export type CalendarItem = { id: number; number: number; season: number; title: string; aired_at: Date; slug: string; anime_title: string; mine: boolean; playable: boolean };
export const calendar = (actor: Actor, from: Date, days: number) => withActor(actor, (tx) => tx.many<CalendarItem>(`
  select e.id,e.number,s.number season,e.title,e.aired_at,a.slug,a.title anime_title,exists(select 1 from list_entries l where l.user_id=app.uid() and l.anime_id=a.id) mine,app.playable(e.id) playable
  from episodes e join anime a on a.id=e.anime_id join seasons s on s.id=e.season_id where e.aired_at>=$1 and e.aired_at<$1::timestamptz+make_interval(days=>$2) order by e.aired_at,a.title`, [from, days]));

export const WATCH_VIEWS = { tutti: "Tutti", intere: "Serie intere", doppiati: "Doppiati in italiano", italiano: "In italiano", inglese: "Sottotitoli in inglese", dub_inglese: "Doppiati in inglese", novita: "Novità", maratona: "10 episodi o più" } as const;
export type WatchView = keyof typeof WATCH_VIEWS;
const VIEW_SQL: Record<WatchView, string> = {
  tutti: "true", intere: WHOLE, doppiati: "(select w.dub from app.watch_info(a.id) w)", italiano: "a.id in (select app.watchable_it())", inglese: "(select w.sub_en from app.watch_info(a.id) w)", dub_inglese: "(select w.dub_en from app.watch_info(a.id) w)",
  novita: "a.year>=extract(year from now())-1", maratona: "(select w.n from app.watch_info(a.id) w)>=10",
};
export const watchList = (tx: Tx, view: WatchView) => list(tx, `where a.id in (select app.watchable_anime()) and ${VIEW_SQL[view]} order by a.trend desc,a.base_popularity desc,a.year desc nulls last,a.id limit 400`);
