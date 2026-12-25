import { withActor, type Actor } from "./db";
import { AppError, notFound } from "./errors";
import type { Viewer } from "./auth";

const AUTHOR = "p.username,p.display_name,p.avatar_hue,p.avatar_url";
export type Author = { username: string | null; display_name: string | null; avatar_hue: number | null; avatar_url: string | null };
/** I profili privati restano autori dei loro contenuti, ma senza dati personali: l'interfaccia mostra "Utente". */
export type Review = Author & { id: number; user_id: string; anime_id: number; title: string; body: string; has_spoiler: boolean; status: string; helpful_count: number; created_at: Date; score: number; voted: boolean; anime_title: string; anime_slug: string };
const REVIEWS = `select r.*,${AUTHOR},exists(select 1 from review_votes v where v.review_id=r.id and v.user_id=app.uid()) voted,a.title anime_title,a.slug anime_slug
  from reviews r join anime a on a.id=r.anime_id left join profiles p on p.user_id=r.user_id`;
export const reviewsFor = (actor: Actor, animeId: number) => withActor(actor, (tx) => tx.many<Review>(`${REVIEWS} where r.anime_id=$1 and r.status='VISIBLE' order by r.helpful_count desc,r.created_at desc limit 30`, [animeId]));
export const latestReviews = (actor: Actor, limit = 6, userId?: string) => withActor(actor, (tx) => tx.many<Review>(`${REVIEWS} where r.status='VISIBLE' and ($2::uuid is null or r.user_id=$2) order by r.created_at desc limit $1`, [limit, userId ?? null]));
export const saveReview = (v: Viewer, d: { animeId: number; title: string; body: string; score: number; spoiler: boolean }) => withActor(v, async (tx) => {
  const a = await tx.one<{ slug: string; title: string }>("select slug,title from anime where id=$1", [d.animeId]);
  if (!a) throw notFound("Anime");
  await tx.run("insert into ratings (user_id,anime_id,score) values ($1,$2,$3) on conflict (user_id,anime_id) do update set score=excluded.score,updated_at=now()", [v.id, d.animeId, d.score]);
  await tx.run(`insert into reviews (user_id,anime_id,score,title,body,has_spoiler) values ($1,$2,$3,$4,$5,$6)
    on conflict (user_id,anime_id) do update set score=excluded.score,title=excluded.title,body=excluded.body,has_spoiler=excluded.has_spoiler`, [v.id, d.animeId, d.score, d.title, d.body, d.spoiler]);
  await tx.run("insert into activities (user_id,kind,anime_id,link) select app.uid(),'REVIEW',$1,$2 where not exists (select 1 from activities where user_id=app.uid() and kind='REVIEW' and anime_id=$1)", [d.animeId, `/anime/${a.slug}#recensioni`]);
  return a.slug;
});
export const voteReview = (v: Viewer, id: number, on: boolean) => withActor(v, (tx) => on
  ? tx.run("insert into review_votes (review_id,user_id) values ($1,$2) on conflict do nothing", [id, v.id]) : tx.run("delete from review_votes where review_id=$1 and user_id=$2", [id, v.id]));

