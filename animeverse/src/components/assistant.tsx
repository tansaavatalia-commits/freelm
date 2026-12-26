"use client";
import { useTr } from "#i18n";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Answer } from "@/server/ai/assistant";
import { FORMAT, plural } from "@/lib/labels";
import { Icon } from "./icons";

type Turn = { q: string; a?: Answer & { overQuota: boolean }; error?: string };
const IDEAS = ["Un anime simile a Solo Leveling, con un protagonista molto forte e almeno 24 episodi", "Qualcosa di breve e malinconico, massimo 13 episodi", "Uno sportivo degli ultimi cinque anni, niente romance", "Un film fantasy da vedere in famiglia", "Cosa posso guardare subito qui?"];
export function Assistant({ ai, first }: { ai: boolean; name: string | null; first: string }) { const tr = useTr();
  const [turns, setTurns] = useState<Turn[]>([]), [text, setText] = useState(first), [busy, setBusy] = useState(false), end = useRef<HTMLDivElement>(null);
  useEffect(() => { if (turns.length) end.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, [turns]);
  const send = async (q: string) => {
    if (!q.trim() || busy) return;
    const history = turns.flatMap((t) => (t.a ? [{ role: "user", content: t.q }, { role: "assistant", content: `${t.a.reply} ${t.a.picks.map((p) => p.title).join(", ")}`.slice(0, 1200) }] : [])).slice(-6);
    setBusy(true); setText(""); setTurns((t) => [...t, { q }]);
    const done = (x: Partial<Turn>) => setTurns((t) => [...t.slice(0, -1), { q, ...x }]);
    try { const r = await fetch("/api/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: q, history }) }), d = await r.json(); done(r.ok ? { a: d } : { error: d.error }); } catch { done({ error: tr("Connessione assente. Riprova.") }); } finally { setBusy(false); }
  };
  const submit = (e: FormEvent) => { e.preventDefault(); void send(text); };
  return (
    <div className="max-w-4xl">
      {!turns.length && <ul className="mb-8 flex flex-col items-start gap-2">{IDEAS.map((x) => tr(x)).map((i) => <li key={i}><button type="button" onClick={() => void send(i)} className="rounded-md bg-deep px-4 py-3 text-left hover:bg-tide">{i}</button></li>)}</ul>}
      <div aria-live="polite" className="grid gap-10">{turns.map((t, n) => <section key={n} aria-label={t.q}><p className="ml-auto w-fit max-w-[85%] rounded-lg rounded-br-none bg-tide px-4 py-2.5">{t.q}</p>
        {t.error ? <p role="alert" className="mt-4 text-[#ff9aa6]">{t.error}</p> : !t.a ? <p className="mt-4 flex items-center gap-2 text-mist"><Icon name="spark" size={16} className="animate-pulse text-mint" />{tr("Cerco nel catalogo…")}</p> : <div className="mt-5 animate-rise"><p className="max-w-prose text-lg">{t.a.reply}</p>
          <ul className="mt-5 grid gap-x-8 gap-y-1 sm:grid-cols-2">{t.a.picks.map((p) => <li key={p.id} className="border-b border-line/60"><Link href={`/anime/${p.slug}`} className="group flex gap-4 py-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.poster_url ?? `/art/${p.slug}/poster.svg?g=${encodeURIComponent(p.genres.join(","))}`} alt="" width={64} height={96} loading="lazy" className="h-24 w-16 shrink-0 rounded object-cover" /><span className="min-w-0"><span className="block font-semibold group-hover:text-koi">{p.title}</span><span className="block text-sm text-mist">{tr(FORMAT[p.format])}{p.year ? `, ${p.year}` : ""}{p.episode_count ? `, ${plural(p.episode_count, tr("episodio"), tr("episodi"), tr.lang)}` : ""}{p.watchable && <span className="text-mint"> {tr("Guardabile qui")}</span>}</span><span className="mt-1 block text-sm">{p.why}</span></span></Link></li>)}</ul>
          {ai && !t.a.ai && <p className="mt-3 text-sm text-mist">{t.a.overQuota ? tr("Hai finito le domande all'AI per oggi: questa risposta usa la ricerca a regole.") : tr("Il modello AI non ha risposto in tempo: questa risposta usa la ricerca a regole.")}</p>}</div>}</section>)}</div>
      <div ref={end} />
      <form onSubmit={submit} className="sticky bottom-[calc(4.25rem+env(safe-area-inset-bottom))] mt-8 flex gap-2 rounded-lg border border-line bg-deep p-2 shadow-2xl lg:bottom-4"><label className="sr-only" htmlFor="domanda">{tr("La tua richiesta")}</label><input id="domanda" value={text} onChange={(e) => setText(e.target.value)} maxLength={500} autoComplete="off" placeholder={tr("Voglio un anime simile a…")} className="min-h-11 min-w-0 flex-1 bg-transparent px-3 outline-none" /><button className="btn btn-koi" disabled={busy || !text.trim()}>{tr("Chiedi")}</button></form>
    </div>
  );
}
