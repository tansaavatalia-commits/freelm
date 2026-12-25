import { withActor, type Actor, type Tx } from "./db";
import { notFound, AppError } from "./errors";
import { CARD, type Card } from "./catalog";
import type { ListStatus } from "@/lib/labels";
import type { Viewer } from "./auth";

export type Entry = { status: ListStatus | null; is_favorite: boolean; score: number | null };
export const getEntry = (actor: Actor, animeId: number) => withActor(actor, async (tx): Promise<Entry> => ({
  status: null, is_favorite: false,
  ...(await tx.one<Entry>("select status,is_favorite from list_entries where user_id=app.uid() and anime_id=$1", [animeId])),
  score: (await tx.one<{ score: number }>("select score from ratings where user_id=app.uid() and anime_id=$1", [animeId]))?.score ?? null,
}));
const activity = (tx: Tx, kind: string, animeId: number | null, link: string, label = "") => tx.run(
  `insert into activities (user_id,kind,anime_id,link,label) select app.uid(),$1,$2::int,$3,$4
   where not exists (select 1 from activities where user_id=app.uid() and kind=$1 and link=$3 and created_at>now()-interval '30 days')`, [kind, animeId, link, label]);

export const setStatus = (v: Viewer, animeId: number, status: ListStatus | null) => withActor(v, async (tx) => {
  const a = await tx.one<{ slug: string }>("select slug from anime where id=$1", [animeId]);
  if (!a) throw notFound("Anime");
  if (status) await tx.run("insert into list_entries (user_id,anime_id,status) values ($1,$2,$3::list_status) on conflict (user_id,anime_id) do update set status=excluded.status", [v.id, animeId, status]);
  else {
    await tx.run("delete from list_entries where user_id=$1 and anime_id=$2 and not is_favorite", [v.id, animeId]);
    await tx.run("update list_entries set status=null where user_id=$1 and anime_id=$2", [v.id, animeId]);
  }
  if (status === "COMPLETED") await activity(tx, "COMPLETED", animeId, `/anime/${a.slug}`);
  return a.slug;
});
export const setFavorite = (v: Viewer, animeId: number, on: boolean) => withActor(v, async (tx) => {
  const a = await tx.one<{ slug: string }>("select slug from anime where id=$1", [animeId]);
  if (!a) throw notFound("Anime");
  if (on) {
    await tx.run("insert into list_entries (user_id,anime_id,is_favorite) values ($1,$2,true) on conflict (user_id,anime_id) do update set is_favorite=true", [v.id, animeId]);
    await activity(tx, "FAVORITE", animeId, `/anime/${a.slug}`);
  } else {
    await tx.run("delete from list_entries where user_id=$1 and anime_id=$2 and status is null", [v.id, animeId]);
    await tx.run("update list_entries set is_favorite=false where user_id=$1 and anime_id=$2", [v.id, animeId]);
  }
  return a.slug;
});
export const setScore = (v: Viewer, animeId: number, score: number | null) => withActor(v, (tx) => score === null
  ? tx.run("delete from ratings where user_id=$1 and anime_id=$2", [v.id, animeId])
  : tx.run("insert into ratings (user_id,anime_id,score) values ($1,$2,$3) on conflict (user_id,anime_id) do update set score=excluded.score,updated_at=now()", [v.id, animeId, score]));

export type LibraryItem = Card & { entry_status: ListStatus | null; is_favorite: boolean; my_score: number | null; seen: number; updated_at: Date };
export const library = (v: Viewer, filter: ListStatus | "FAVORITE") => withActor(v, (tx) => tx.many<LibraryItem>(`
  select ${CARD},l.status entry_status,l.is_favorite,r.score my_score,l.updated_at,
    (select count(*)::int from watch_progress w join episodes e on e.id=w.episode_id where w.user_id=l.user_id and e.anime_id=a.id and w.completed) seen
  from list_entries l join anime a on a.id=l.anime_id left join ratings r on r.user_id=l.user_id and r.anime_id=a.id
  where l.user_id=app.uid() and ${filter === "FAVORITE" ? "l.is_favorite" : "l.status=$1::list_status"} order by l.updated_at desc limit 300`, filter === "FAVORITE" ? [] : [filter]));
