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
export async function generateMetadata({ params }: P): Promise<Metadata> { const p = await load((await params).username); return p ? { title: `${p.display_name} (@${p.username})`, description: p.bio || `Il profilo di ${p.display_name} su ANIMENITROX.`, robots: p.is_public ? undefined : { index: false } } : { title: "Profilo non trovato" }; }
export default async function ProfilePage({ params }: P) {
  const p = await load((await params).username), v = await getViewer();
  if (!p) notFound();
  const [reviews, acts, lists] = await Promise.all([latestReviews(v, 10, p.user_id), feed(v, { user: p.user_id }, 15), publicLists(v, p.user_id)]), me = v?.id === p.user_id;
  return <div className="wrap pt-10">
    <header className="flex flex-wrap items-center gap-5"><Avatar name={p.display_name} hue={p.avatar_hue} url={p.avatar_url} size={96} /><div className="min-w-0 flex-1"><h1 className="display text-3xl [overflow-wrap:anywhere]">{p.display_name}</h1><p className="mt-1 text-mist">@{p.username}, iscritto dal {fmtDate(p.created_at)}{!p.is_public && ". Profilo privato: lo vedi solo tu."}</p>{p.bio && <p className="mt-2 max-w-prose [overflow-wrap:anywhere]">{p.bio}</p>}</div>
      <div className="flex items-center gap-4">{me ? <Link className="btn btn-line" href="/impostazioni">Modifica profilo</Link> : <><CallButton action={setFollow} input={{ userId: p.user_id, on: !p.following }} aria-pressed={p.following} className={`btn ${p.following ? "btn-line" : "btn-koi"}`}>{p.following ? "Segui già" : "Segui"}</CallButton>{v && <Report type="PROFILE" id={p.user_id} />}</>}</div></header>
    <p className="mt-6 flex flex-wrap gap-x-6 gap-y-1 border-y border-line/60 py-3">{plural(p.completed, "completato", "completati")}<span>{p.watching} in visione</span><span>{plural(p.reviews, "recensione", "recensioni")}</span><span>{plural(p.followers, "follower", "follower")}</span><span>{p.following_n} seguiti</span></p>
    <div className="mt-10 grid items-start gap-12 lg:grid-cols-[1fr_20rem]"><section aria-label="Recensioni"><h2 className="display mb-5 text-2xl">Recensioni</h2>{reviews.length ? reviews.map((r) => <ReviewItem key={r.id} r={r} v={v} linked />) : <Empty title="Nessuna recensione" />}</section>
      <aside className="grid gap-10"><section><h2 className="mb-3 text-lg font-semibold">Attività</h2>{acts.length ? <ul className="grid gap-3">{acts.map((a) => <ActivityLine key={a.id} a={a} />)}</ul> : <p className="text-mist">Ancora nessuna attività.</p>}</section>{lists.length > 0 && <section><h2 className="mb-3 text-lg font-semibold">Liste pubbliche</h2><ul className="grid gap-2">{lists.map((l) => <li key={l.id}><Link className="font-medium hover:text-koi" href={`/liste/${l.id}`}>{l.title}</Link> <span className="text-sm text-mist">{plural(l.n, "titolo", "titoli")}</span></li>)}</ul></section>}</aside></div></div>;
}
