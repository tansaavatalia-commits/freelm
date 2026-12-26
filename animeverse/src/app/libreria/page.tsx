import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import Link from "next/link";
import { requireViewer } from "@/server/auth";
import { history, library, libraryCounts, myLists } from "@/server/library";
import { clearHistory, saveList } from "@/actions/library";
import { ActionForm, CallButton, Submit } from "@/components/form";
import { AnimeCard, Area, Check, Empty, Field, GRID, PageHead, Poster, Tabs } from "@/components/ui";
import { LIST, clock, fmtDate, plural, type ListStatus } from "@/lib/labels";

export async function generateMetadata(): Promise<Metadata> { const tr = await getTr(); return { title: tr("Libreria"), robots: { index: false } }; }
const VIEWS: Record<string, ListStatus | "FAVORITE"> = { "in-visione": "WATCHING", "da-vedere": "PLANNED", preferiti: "FAVORITE", completati: "COMPLETED", "in-pausa": "PAUSED", abbandonati: "DROPPED" };
const NAMES: Record<string, string> = { ...LIST, FAVORITE: "Preferiti", COMPLETED: "Completati", DROPPED: "Abbandonati" };

export default async function Library({ searchParams }: PageProps<"/libreria">) { const tr = await getTr();
  const v = await requireViewer("/libreria"), q = (await searchParams).vista, view = typeof q === "string" && (Object.hasOwn(VIEWS, q) || q === "liste" || q === "cronologia") ? q : "in-visione", counts = await libraryCounts(v);
  const tabs = [...Object.entries(VIEWS).map(([k, s]) => ({ key: k, href: `/libreria?vista=${k}`, label: tr(NAMES[s]!), n: counts[s] ?? 0 })), { key: "liste", href: "/libreria?vista=liste", label: tr("Le mie liste") }, { key: "cronologia", href: "/libreria?vista=cronologia", label: tr("Cronologia") }];
  return <><PageHead title={tr("Libreria")} /><div className="wrap"><Tabs items={tabs} current={view} /><div className="pt-8">{view === "liste" ? <Lists v={v} /> : view === "cronologia" ? <History v={v} /> : <Entries v={v} status={VIEWS[view]!} />}</div></div></>;
}
type V = Awaited<ReturnType<typeof requireViewer>>;
async function Entries({ v, status }: { v: V; status: ListStatus | "FAVORITE" }) { const tr = await getTr();
  const items = await library(v, status);
  if (!items.length) return <Empty title={tr("Qui non c'è ancora niente")}><Link className="link" href="/catalogo">{tr("Apri il catalogo")}</Link> {tr("e aggiungi un titolo dalla sua scheda.")}</Empty>;
  return <div className={GRID}>{items.map((a) => <AnimeCard key={a.id} a={a} note={[a.seen > 0 && (a.episode_count ? tr("{0} di {1} visti", a.seen, a.episode_count) : tr("{0} visti", a.seen)), a.my_score && tr("Il tuo voto: {0}", a.my_score)].filter(Boolean).join(" · ") || undefined} />)}</div>;
}
async function Lists({ v }: { v: V }) { const tr = await getTr();
  const items = await myLists(v);
  return <div className="grid items-start gap-10 lg:grid-cols-[1fr_22rem]">{items.length ? <ul>{items.map((l) => <li key={l.id} className="border-b border-line/60"><Link href={`/liste/${l.id}`} className="flex items-baseline justify-between gap-4 py-4 hover:text-koi"><span><span className="text-lg font-semibold">{l.title}</span>{l.description && <span className="block text-mist">{l.description}</span>}</span><span className="shrink-0 text-sm text-mist">{plural(l.n, tr("titolo"), tr("titoli"), tr.lang)}, {l.is_public ? tr("pubblica") : tr("privata")}</span></Link></li>)}</ul> : <Empty title={tr("Nessuna lista")}>{tr("Raccogli titoli per tema, umore o serata.")}</Empty>}
    <ActionForm action={saveList} className="panel grid gap-4 p-5"><h2 className="font-semibold">{tr("Nuova lista")}</h2><Field label={tr("Nome")} name="title" required maxLength={80} /><Area label={tr("Descrizione")} name="description" rows={2} maxLength={500} /><Check name="isPublic" label={tr("Visibile a tutti")} /><Submit>{tr("Crea lista")}</Submit></ActionForm></div>;
}
async function History({ v }: { v: V }) { const tr = await getTr();
  const items = await history(v);
  if (!items.length) return <Empty title={tr("Cronologia vuota")}>{v.prefs.history ? tr("Gli episodi che guardi compaiono qui.") : <>{tr("La registrazione è spenta. Puoi riaccenderla nelle")} <Link className="link" href="/impostazioni">{tr("impostazioni")}</Link>.</>}</Empty>;
  return <><div className="mb-4 flex items-center justify-between gap-3"><Link className="link text-sm" href="/impostazioni">{v.prefs.history ? tr("Metti in pausa la cronologia") : tr("Cronologia in pausa: riattivala")}</Link><CallButton action={clearHistory} input={{}} confirm={tr("Cancellare cronologia e progressi di tutti gli episodi?")}>{tr("Cancella tutto")}</CallButton></div>
    {[...Map.groupBy(items, (i) => i.day)].map(([day, list]) => <section key={day} className="mb-8"><h2 className="mb-2 font-semibold">{fmtDate(`${day}T12:00:00Z`, tr.lang)}</h2><ul>{list.map((h) => <li key={h.id} className="flex items-center gap-4 border-b border-line/60 py-2.5"><div className="@container w-10 shrink-0"><Poster slug={h.slug} title={h.anime_title} genres={[]} src={h.poster_url} sizes="40px" className="!rounded" /></div><Link href={`/guarda/${h.episode_id}`} className="min-w-0 flex-1 hover:text-koi"><span className="block truncate font-medium">{h.anime_title}</span><span className="block truncate text-sm text-mist">{tr("Ep.")} {h.number}{h.title && ` · ${h.title}`}{h.position_sec !== null && h.duration_sec && tr(" · fino a {0}", clock(h.position_sec))}</span></Link><CallButton action={clearHistory} input={{ id: h.id }} className="text-sm text-mist hover:text-paper" aria-label={tr("Togli {0} dalla cronologia", h.anime_title)}>{tr("Togli")}</CallButton></li>)}</ul></section>)}</>;
}
