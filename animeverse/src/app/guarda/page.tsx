import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import Link from "next/link";
import { getViewer } from "@/server/auth";
import { withActor } from "@/server/db";
import { watchList, WATCH_VIEWS, type WatchView } from "@/server/catalog";
import { Empty, PageHead, Tabs, WatchCard } from "@/components/ui";
import type { Lang } from "@/i18n/core";
import { plural } from "@/lib/labels";

export async function generateMetadata(): Promise<Metadata> { const tr = await getTr(); return { title: tr("Anime da guardare gratis"), description: tr("Tutti gli anime che puoi guardare subito su ANIMENITROX, dai canali ufficiali: doppiati in italiano, sottotitolati, serie complete e novità."), alternates: { canonical: "/guarda" } }; }
/** Le sezioni utili cambiano con la lingua: a chi legge in inglese non serve "Doppiati in italiano". */
const VIEWS: Record<Lang, WatchView[]> = { it: ["tutti", "intere", "doppiati", "italiano", "inglese", "novita", "maratona"], en: ["tutti", "intere", "inglese", "dub_inglese", "novita", "maratona"] };
export default async function Watch({ searchParams }: PageProps<"/guarda">) { const tr = await getTr();
  const { vista } = await searchParams, view = (typeof vista === "string" && vista in WATCH_VIEWS ? vista : "tutti") as WatchView;
  const items = await withActor(await getViewer(), (tx) => watchList(tx, view));
  return <><PageHead title={tr("Guarda ora")}><p>{tr("Gratis e senza account, dai canali ufficiali di chi ha i diritti. Per molte serie recenti i titolari pubblicano solo i primi episodi: sotto ogni titolo c'è scritto quanti. Se vuoi vederne una dall'inizio alla fine, apri")} <Link className="link" href="/guarda?vista=intere">{tr("Serie intere")}</Link>.</p></PageHead>
    <div className="wrap"><Tabs current={view} items={VIEWS[tr.lang].map((key) => ({ key, label: tr(WATCH_VIEWS[key]), href: key === "tutti" ? "/guarda" : `/guarda?vista=${key}` }))} />
      <p className="mt-5 text-sm text-mist">{plural(items.length, tr("titolo"), tr("titoli"), tr.lang)}</p>
      {items.length ? <ul className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(min(15.5rem,100%),1fr))] gap-x-5 gap-y-8 max-sm:grid-cols-2 max-sm:gap-x-3">{items.map((a, i) => <li key={a.id}><WatchCard a={a} priority={i < 4} /></li>)}</ul>
        : <div className="mt-6"><Empty title={tr("Niente da guardare in questa sezione")}><Link className="link" href="/guarda">{tr("Mostra tutti i titoli")}</Link></Empty></div>}</div></>;
}
