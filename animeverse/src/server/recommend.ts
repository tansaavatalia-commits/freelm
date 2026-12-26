import { withActor, type Actor, type Tx } from "./db";
import { CARD, type Card } from "./catalog";

/** Motore ibrido trasparente: contenuto (generi pesati per rarità, studio), utenti affini, popolarità. Nessuna AI richiesta. */
export type Features = { id: number; genres: number[]; studios: number[]; popularity: number; format: string; vector?: number[] | null };
export type Signal = Features & { weight: number; title: string };

export function idf(all: Features[]): Map<number, number> {
  const n = new Map<number, number>();
  for (const a of all) for (const g of a.genres) n.set(g, (n.get(g) ?? 0) + 1);
  return new Map([...n].map(([g, c]) => [g, Math.log(1 + all.length / c)]));
}
export function similarity(a: Features, b: Features, w: Map<number, number>): number {
  const sum = (ids: number[]) => ids.reduce((t, g) => t + (w.get(g) ?? 1), 0);
  const inter = sum(a.genres.filter((g) => b.genres.includes(g))), union = sum([...new Set([...a.genres, ...b.genres])]);
  const genre = union ? inter / union : 0, studio = a.studios.some((s) => b.studios.includes(s)) ? 1 : 0;
  const base = 0.85 * genre + 0.1 * studio + 0.05 * (a.format === b.format ? 1 : 0);
  return a.vector && b.vector ? 0.55 * base + 0.45 * Math.max(0, cosine(a.vector, b.vector)) : base;
}
export function cosine(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0;
  let d = 0, x = 0, y = 0;
  for (let i = 0; i < a.length; i++) { d += a[i]! * b[i]!; x += a[i]! ** 2; y += b[i]! ** 2; }
  return x && y ? d / Math.sqrt(x * y) : 0;
}
export type Ranked = { id: number; score: number; because: string | null };
export function rank(signals: Signal[], candidates: Features[], coLiked: Map<number, number>, limit: number): Ranked[] {
  const w = idf(candidates), maxPop = Math.max(1, ...candidates.map((c) => c.popularity)), maxCo = Math.max(1, ...coLiked.values());
  const seen = new Set(signals.map((s) => s.id)), likes = signals.filter((s) => s.weight > 0), total = likes.reduce((t, s) => t + s.weight, 0) || 1;
  return candidates.filter((c) => !seen.has(c.id)).map((c) => {
    let content = 0, dislike = 0, best = 0, because: string | null = null;
    for (const s of signals) {
      const sim = similarity(s, c, w);
      if (s.weight < 0) { dislike += -s.weight * sim; continue; }
      content += (s.weight / total) * sim;
      if (sim * s.weight > best) { best = sim * s.weight; because = s.title; }
    }
    // la vicinanza al titolo più affine conta più della media: chi ama generi diversi non riceve un miscuglio
    const score = 0.4 * content + 0.3 * best + 0.15 * ((coLiked.get(c.id) ?? 0) / maxCo) + 0.15 * Math.sqrt(c.popularity / maxPop) - 0.25 * Math.min(1, dislike);
    return { id: c.id, score, because };
  }).sort((a, b) => b.score - a.score || a.id - b.id).slice(0, limit);
}

