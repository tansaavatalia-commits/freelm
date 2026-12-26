import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import Link from "next/link";
import { getViewer } from "@/server/auth";
import { discussions, feed, latestReviews } from "@/server/community";
import { ActivityLine, ReviewItem } from "@/components/community";
import { Empty, PageHead, Tabs } from "@/components/ui";
import { ago, plural } from "@/lib/labels";

export async function generateMetadata(): Promise<Metadata> { const tr = await getTr(); return { title: tr("Community"), description: tr("Discussioni, recensioni e attività degli appassionati di anime."), alternates: { canonical: "/community" } }; }
export default async function Community({ searchParams }: PageProps<"/community">) { const tr = await getTr();
  const v = await getViewer(), q = (await searchParams).vista, view = q === "recensioni" || (q === "seguiti" && v) ? q : "discussioni";
  const tabs = [{ key: "discussioni", href: "/community", label: tr("Discussioni") }, { key: "recensioni", href: "/community?vista=recensioni", label: tr("Recensioni") }, ...(v ? [{ key: "seguiti", href: "/community?vista=seguiti", label: tr("Chi segui") }] : [])];
  const [threads, reviews, acts] = await Promise.all([view === "discussioni" ? discussions(v) : [], view === "recensioni" ? latestReviews(v, 20) : [], feed(v, view === "seguiti" ? "following" : "all", view === "seguiti" ? 50 : 12)]);
  return <><PageHead title={tr("Community")}><p>{tr("Parla di quello che stai guardando. Gli spoiler vanno segnalati.")}</p></PageHead><div className="wrap"><Tabs items={tabs} current={view} />
    <div className="grid items-start gap-12 pt-8 lg:grid-cols-[1fr_20rem]"><div>
      {view === "discussioni" && <><p className="mb-6"><Link className="btn btn-koi" href="/community/nuova">{tr("Apri una discussione")}</Link></p>{threads.length ? <ul>{threads.map((t) => <li key={t.id} className="border-b border-line/60 py-4"><Link href={`/community/${t.id}`} className="text-lg font-semibold hover:text-koi">{t.title}</Link><p className="mt-1 text-sm text-mist">{t.anime_title && <><Link href={`/anime/${t.anime_slug}`} className="link">{t.anime_title}</Link>, </>}{t.display_name ?? tr("Utente")}, {plural(t.comment_count, tr("risposta"), tr("risposte"), tr.lang)}{tr(", ultima attività")} {ago(t.last_activity_at, tr.lang)}{t.is_locked && tr(", chiusa")}</p></li>)}</ul> : <Empty title={tr("Nessuna discussione aperta")}>{tr("Un finale da interpretare, un dubbio sull'ordine di visione: apri tu la prima.")}</Empty>}</>}
      {view === "recensioni" && (reviews.length ? reviews.map((r) => <ReviewItem key={r.id} r={r} v={v} linked />) : <Empty title={tr("Nessuna recensione")}>{tr("Le recensioni si scrivono dalla scheda di un anime.")}</Empty>)}
      {view === "seguiti" && (acts.length ? <ul className="grid gap-4">{acts.map((a) => <ActivityLine key={a.id} a={a} />)}</ul> : <Empty title={tr("Ancora niente qui")}>{tr("Segui qualcuno dal suo profilo per vedere cosa guarda.")}</Empty>)}
    </div>
    <aside className="grid gap-8">{view !== "seguiti" && acts.length > 0 && <section><h2 className="mb-3 text-lg font-semibold">{tr("Attività recente")}</h2><ul className="grid gap-3">{acts.map((a) => <ActivityLine key={a.id} a={a} />)}</ul></section>}<section><h2 className="mb-2 text-lg font-semibold">{tr("Manca un titolo?")}</h2><p className="text-mist"><Link className="link" href="/richieste">{tr("Chiedilo o vota")}</Link> {tr("le richieste degli altri.")}</p></section></aside></div></div></>;
}