export const libraryCounts = (v: Viewer) => withActor(v, async (tx) => Object.fromEntries((await tx.many<{ k: string; n: number }>(
  "select status::text k,count(*)::int n from list_entries where user_id=app.uid() and status is not null group by 1 union all select 'FAVORITE',count(*)::int from list_entries where user_id=app.uid() and is_favorite")).map((r) => [r.k, r.n])) as Record<string, number>);

// ── Progressi e cronologia ──
/** Completato oltre il 92% o quando iniziano i titoli di coda. */
export function isCompleted(position: number, duration: number, outroStart?: number | null) {
  return position >= Math.min(duration * 0.92, outroStart && outroStart > duration * 0.5 ? outroStart : Infinity);
}
export const saveProgress = (v: Viewer, p: { episodeId: number; position: number; duration: number; watched: number }) => withActor(v, async (tx) => {
  const e = await tx.one<{ anime_id: number; outro_start: number | null }>("select anime_id,outro_start from episodes where id=$1 and app.playable(id)", [p.episodeId]);
  if (!e) throw notFound("Episodio");
  const done = isCompleted(p.position, p.duration, e.outro_start);
  await tx.run(`insert into watch_progress (user_id,episode_id,position_sec,duration_sec,completed) values ($1,$2,$3,$4,$5)
    on conflict (user_id,episode_id) do update set position_sec=excluded.position_sec,duration_sec=excluded.duration_sec,completed=watch_progress.completed or excluded.completed,updated_at=now()`,
    [v.id, p.episodeId, Math.floor(p.position), Math.ceil(p.duration), done]);
  if (v.prefs.history) await tx.run(`insert into watch_history (user_id,episode_id,seconds) values ($1,$2,$3)
    on conflict (user_id,episode_id,day) do update set seconds=watch_history.seconds+excluded.seconds,updated_at=now()`, [v.id, p.episodeId, Math.floor(p.watched)]);
  // Primo play: la serie entra "In visione". Finiti tutti gli episodi guardabili di una serie conclusa: "Completato".
  await tx.run(`insert into list_entries (user_id,anime_id,status) values ($1,$2,'WATCHING') on conflict (user_id,anime_id) do update set status='WATCHING'
    where list_entries.status is null or list_entries.status in ('PLANNED','PAUSED')`, [v.id, e.anime_id]);
  if (done) await tx.run(`update list_entries l set status='COMPLETED' from anime a where l.user_id=$1 and l.anime_id=$2 and a.id=l.anime_id and a.status='FINISHED' and l.status='WATCHING'
    and not exists (select 1 from episodes x where x.anime_id=a.id and not exists (select 1 from watch_progress w where w.user_id=$1 and w.episode_id=x.id and w.completed))`, [v.id, e.anime_id]);
  return { completed: done };
});
export type HistoryItem = { id: number; day: string; episode_id: number; number: number; season: number; title: string; slug: string; anime_title: string; poster_url: string | null; seconds: number; position_sec: number | null; duration_sec: number | null };
export const history = (v: Viewer) => withActor(v, (tx) => tx.many<HistoryItem>(`select h.id,h.day,h.episode_id,e.number,s.number season,e.title,a.slug,a.title anime_title,a.poster_url,h.seconds,w.position_sec,w.duration_sec
  from watch_history h join episodes e on e.id=h.episode_id join seasons s on s.id=e.season_id join anime a on a.id=e.anime_id left join watch_progress w on w.user_id=h.user_id and w.episode_id=h.episode_id
  where h.user_id=app.uid() order by h.updated_at desc limit 200`));
export const clearHistory = (v: Viewer, id?: number) => withActor(v, async (tx) => {
  if (id) await tx.run("delete from watch_history where user_id=$1 and id=$2", [v.id, id]);
  else { await tx.run("delete from watch_history where user_id=$1", [v.id]); await tx.run("delete from watch_progress where user_id=$1", [v.id]); }
});

