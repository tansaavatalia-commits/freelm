"use client";
import { useTr } from "#i18n";
import { useState } from "react";

type Datum = { label: string; value: number };
/** Colonne di una sola serie: valore al passaggio o al focus, tabella equivalente sotto. */
export function Columns({ data, title, unit, every = 1 }: { data: Datum[]; title: string; unit: string; every?: number }) { const tr = useTr();
  const [at, setAt] = useState<number | null>(null), max = Math.max(1, ...data.map((d) => d.value)), peak = data.findIndex((d) => d.value === max), show = at ?? (data[peak]?.value ? peak : null);
  return (
    <figure>
      <figcaption className="mb-1 font-semibold">{title}</figcaption>
      <p className="mb-3 h-5 text-sm text-mist" aria-live="polite">{show !== null && data[show] ? <>{at === null && tr("Massimo: ")}{data[show].label}, <span className="font-semibold text-paper">{data[show].value.toLocaleString(tr.lang)}</span> {unit}</> : tr("Ancora nessun dato")}</p>
      <div className="flex h-40 items-stretch gap-0.5 border-b border-line" role="img" aria-label={tr("{0}. I valori sono nella tabella sotto.", title)} onPointerLeave={() => setAt(null)}>
        {data.map((d, i) => <div key={d.label} className="flex min-w-0 flex-1 cursor-default items-end justify-center" onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)}><div className={`w-full max-w-6 rounded-t ${at === i ? "bg-mint" : "bg-chart"}`} style={{ height: d.value ? `max(2px,${(d.value / max) * 100}%)` : 0 }} /></div>)}
      </div>
      <div aria-hidden className="mt-1.5 flex gap-0.5 text-xs text-mist">{data.map((d, i) => <span key={d.label} className="min-w-0 flex-1 whitespace-nowrap text-center">{i % every === 0 ? d.label : ""}</span>)}</div>
      <Table data={data} title={title} unit={unit} />
    </figure>
  );
}
export function Bars({ data, title, unit }: { data: Datum[]; title: string; unit: string }) { const tr = useTr();
  const max = Math.max(1, ...data.map((d) => d.value));
  return <figure><figcaption className="mb-3 font-semibold">{title}</figcaption>
    {data.length ? <dl className="grid grid-cols-[minmax(6rem,auto)_1fr] items-center gap-x-4 gap-y-2">{data.map((d) => <div key={d.label} className="contents"><dt className="truncate text-sm">{d.label}</dt><dd className="flex items-center gap-2.5"><span aria-hidden className="h-4 rounded-r bg-chart" style={{ width: `calc((100% - 4rem) * ${d.value / max})` }} /><span className="text-sm tabular-nums text-mist">{d.value.toLocaleString(tr.lang)}<span className="sr-only"> {unit}</span></span></dd></div>)}</dl> : <p className="text-mist">{tr("Ancora nessun dato")}</p>}</figure>;
}
const Table = ({ data, title, unit }: { data: Datum[]; title: string; unit: string }) => { const tr = useTr(); return <details className="mt-3 text-sm"><summary className="w-fit text-mist hover:text-paper">{tr("Mostra i dati")}</summary><div className="mt-2 max-h-56 overflow-y-auto"><table className="table"><caption className="sr-only">{title}</caption><thead><tr><th scope="col">{tr("Voce")}</th><th scope="col">{unit}</th></tr></thead><tbody>{data.map((d) => <tr key={d.label}><td>{d.label}</td><td className="tabular-nums">{d.value.toLocaleString(tr.lang)}</td></tr>)}</tbody></table></div></details>; };
export const Tile = ({ label, value, note }: { label: string; value: string | number; note?: string }) => { const tr = useTr(); return <div><dt className="text-sm text-mist">{label}</dt><dd className="mt-0.5 text-2xl font-semibold">{typeof value === "number" ? value.toLocaleString(tr.lang) : value}</dd>{note && <dd className="text-sm text-mist">{note}</dd>}</div>; };
