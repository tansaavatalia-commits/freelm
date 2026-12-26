import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import Link from "next/link";
import { requireViewer } from "@/server/auth";
import { tasteProfile } from "@/server/recommend";
import { Bars, Columns, Tile } from "@/components/charts";
import { Empty, PageHead } from "@/components/ui";
import { plural } from "@/lib/labels";

export async function generateMetadata(): Promise<Metadata> { const tr = await getTr(); return { title: tr("Le tue statistiche"), robots: { index: false } }; }
const month = (lang: string) => new Intl.DateTimeFormat(lang, { month: "short", year: "2-digit", timeZone: "UTC" });
export default async function Stats() { const tr = await getTr();
  const v = await requireViewer("/statistiche"), t = await tasteProfile(v), now = new Date();
  const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + i, 1)); return { label: month(tr.lang).format(d), value: t.months.find((m) => m.month === d.toISOString().slice(0, 7))?.minutes ?? 0 }; });
  const votes = t.scores.reduce((n, s) => n + s.n, 0), avg = votes ? t.scores.reduce((n, s) => n + s.score * s.n, 0) / votes : null, box = "panel p-5 sm:p-6";
  const decade = t.decades.toSorted((a, b) => b.n - a.n)[0], g = t.genres.map((x) => x.name.toLowerCase());
  return <><PageHead title={tr("Le tue statistiche")}>{g.length > 0 && <p>{tr("Il tuo profilo: soprattutto")} {g.slice(0, 3).join(", ")}{decade && tr(", con una preferenza per gli anni {0}", decade.decade < 2000 ? `'${String(decade.decade).slice(2)}` : decade.decade)}{tr(". Lo usiamo per i consigli in homepage.")}</p>}</PageHead><div className="wrap grid gap-6">
    <dl className="grid grid-cols-2 gap-6 border-y border-line/60 py-5 sm:grid-cols-5"><Tile label={tr("Tempo di visione")} value={t.minutes >= 60 ? `${Math.floor(t.minutes / 60)} h ${t.minutes % 60} min` : `${t.minutes} min`} /><Tile label={tr("Episodi")} value={t.episodes} /><Tile label={tr("Completati")} value={t.totals.COMPLETED ?? 0} /><Tile label={tr("Voto medio")} value={avg ? avg.toFixed(1).replace(".", ",") : "–"} note={plural(votes, tr("voto"), tr("voti"), tr.lang)} /><Tile label={tr("Giorni di fila")} value={t.streak} /></dl>
    {!t.genres.length && !votes ? <Empty title={tr("Servono un po' di dati")}>{tr("Aggiungi titoli alla")} <Link className="link" href="/libreria">{tr("libreria")}</Link> {tr("o dai qualche voto.")}</Empty> : null}
    <div className="grid gap-6 lg:grid-cols-2"><div className={box}><Columns title={tr("Minuti guardati per mese")} unit={tr("minuti")} data={months} every={2} /></div><div className={box}><Columns title={tr("Distribuzione dei tuoi voti")} unit={tr("titoli")} data={Array.from({ length: 10 }, (_, i) => ({ label: String(i + 1), value: t.scores.find((s) => s.score === i + 1)?.n ?? 0 }))} /></div>
      <div className={box}><Bars title={tr("Generi che scegli di più")} unit={tr("titoli")} data={t.genres.map((x) => ({ label: x.name, value: x.weight }))} /></div><div className={box}><Bars title={tr("Studi ricorrenti")} unit={tr("titoli")} data={t.studios.map((x) => ({ label: x.name, value: x.n }))} /></div></div></div></>;
}
