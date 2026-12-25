import Link from "next/link";
import { requireStaff } from "@/server/admin";
import { withActor } from "@/server/db";
import { AHead, Box } from "@/components/admin";
import { Bars, Columns, Tile } from "@/components/charts";
import { fmtShort } from "@/lib/labels";

export default async function Dashboard() {
  const v = await requireStaff("moderator", "editor"), admin = v.role === "admin";
  const d = await withActor(v, async (tx) => ({
    cat: (await tx.one<{ anime: number; episodes: number; watchable: number; nodesc: number; expiring: number }>("select (select count(*)::int from anime) anime,(select count(*)::int from episodes) episodes,(select count(*)::int from app.watchable_anime()) watchable,(select count(*)::int from anime where description='') nodesc,(select count(*)::int from licenses where revoked_at is null and ends_at between now() and now()+interval '30 days') expiring"))!,
    todo: (await tx.one<{ reports: number; requests: number; claims: number }>("select (select count(*)::int from reports where status='OPEN') reports,(select count(*)::int from title_requests where status='OPEN') requests,(select count(*)::int from copyright_claims where status='OPEN') claims"))!,
    users: admin ? await tx.one<{ users: number; week: number; premium: number }>("select (select count(*)::int from users) users,(select count(*)::int from users where created_at>now()-interval '7 days') week,(select count(*)::int from subscriptions where status in ('ACTIVE','TRIALING') and (current_period_end is null or current_period_end>now())) premium") : null,
    days: await tx.many<{ day: string; views: number; plays: number }>("select g::date::text as day,coalesce(sum(count) filter (where metric='anime_view'),0)::int views,coalesce(sum(count) filter (where metric='play'),0)::int plays from generate_series(current_date-29,current_date,'1 day') g left join analytics_daily a on a.day=g::date group by g order by g"),
    top: await tx.many<{ label: string; value: number }>("select a.title as label,sum(d.count)::int as value from analytics_daily d join anime a on a.slug=d.key where d.metric='anime_view' and d.day>current_date-30 group by a.id order by 2 desc limit 8"),
  }));
  const todo: [string, number, string, boolean][] = [["Segnalazioni aperte", d.todo.reports, "/admin/moderazione", admin || v.role === "moderator"], ["Richieste da valutare", d.todo.requests, "/admin/richieste", admin || v.role === "editor"], ["Reclami copyright", d.todo.claims, "/admin/copyright", admin], ["Licenze in scadenza (30 giorni)", d.cat.expiring, "/admin/licenze", admin || v.role === "editor"]];
  return <><AHead title="Panoramica" />
    <ul className="mb-8 flex flex-wrap gap-3">{todo.filter((t) => t[3]).map(([l, n, h]) => <li key={h}><Link href={h} className={`flex items-baseline gap-2.5 rounded-lg px-4 py-3 ${n ? "bg-koi/15 hover:bg-koi/25" : "bg-deep text-mist hover:bg-tide"}`}><strong className="text-xl">{n}</strong>{l}</Link></li>)}</ul>
    <dl className="mb-8 grid grid-cols-2 gap-6 sm:grid-cols-4">{d.users && <><Tile label="Utenti" value={d.users.users} note={`${d.users.week} negli ultimi 7 giorni`} /><Tile label="Premium attivi" value={d.users.premium} /></>}<Tile label="Titoli" value={d.cat.anime} note={`${d.cat.nodesc.toLocaleString("it-IT")} senza trama`} /><Tile label="Guardabili qui" value={d.cat.watchable} note={`${d.cat.episodes.toLocaleString("it-IT")} episodi schedati`} /></dl>
    <div className="grid gap-x-6 xl:grid-cols-2"><Box><Columns title="Visite alle schede, 30 giorni" unit="visite" every={7} data={d.days.map((x) => ({ label: fmtShort(x.day), value: x.views }))} /></Box><Box><Columns title="Riproduzioni avviate, 30 giorni" unit="riproduzioni" every={7} data={d.days.map((x) => ({ label: fmtShort(x.day), value: x.plays }))} /></Box><Box><Bars title="Schede più viste, 30 giorni" unit="visite" data={d.top} /></Box></div>
    <p className="text-sm text-mist">Conteggi aggregati per giorno, senza cookie né dati personali. Una persona che apre due volte la stessa scheda conta due.</p></>;
}
