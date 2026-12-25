import { withSystem } from "@/server/db";
import { createUser, issueSession, viewerFromToken, type Viewer } from "@/server/auth";
import type { Role } from "@/server/db";

let n = 0;
const uniq = () => `${process.pid}_${++n}`;
export async function user(o: { role?: Role; premium?: boolean } = {}): Promise<Viewer> {
  const id = await createUser({ email: `u${uniq()}@example.com`, password: "prova-1234", username: `u_${uniq()}` });
  await withSystem(async (tx) => {
    if (o.role) await tx.run("update users set role=$2 where id=$1", [id, o.role]);
    if (o.premium) await tx.run("insert into subscriptions (user_id,status,origin,current_period_end) values ($1,'ACTIVE','MANUAL',now()+interval '30 days')", [id]);
  });
  return reload(id);
}
export const reload = async (id: string) => (await viewerFromToken(await issueSession(id)))!;

type Ep = { premium?: boolean; territories?: string[]; party?: boolean; ends?: string; revoked?: boolean; source?: boolean };
/** Un anime con un episodio per ogni elemento; senza `source:false` ognuno ha un video con licenza. */
export const anime = (eps: Ep[] = [], o: { published?: boolean; title?: string; genres?: string[] } = {}) => withSystem(async (tx) => {
  const slug = `a-${uniq().replace("_", "-")}`;
  const id = (await tx.one<{ id: number }>("insert into anime (slug,title,format,status,is_published) values ($1,$2,'TV','FINISHED',$3) returning id", [slug, o.title ?? slug, o.published ?? true]))!.id;
  for (const g of o.genres ?? []) await tx.run("with g as (insert into genres (slug,name) values ($2,$2) on conflict (slug) do update set name=excluded.name returning id) insert into anime_genres select $1,id from g", [id, g]);
  const season = (await tx.one<{ id: number }>("insert into seasons (anime_id,number) values ($1,1) returning id", [id]))!.id;
  const episodes: number[] = [];
  for (const [i, e] of eps.entries()) {
    const ep = (await tx.one<{ id: number }>("insert into episodes (anime_id,season_id,number,title,duration_sec,is_premium) values ($1,$2,$3,$4,100,$5) returning id", [id, season, i + 1, `Ep ${i + 1}`, e.premium ?? false]))!.id;
    episodes.push(ep);
    if (e.source === false) continue;
    const lic = (await tx.one<{ id: number }>("insert into licenses (name,kind,holder,attribution,watch_party_allowed,territories,ends_at,revoked_at) values ($1,'OWNED','noi','noi',$2,$3,$4,case when $5 then now() end) returning id",
      [`lic ${slug} ${i}`, e.party ?? true, e.territories ?? [], e.ends ?? null, e.revoked ?? false]))!.id;
    await tx.run("insert into video_sources (episode_id,license_id,provider,ref) values ($1,$2,'LOCAL_HLS','prova')", [ep, lic]);
  }
  return { id, slug, episodes };
});
