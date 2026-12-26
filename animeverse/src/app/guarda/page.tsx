import type { Metadata } from "next";
import Link from "next/link";
import { getViewer } from "@/server/auth";
import { withActor } from "@/server/db";
import { watchList, WATCH_VIEWS, type WatchView } from "@/server/catalog";
import { Empty, PageHead, Tabs, WatchCard } from "@/components/ui";
import { plural } from "@/lib/labels";

export const metadata: Metadata = { title: "Anime da guardare gratis", description: "Tutti gli anime che puoi guardare subito su ANIMENITROX, dai canali ufficiali: doppiati in italiano, sottotitolati, serie complete e novità.", alternates: { canonical: "/guarda" } };
export default async function Watch({ searchParams }: PageProps<"/guarda">) {
  const { vista } = await searchParams, view = (typeof vista === "string" && vista in WATCH_VIEWS ? vista : "tutti") as WatchView;
  const items = await withActor(await getViewer(), (tx) => watchList(tx, view));
  return <><PageHead title="Guarda ora"><p>Gratis e senza account, dai canali ufficiali di chi ha i diritti. Per molte serie recenti i titolari pubblicano solo i primi episodi: sotto ogni titolo c&apos;è scritto quanti. Se vuoi vederne una dall&apos;inizio alla fine, apri <Link className="link" href="/guarda?vista=intere">Serie intere</Link>.</p></PageHead>
    <div className="wrap"><Tabs current={view} items={Object.entries(WATCH_VIEWS).map(([key, label]) => ({ key, label, href: key === "tutti" ? "/guarda" : `/guarda?vista=${key}` }))} />
      <p className="mt-5 text-sm text-mist">{plural(items.length, "titolo", "titoli")}</p>
      {items.length ? <ul className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(min(15.5rem,100%),1fr))] gap-x-5 gap-y-8 max-sm:grid-cols-2 max-sm:gap-x-3">{items.map((a, i) => <li key={a.id}><WatchCard a={a} priority={i < 4} /></li>)}</ul>
        : <div className="mt-6"><Empty title="Niente da guardare in questa sezione"><Link className="link" href="/guarda">Mostra tutti i titoli</Link></Empty></div>}</div></>;
}