export type Target = { animeId: number } | { episodeId: number } | { discussionId: number };
export type Comment = Author & { id: number; user_id: string; parent_id: number | null; body: string; has_spoiler: boolean; status: string; created_at: Date };
const column = (t: Target) => ("animeId" in t ? (["anime_id", t.animeId] as const) : "episodeId" in t ? (["episode_id", t.episodeId] as const) : (["discussion_id", t.discussionId] as const));
export const commentsFor = (actor: Actor, t: Target) => withActor(actor, (tx) => {
  const [col, id] = column(t);
  return tx.many<Comment>(`with top as (select id from comments where ${col}=$1 and parent_id is null order by created_at desc limit 100)
    select c.id,c.user_id,c.parent_id,c.has_spoiler,c.status,c.created_at,case when c.status='REMOVED' then '' else c.body end body,${AUTHOR} from comments c left join profiles p on p.user_id=c.user_id
    where c.id in (select id from top) or c.parent_id in (select id from top) order by c.created_at desc`, [id]);
});
/** Filtro antispam di base: link multipli, ripetizioni, duplicati ravvicinati. */
export function spamReason(body: string): string | null {
  if ((body.match(/https?:\/\/|www\./gi) ?? []).length > 2) return "Troppi link nello stesso messaggio.";
  if (/(.)\1{14,}/u.test(body)) return "Il messaggio contiene troppe ripetizioni.";
  const letters = body.replace(/[^\p{L}]/gu, "");
  return letters.length > 30 && letters === letters.toUpperCase() && letters !== letters.toLowerCase() ? "Per favore, non scrivere tutto in maiuscolo." : null;
}
const guard = (body: string) => { const r = spamReason(body); if (r) throw new AppError(r); };
export const addComment = (v: Viewer, t: Target, d: { body: string; parentId?: number; spoiler: boolean }) => {
  guard(d.body);
  const [col, id] = column(t);
  return withActor(v, async (tx) => {
    if (await tx.one("select 1 from comments where user_id=$1 and body=$2 and created_at>now()-interval '10 minutes'", [v.id, d.body])) throw new AppError("Hai appena pubblicato lo stesso messaggio.", 409);
    return (await tx.one<{ id: number }>(`insert into comments (user_id,${col},parent_id,body,has_spoiler) values ($1,$2,$3,$4,$5) returning id`, [v.id, id, d.parentId ?? null, d.body, d.spoiler]))!.id;
  });
};
export const deleteOwn = (v: Viewer, kind: "comments" | "reviews" | "discussions", id: number) => withActor(v, async (tx) => {
  if (!(await tx.run(`delete from ${kind} where id=$1 and user_id=$2`, [id, v.id]))) throw notFound();
});

export type Discussion = Author & { id: number; user_id: string; title: string; body: string; has_spoiler: boolean; status: string; is_locked: boolean; comment_count: number; created_at: Date; last_activity_at: Date; anime_title: string | null; anime_slug: string | null };
const DISC = `select d.*,${AUTHOR},a.title anime_title,a.slug anime_slug from discussions d left join profiles p on p.user_id=d.user_id left join anime a on a.id=d.anime_id`;
export const discussions = (actor: Actor, limit = 30, animeId?: number) => withActor(actor, (tx) => tx.many<Discussion>(`${DISC} where d.status='VISIBLE' and ($2::int is null or d.anime_id=$2) order by d.last_activity_at desc limit $1`, [limit, animeId ?? null]));
export const getDiscussion = (actor: Actor, id: number) => withActor(actor, (tx) => tx.one<Discussion>(`${DISC} where d.id=$1`, [id]));
export const createDiscussion = (v: Viewer, d: { title: string; body: string; animeSlug?: string; spoiler: boolean }) => {
  guard(d.body); guard(d.title);
  return withActor(v, async (tx) => {
    const a = d.animeSlug ? await tx.one<{ id: number }>("select id from anime where slug=$1", [d.animeSlug]) : null;
    if (d.animeSlug && !a) throw notFound("Anime");
    const id = (await tx.one<{ id: number }>("insert into discussions (user_id,anime_id,title,body,has_spoiler) values ($1,$2,$3,$4,$5) returning id", [v.id, a?.id ?? null, d.title, d.body, d.spoiler]))!.id;
    await tx.run("insert into activities (user_id,kind,anime_id,link,label) values ($1,'DISCUSSION',$2,$3,$4)", [v.id, a?.id ?? null, `/community/${id}`, d.title]);
    return id;
  });
};

export type Activity = Author & { id: number; kind: string; link: string; label: string; created_at: Date; anime_title: string | null };
export const feed = (actor: Actor, scope: "all" | "following" | { user: string }, limit = 25) => withActor(actor, (tx) => tx.many<Activity>(`
  select t.id,t.kind,t.link,t.label,t.created_at,a.title anime_title,${AUTHOR} from activities t join profiles p on p.user_id=t.user_id left join anime a on a.id=t.anime_id
  where ${scope === "following" ? "t.user_id in (select followed_id from follows where follower_id=app.uid())" : typeof scope === "object" ? "t.user_id=$2" : "true"} order by t.created_at desc limit $1`,
  typeof scope === "object" ? [limit, scope.user] : [limit]));