let cache: { at: number; data: Features[] } | undefined;
/** Caratteristiche del catalogo pubblicato, uguali per tutti: in memoria per 5 minuti. */
export async function features(tx: Tx): Promise<Features[]> {
  if (cache && Date.now() - cache.at < 300_000) return cache.data;
  const data = await tx.many<Features>(`select a.id,a.format,a.base_popularity popularity,array(select genre_id from anime_genres where anime_id=a.id) genres,
    array(select studio_id from anime_studios where anime_id=a.id) studios,v.vector from anime a left join anime_embeddings v on v.anime_id=a.id where a.is_published`);
  cache = { at: Date.now(), data };
  return data;
}
export const clearFeatures = () => { cache = undefined; };
const cards = async (tx: Tx, ids: number[]) => {
  const m = new Map((await tx.many<Card>(`select ${CARD} from anime a where a.id=any($1::int[])`, [ids])).map((c) => [c.id, c]));
  return ids.map((i) => m.get(i)).filter((c): c is Card => Boolean(c));
};
export async function forUser(tx: Tx, limit = 18): Promise<{ items: Card[]; because: string | null }> {
  const mine = await tx.many<{ id: number; title: string; weight: number }>(`
    select a.id,a.title,(case l.status when 'COMPLETED' then .7 when 'WATCHING' then .6 when 'PLANNED' then .3 when 'DROPPED' then -.8 else 0 end + case when l.is_favorite then .6 else 0 end
      + coalesce((r.score-6)/4.0,0))::float weight
    from anime a left join list_entries l on l.anime_id=a.id and l.user_id=app.uid() left join ratings r on r.anime_id=a.id and r.user_id=app.uid()
    where l.user_id is not null or r.user_id is not null or exists (select 1 from watch_progress w join episodes e on e.id=w.episode_id where w.user_id=app.uid() and e.anime_id=a.id)
    order by greatest(l.updated_at,r.updated_at) desc nulls last limit 60`);
  if (!mine.length) return { items: [], because: null };
  const all = await features(tx), byId = new Map(all.map((f) => [f.id, f]));
  const signals = mine.flatMap((m) => { const f = byId.get(m.id); return f ? [{ ...f, title: m.title, weight: m.weight || 0.4 }] : []; });
  const liked = signals.filter((s) => s.weight > 0.5).map((s) => s.id);
  const co = new Map((await tx.many<{ anime_id: number; n: number }>("select * from app.co_liked($1::int[])", [liked])).map((r) => [r.anime_id, r.n]));
  const top = rank(signals, all, co, limit);
  return { items: await cards(tx, top.map((t) => t.id)), because: top[0]?.because ?? null };
}
export const similarTo = (actor: Actor, id: number, limit = 12) => withActor(actor, async (tx) => {
  const all = await features(tx), me = all.find((f) => f.id === id);
  if (!me?.genres.length) return [];
  return cards(tx, rank([{ ...me, weight: 1, title: "" }], all, new Map(), limit).map((r) => r.id));
});

export type Taste = { totals: Record<string, number>; minutes: number; episodes: number; streak: number; genres: { name: string; weight: number }[]; decades: { decade: number; n: number }[]; months: { month: string; minutes: number }[]; scores: { score: number; n: number }[]; studios: { name: string; n: number }[] };
export const tasteProfile = (actor: Actor) => withActor(actor, async (tx): Promise<Taste> => {
  const totals = Object.fromEntries((await tx.many<{ k: string; n: number }>("select status::text k,count(*)::int n from list_entries where user_id=app.uid() and status is not null group by 1")).map((r) => [r.k, r.n]));
  const t = (await tx.one<{ minutes: number; episodes: number }>("select coalesce(sum(seconds),0)::int/60 minutes,count(distinct episode_id)::int episodes from watch_history where user_id=app.uid()"))!;
  const days = (await tx.many<{ day: string }>("select distinct day from watch_history where user_id=app.uid() order by day desc limit 400")).map((d) => d.day);
  const liked = "from anime a join (select anime_id from list_entries where user_id=app.uid() and coalesce(status::text,'')<>'DROPPED' union select anime_id from ratings where user_id=app.uid() and score>=6) m on m.anime_id=a.id";
  return {
    totals, ...t, streak: streak(days),
    genres: await tx.many(`select g.name,count(*)::int weight ${liked} join anime_genres x on x.anime_id=a.id join genres g on g.id=x.genre_id group by g.id,g.name order by 2 desc,1 limit 8`),
    decades: await tx.many(`select (a.year/10*10)::int decade,count(*)::int n ${liked} where a.year is not null group by 1 order by 1`),
    studios: await tx.many(`select s.name,count(*)::int n ${liked} join anime_studios x on x.anime_id=a.id join studios s on s.id=x.studio_id group by s.id order by 2 desc,1 limit 5`),
    months: await tx.many("select to_char(date_trunc('month',day),'YYYY-MM') as month,(sum(seconds)/60)::int minutes from watch_history where user_id=app.uid() and day>current_date-365 group by 1 order by 1"),
    scores: await tx.many("select score,count(*)::int n from ratings where user_id=app.uid() group by 1 order by 1"),
  };
});
/** Giorni consecutivi di visione fino a oggi (o ieri: la serie non si spezza a mezzanotte). `days` in ordine decrescente. */
export function streak(days: string[], today = new Date().toISOString().slice(0, 10)): number {
  const num = (d: string) => Math.round(Date.parse(d) / 864e5);
  let expected = num(today), n = 0;
  if (days[0] && num(days[0]) === expected - 1) expected--;
  for (const d of days) { if (num(d) !== expected) break; n++; expected--; }
  return n;
}
