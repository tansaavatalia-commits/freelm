import type { Metadata } from "next";
import Link from "next/link";
import { getViewer } from "@/server/auth";
import { calendar } from "@/server/catalog";
import { Empty, PageHead } from "@/components/ui";
import { fmtTime, fmtWeekday, isoDay } from "@/lib/labels";

export const metadata: Metadata = { title: "Calendario degli episodi", description: "Gli episodi in uscita giorno per giorno, con orari italiani.", alternates: { canonical: "/calendario" } };

export default async function Calendar({ searchParams }: PageProps<"/calendario">) {
  const p = await searchParams, week = Math.max(-26, Math.min(12, Number(p.settimana) || 0)), only = p.mie === "1", v = await getViewer();
  const today = isoDay(new Date()), base = new Date(`${today}T12:00:00Z`), monday = new Date(base.getTime() - ((base.getUTCDay() + 6) % 7) * 864e5 + week * 7 * 864e5);
  // finestra larga di qualche ora: il giorno è quello italiano, calcolato sotto
  const all = await calendar(v, new Date(monday.getTime() - 14 * 36e5), 8), items = only ? all.filter((i) => i.mine) : all;
  const days = Array.from({ length: 7 }, (_, i) => isoDay(new Date(monday.getTime() + i * 864e5)));
  const href = (w: number, m = only) => `/calendario?${new URLSearchParams({ ...(w ? { settimana: String(w) } : {}), ...(m ? { mie: "1" } : {}) })}`;
  return (
    <>
      <PageHead title="Calendario"><p>Orari italiani della prima trasmissione, da TVmaze. Una data può slittare.</p></PageHead>
      <div className="wrap">
        <div className="mb-6 flex flex-wrap gap-2"><Link className="btn btn-line btn-sm" href={href(week - 1)}>Settimana prima</Link>{week !== 0 && <Link className="btn btn-line btn-sm" href={href(0)}>Oggi</Link>}<Link className="btn btn-line btn-sm" href={href(week + 1)}>Settimana dopo</Link>
          {v && <Link className="btn btn-line btn-sm aria-pressed:bg-mint aria-pressed:text-abyss" aria-pressed={only} role="button" href={href(week, !only)}>Solo la mia lista</Link>}</div>
        {!items.length && <Empty title={only ? "Nessuna uscita per i titoli in lista" : "Nessuna uscita in questa settimana"} />}
        <div className="grid gap-x-6 gap-y-8 md:grid-cols-2 xl:grid-cols-7 xl:gap-x-4">{days.map((d) => { const list = items.filter((i) => isoDay(i.aired_at) === d); return (
          <section key={d} aria-label={fmtWeekday(`${d}T12:00:00Z`)} className={list.length ? "" : "max-md:hidden"}>
            <h2 className={`border-b-2 pb-2 font-semibold first-letter:uppercase ${d === today ? "border-koi text-koi" : "border-line"}`}>{fmtWeekday(`${d}T12:00:00Z`)}</h2>
            <ul>{list.map((e) => <li key={e.id} className="border-b border-line/50"><Link prefetch={false} href={e.playable ? `/guarda/${e.id}` : `/anime/${e.slug}?stagione=${e.season}#episodi`} className="flex gap-3 py-2.5 hover:text-koi xl:flex-col xl:gap-0.5"><time dateTime={e.aired_at.toISOString()} className="shrink-0 tabular-nums text-mist">{fmtTime(e.aired_at)}</time><span className="min-w-0"><span className="font-medium">{e.anime_title}</span><span className="block text-sm text-mist">Ep. {e.number}{e.mine && <span className="ml-1.5 text-mint">In lista</span>}</span></span></Link></li>)}{!list.length && <li className="py-2.5 text-sm text-mist">Niente in programma</li>}</ul>
          </section>); })}</div>
      </div>
    </>
  );
}
