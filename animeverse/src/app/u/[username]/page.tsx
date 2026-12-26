import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getViewer } from "@/server/auth";
import { feed, getProfile, latestReviews, publicLists } from "@/server/community";
import { setFollow } from "@/actions/community";
import { CallButton } from "@/components/form";
import { ActivityLine, Report, ReviewItem } from "@/components/community";
import { Avatar, Empty } from "@/components/ui";
import { fmtDate, plural } from "@/lib/labels";

type P = PageProps<"/u/[username]">;
const load = cache(async (u: string) => (/^\w{3,20}$/.test(u) ? getProfile(await getViewer(), u) : null));
export async function generateMetadata({ params }: P): Promise<Metadata> { const tr = await getTr(); const p = await load((await params).username); return p ? { title: `${p.display_name} (@${p.username})`, description: p.bio || tr("Il profilo di {0} su ANIMENITROX.", p.display_name), robots: p.is_public ? undefined : { index: false } } : { title: tr("Profilo non trovato") }; }
export default async function ProfilePage({ params }: P) { const tr = await getTr();
  const p = await load((await params).username), v = await getViewer();
  if (!p) notFound();
  const [reviews, acts, lists] = await Promise.all([latestReviews(v, 10, p.user_id), feed(v, { user: p.user_id }, 15), publicLists(v, p.user_id)]), me = v?.id === p.user_id;
  return <div className="wrap pt-10">
    <header className="flex flex-wrap items-center gap-5"><Avatar name={p.display_name} hue={p.avatar_hue} url={p.avatar_url} size={96} /><div className="min-w-0 flex-1"><h1 className="display text-3xl [overflow-wrap:anywhere]">{p.display_name}</h1><p className="mt-1 text-mist">@{p.username}{tr(", iscritto dal")} {fmtDate(p.created_at, tr.lang)}{!p.is_public && tr(". Profilo privato: lo vedi solo tu.")}</p>{p.bio && <p className="mt-2 max-w-prose [overflow-wrap:anywhere]">{p.bio}</p>}</div>
      <div className="flex items-center gap-4">{me ? <Link className="btn btn-line" href="/impostazioni">{tr("Modifica profilo")}</Link> : <><CallButton action={setFollow} input={{ userId: p.user_id, on: !p.following }} aria-pressed={p.following} className={`btn ${p.following ? "btn-line" : "btn-koi"}`}>{p.following ? tr("Segui già") : tr("Segui")}</CallButton>{v && <Report type="PROFILE" id={p.user_id} />}</>}</div></header>
    <p className="mt-6 flex flex-wrap gap-x-6 gap-y-1 border-y border-line/60 py-3">{plural(p.completed, tr("completato"), tr("completati"), tr.lang)}<span>{p.watching} {tr("in visione")}</span><span>{plural(p.reviews, tr("recensione"), tr("recensioni"), tr.lang)}</span><span>{plural(p.followers, tr("follower"), tr("follower"), tr.lang)}</span><span>{p.following_n} {tr("seguiti")}</span></p>
    <div className="mt-10 grid items-start gap-12 lg:grid-cols-[1fr_20rem]"><section aria-label={tr("Recensioni")}><h2 className="display mb-5 text-2xl">{tr("Recensioni")}</h2>{reviews.length ? reviews.map((r) => <ReviewItem key={r.id} r={r} v={v} linked />) : <Empty title={tr("Nessuna recensione")} />}</section>
      <aside className="grid gap-10"><section><h2 className="mb-3 text-lg font-semibold">{tr("Attività")}</h2>{acts.length ? <ul className="grid gap-3">{acts.map((a) => <ActivityLine key={a.id} a={a} />)}</ul> : <p className="text-mist">{tr("Ancora nessuna attività.")}</p>}</section>{lists.length > 0 && <section><h2 className="mb-3 text-lg font-semibold">{tr("Liste pubbliche")}</h2><ul className="grid gap-2">{lists.map((l) => <li key={l.id}><Link className="font-medium hover:text-koi" href={`/liste/${l.id}`}>{l.title}</Link> <span className="text-sm text-mist">{plural(l.n, tr("titolo"), tr("titoli"), tr.lang)}</span></li>)}</ul></section>}</aside></div></div>;
}