// ── Liste personalizzate ──
export const LIST_LIMIT = { free: 5, premium: 100, items: 200 };
export type CustomList = { id: string; user_id: string; title: string; description: string; is_public: boolean; n: number; username: string; display_name: string; updated_at: Date };
const LISTS = `select l.*,p.username,p.display_name,(select count(*)::int from custom_list_items i where i.list_id=l.id) n from custom_lists l left join profiles p on p.user_id=l.user_id`;
export const myLists = (v: Viewer, animeId?: number) => withActor(v, (tx) => tx.many<CustomList & { has: boolean }>(
  `${LISTS.replace("select l.*", "select l.*,exists(select 1 from custom_list_items x where x.list_id=l.id and x.anime_id=$1) has")} where l.user_id=app.uid() order by l.updated_at desc`, [animeId ?? null]));
export const getList = (actor: Actor, id: string) => withActor(actor, async (tx) => {
  const l = await tx.one<CustomList>(`${LISTS} where l.id=$1`, [id]);
  return l && { ...l, items: await tx.many<Card & { note: string }>(`select ${CARD},i.note from custom_list_items i join anime a on a.id=i.anime_id where i.list_id=$1 order by i.position,i.added_at`, [id]) };
});
export const saveList = (v: Viewer, d: { id?: string; title: string; description: string; isPublic: boolean }) => withActor(v, async (tx) => {
  if (d.id) {
    if (!(await tx.run("update custom_lists set title=$1,description=$2,is_public=$3 where id=$4 and user_id=$5", [d.title, d.description, d.isPublic, d.id, v.id]))) throw notFound("Lista");
    return d.id;
  }
  const n = (await tx.one<{ n: number }>("select count(*)::int n from custom_lists where user_id=$1", [v.id]))!.n, max = v.isPremium ? LIST_LIMIT.premium : LIST_LIMIT.free;
  if (n >= max) throw new AppError(`Hai raggiunto il limite di ${max} liste${v.isPremium ? "" : ". Con Premium arrivi a 100"}.`, 403);
  const id = (await tx.one<{ id: string }>("insert into custom_lists (user_id,title,description,is_public) values ($1,$2,$3,$4) returning id", [v.id, d.title, d.description, d.isPublic]))!.id;
  if (d.isPublic) await activity(tx, "LIST", null, `/liste/${id}`, d.title);
  return id;
});
export const deleteList = (v: Viewer, id: string) => withActor(v, (tx) => tx.run("delete from custom_lists where id=$1 and user_id=$2", [id, v.id]));
export const toggleListItem = (v: Viewer, listId: string, animeId: number, on: boolean) => withActor(v, async (tx) => {
  if (!on) { await tx.run("delete from custom_list_items where list_id=$1 and anime_id=$2", [listId, animeId]); return; }
  if ((await tx.one<{ n: number }>("select count(*)::int n from custom_list_items where list_id=$1", [listId]))!.n >= LIST_LIMIT.items) throw new AppError("La lista è piena (200 titoli).", 409);
  await tx.run("insert into custom_list_items (list_id,anime_id,position) select $1,$2,coalesce(max(position),0)+1 from custom_list_items where list_id=$1 on conflict do nothing", [listId, animeId]);
  await tx.run("update custom_lists set updated_at=now() where id=$1", [listId]);
});
/** GDPR: tutti i dati dell'utente in JSON. */
export const exportData = (v: Viewer) => withActor(v, async (tx) => {
  const out: Record<string, unknown> = { account: await tx.one("select id,email,role,created_at,last_seen_at from users where id=app.uid()"), esportato_il: new Date().toISOString() };
  for (const t of ["profiles", "user_preferences", "list_entries", "custom_lists", "watch_progress", "watch_history", "ratings", "reviews", "comments", "discussions", "title_requests", "notifications", "subscriptions"])
    out[t] = await tx.many(`select * from ${t} where user_id=app.uid()`);
  out.follows = await tx.many("select followed_id,created_at from follows where follower_id=app.uid()");
  return out;
});
