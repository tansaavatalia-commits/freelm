import type { Metadata } from "next";
import Link from "next/link";
import { requireViewer } from "@/server/auth";
import { history, library, libraryCounts, myLists } from "@/server/library";
import { clearHistory, saveList } from "@/actions/library";
import { ActionForm, CallButton, Submit } from "@/components/form";
import { AnimeCard, Area, Check, Empty, Field, GRID, PageHead, Poster, Tabs } from "@/components/ui";
import { LIST, clock, fmtDate, plural, type ListStatus } from "@/lib/labels";

export const metadata: Metadata = { title: "Libreria", robots: { index: false } };
const VIEWS: Record<string, ListStatus | "FAVORITE"> = { "in-visione": "WATCHING", "da-vedere": "PLANNED", preferiti: "FAVORITE", completati: "COMPLETED", "in-pausa": "PAUSED", abbandonati: "DROPPED" };
const NAMES: Record<string, string> = { ...LIST, FAVORITE: "Preferiti", COMPLETED: "Completati", DROPPED: "Abbandonati" };

export default async function Library({ searchParams }: PageProps<"/libreria">) {
  const v = await requireViewer("/libreria"), q = (await searchParams).vista, view = typeof q === "string" && (Object.hasOwn(VIEWS, q) || q === "liste" || q === "cronologia") ? q : "in-visione", counts = await libraryCounts(v);
  const tabs = [...Object.entries(VIEWS).map(([k, s]) => ({ key: k, href: `/libreria?vista=${k}`, label: NAMES[s]!, n: counts[s] ?? 0 })), { key: "liste", href: "/libreria?vista=liste", label: "Le mie liste" }, { key: "cronologia", href: "/libreria?vista=cronologia", label: "Cronologia" }];
  return <><PageHead title="Libreria" /><div className="wrap"><Tabs items={tabs} current={view} /><div className="pt-8">{view === "liste" ? <Lists v={v} /> : view === "cronologia" ? <History v={v} /> : <Entries v={v} status={VIEWS[view]!} />}</div></div></>;
}
type V = Awaited<ReturnType<typeof requireViewer>>;
async function Entries({ v, status }: { v: V; status: ListStatus | "FAVORITE" }) {
  const items = await library(v, status);
  if (!items.length) return <Empty title="Qui non c'è ancora niente"><Link className="link" href="/catalogo">Apri il catalogo</Link> e aggiungi un titolo dalla sua scheda.</Empty>;
  return <div className={GRID}>{items.map((a) => <AnimeCard key={a.id} a={a} note={[a.seen > 0 && `${a.seen}${a.episode_count ? ` di ${a.episode_count}` : ""} visti`, a.my_score && `Il tuo voto: ${a.my_score}`].filter(Boolean).join(" · ") || undefined} />)}</div>;
}
async function Lists({ v }: { v: V }) {
  const items = await myLists(v);
  return <div className="grid items-start gap-10 lg:grid-cols-[1fr_22rem]">{items.length ? <ul>{items.map((l) => <li key={l.id} className="border-b border-line/60"><Link href={`/liste/${l.id}`} className="flex items-baseline justify-between gap-4 py-4 hover:text-koi"><span><span className="text-lg font-semibold">{l.title}</span>{l.description && <span className="block text-mist">{l.description}</span>}</span><span className="shrink-0 text-sm text-mist">{plural(l.n, "titolo", "titoli")}, {l.is_public ? "pubblica" : "privata"}</span></Link></li>)}</ul> : <Empty title="Nessuna lista">Raccogli titoli per tema, umore o serata.</Empty>}
    <ActionForm action={saveList} className="panel grid gap-4 p-5"><h2 className="font-semibold">Nuova lista</h2><Field label="Nome" name="title" required maxLength={80} /><Area label="Descrizione" name="description" rows={2} maxLength={500} /><Check name="isPublic" label="Visibile a tutti" /><Submit>Crea lista</Submit></ActionForm></div>;
}
async function History({ v }: { v: V }) {
  const items = await history(v);
  if (!items.length) return <Empty title="Cronologia vuota">{v.prefs.history ? "Gli episodi che guardi compaiono qui." : <>La registrazione è spenta. Puoi riaccenderla nelle <Link className="link" href="/impostazioni">impostazioni</Link>.</>}</Empty>;
  return <><div className="mb-4 flex items-center justify-between gap-3"><Link className="link text-sm" href="/impostazioni">{v.prefs.history ? "Metti in pausa la cronologia" : "Cronologia in pausa: riattivala"}</Link><CallButton action={clearHistory} input={{}} confirm="Cancellare cronologia e progressi di tutti gli episodi?">Cancella tutto</CallButton></div>
    {[...Map.groupBy(items, (i) => i.day)].map(([day, list]) => <section key={day} className="mb-8"><h2 className="mb-2 font-semibold">{fmtDate(`${day}T12:00:00Z`)}</h2><ul>{list.map((h) => <li key={h.id} className="flex items-center gap-4 border-b border-line/60 py-2.5"><div className="@container w-10 shrink-0"><Poster slug={h.slug} title={h.anime_title} genres={[]} src={h.poster_url} sizes="40px" className="!rounded" /></div><Link href={`/guarda/${h.episode_id}`} className="min-w-0 flex-1 hover:text-koi"><span className="block truncate font-medium">{h.anime_title}</span><span className="block truncate text-sm text-mist">Ep. {h.number}{h.title && ` · ${h.title}`}{h.position_sec !== null && h.duration_sec && ` · fino a ${clock(h.position_sec)}`}</span></Link><CallButton action={clearHistory} input={{ id: h.id }} className="text-sm text-mist hover:text-paper" aria-label={`Togli ${h.anime_title} dalla cronologia`}>Togli</CallButton></li>)}</ul></section>)}</>;
}
