import type { Metadata } from "next";
import Link from "next/link";
import { requireViewer } from "@/server/auth";
import { tasteProfile } from "@/server/recommend";
import { Bars, Columns, Tile } from "@/components/charts";
import { Empty, PageHead } from "@/components/ui";
import { plural } from "@/lib/labels";

export const metadata: Metadata = { title: "Le tue statistiche", robots: { index: false } };
const month = new Intl.DateTimeFormat("it-IT", { month: "short", year: "2-digit", timeZone: "UTC" });
export default async function Stats() {
  const v = await requireViewer("/statistiche"), t = await tasteProfile(v), now = new Date();
  const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + i, 1)); return { label: month.format(d), value: t.months.find((m) => m.month === d.toISOString().slice(0, 7))?.minutes ?? 0 }; });
  const votes = t.scores.reduce((n, s) => n + s.n, 0), avg = votes ? t.scores.reduce((n, s) => n + s.score * s.n, 0) / votes : null, box = "panel p-5 sm:p-6";
  const decade = t.decades.toSorted((a, b) => b.n - a.n)[0], g = t.genres.map((x) => x.name.toLowerCase());
  return <><PageHead title="Le tue statistiche">{g.length > 0 && <p>Il tuo profilo: soprattutto {g.slice(0, 3).join(", ")}{decade && `, con una preferenza per gli anni ${decade.decade < 2000 ? `'${String(decade.decade).slice(2)}` : decade.decade}`}. Lo usiamo per i consigli in homepage.</p>}</PageHead><div className="wrap grid gap-6">
    <dl className="grid grid-cols-2 gap-6 border-y border-line/60 py-5 sm:grid-cols-5"><Tile label="Tempo di visione" value={t.minutes >= 60 ? `${Math.floor(t.minutes / 60)} h ${t.minutes % 60} min` : `${t.minutes} min`} /><Tile label="Episodi" value={t.episodes} /><Tile label="Completati" value={t.totals.COMPLETED ?? 0} /><Tile label="Voto medio" value={avg ? avg.toFixed(1).replace(".", ",") : "–"} note={plural(votes, "voto", "voti")} /><Tile label="Giorni di fila" value={t.streak} /></dl>
    {!t.genres.length && !votes ? <Empty title="Servono un po' di dati">Aggiungi titoli alla <Link className="link" href="/libreria">libreria</Link> o dai qualche voto.</Empty> : null}
    <div className="grid gap-6 lg:grid-cols-2"><div className={box}><Columns title="Minuti guardati per mese" unit="minuti" data={months} every={2} /></div><div className={box}><Columns title="Distribuzione dei tuoi voti" unit="titoli" data={Array.from({ length: 10 }, (_, i) => ({ label: String(i + 1), value: t.scores.find((s) => s.score === i + 1)?.n ?? 0 }))} /></div>
      <div className={box}><Bars title="Generi che scegli di più" unit="titoli" data={t.genres.map((x) => ({ label: x.name, value: x.weight }))} /></div><div className={box}><Bars title="Studi ricorrenti" unit="titoli" data={t.studios.map((x) => ({ label: x.name, value: x.n }))} /></div></div></div></>;
}