export type Profile = Required<Author> & { user_id: string; username: string; display_name: string; bio: string; is_public: boolean; created_at: Date; following: boolean; completed: number; watching: number; reviews: number; followers: number; following_n: number };
export const getProfile = (actor: Actor, username: string) => withActor(actor, (tx) => tx.one<Profile>(`
  select p.*,s.completed,s.watching,s.reviews,s.followers,s.following following_n,exists(select 1 from follows f where f.follower_id=app.uid() and f.followed_id=p.user_id) as following
  from profiles p left join lateral app.user_public_stats(p.user_id) s on true where p.username=$1`, [username]));
export const setFollow = (v: Viewer, userId: string, on: boolean) => withActor(v, (tx) => on
  ? tx.run("insert into follows (follower_id,followed_id) select $1,user_id from profiles where user_id=$2 on conflict do nothing", [v.id, userId]) : tx.run("delete from follows where follower_id=$1 and followed_id=$2", [v.id, userId]));
export const publicLists = (actor: Actor, userId: string) => withActor(actor, (tx) => tx.many<{ id: string; title: string; n: number }>("select l.id,l.title,(select count(*)::int from custom_list_items i where i.list_id=l.id) n from custom_lists l where l.user_id=$1 and l.is_public order by l.updated_at desc limit 20", [userId]));

export type Notification = { id: number; kind: string; body: string; link: string; read_at: Date | null; created_at: Date };
export const notifications = (v: Viewer) => withActor(v, (tx) => tx.many<Notification>("select id,kind,body,link,read_at,created_at from notifications where user_id=app.uid() order by created_at desc limit 80"));
export const markRead = (v: Viewer) => withActor(v, (tx) => tx.run("update notifications set read_at=now() where user_id=app.uid() and read_at is null"));

export type TitleRequest = Author & { id: number; title: string; note: string; status: string; staff_reply: string; vote_count: number; created_at: Date; voted: boolean };
export const requests = (actor: Actor) => withActor(actor, (tx) => tx.many<TitleRequest>(`select r.*,${AUTHOR},exists(select 1 from request_votes v where v.request_id=r.id and v.user_id=app.uid()) voted
  from title_requests r left join profiles p on p.user_id=r.user_id order by (r.status in ('OPEN','PLANNED')) desc,r.vote_count desc,r.created_at desc limit 100`));
export const createRequest = (v: Viewer, title: string, note: string) => withActor(v, async (tx) => {
  const have = await tx.one<{ slug: string }>("select slug from anime where app.norm(title)=app.norm($1)", [title]);
  if (have && !note) throw new AppError("Questo titolo è già in catalogo. Se vuoi chiedere altro (doppiaggio, episodi), scrivilo nella nota.", 409);
  if (await tx.one("select 1 from title_requests where app.norm(title)=app.norm($1) and status in ('OPEN','PLANNED')", [title])) throw new AppError("Qualcuno lo ha già chiesto: vota la richiesta esistente.", 409);
  const id = (await tx.one<{ id: number }>("insert into title_requests (user_id,title,note) values ($1,$2,$3) returning id", [v.id, title, note]))!.id;
  await tx.run("insert into request_votes (request_id,user_id) values ($1,$2)", [id, v.id]);
});
export const voteRequest = (v: Viewer, id: number, on: boolean) => withActor(v, (tx) => on
  ? tx.run("insert into request_votes (request_id,user_id) values ($1,$2) on conflict do nothing", [id, v.id]) : tx.run("delete from request_votes where request_id=$1 and user_id=$2", [id, v.id]));
export const report = (v: Viewer, d: { type: string; id: string; reason: string; details: string }) => withActor(v, (tx) =>
  tx.run("insert into reports (reporter_id,target_type,target_id,reason,details) values ($1,$2,$3,$4,$5) on conflict (reporter_id,target_type,target_id) do nothing", [v.id, d.type, d.id, d.reason, d.details]));
export const copyrightClaim = (d: { claimant: string; email: string; work: string; url: string; statement: string }) => withActor(null, (tx) =>
  tx.run("insert into copyright_claims (claimant,email,work,url,statement) values ($1,$2,$3,$4,$5)", [d.claimant, d.email, d.work, d.url, d.statement]));
