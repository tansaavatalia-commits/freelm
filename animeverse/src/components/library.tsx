"use client";
import { useTr } from "#i18n";
import { useOptimistic, useRef, startTransition } from "react";
import { saveList, setFavorite, setScore, setStatus, toggleListItem } from "@/actions/library";
import { LIST, type ListStatus } from "@/lib/labels";
import { ActionForm, Submit, useCall } from "./form";
import { Icon } from "./icons";

type Entry = { status: ListStatus | null; is_favorite: boolean; score: number | null };
export function LibraryPanel({ animeId, entry, lists }: { animeId: number; entry: Entry; lists: { id: string; title: string; has: boolean }[] | null }) { const tr = useTr();
  const [e, patch] = useOptimistic(entry, (s, p: Partial<Entry>) => ({ ...s, ...p })), { error, run, pending } = useCall(), dialog = useRef<HTMLDialogElement>(null);
  const go = (p: Partial<Entry>, fn: () => ReturnType<typeof setStatus>) => { startTransition(() => patch(p)); run(fn); };
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2">
        <label className="relative"><span className="sr-only">{tr("Stato nella tua libreria")}</span>
          <select value={e.status ?? ""} disabled={pending} onChange={(x) => { const status = (x.target.value || null) as ListStatus | null; go({ status }, () => setStatus({ animeId, status })); }} className={`btn appearance-none pr-10 ${e.status ? "bg-mint text-abyss" : "btn-ghost"} [&>option]:bg-deep [&>option]:text-paper`}><option value="">{e.status ? tr("Togli dalla lista") : tr("Aggiungi alla lista")}</option>{Object.entries(LIST).map(([k, l]) => <option key={k} value={k}>{tr(l)}</option>)}</select>
          <Icon name="down" size={16} className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 ${e.status ? "text-abyss" : ""}`} /></label>
        <button type="button" aria-pressed={e.is_favorite} disabled={pending} onClick={() => go({ is_favorite: !e.is_favorite }, () => setFavorite({ animeId, on: !e.is_favorite }))} className="btn btn-ghost aria-pressed:text-koi"><Icon name="heart" fill={e.is_favorite} />{e.is_favorite ? tr("Preferito") : tr("Preferiti")}</button>
        {lists && <button type="button" onClick={() => dialog.current?.showModal()} className="btn btn-ghost"><Icon name="list" />{tr("Liste")}</button>}
      </div>
      <fieldset disabled={pending}><legend className="mb-1.5 text-sm text-mist">{tr("Il tuo voto")}{e.score ? `: ${e.score} su 10` : ""}</legend>
        <div className="flex max-w-sm">{Array.from({ length: 10 }, (_, i) => i + 1).map((n) => <button key={n} type="button" aria-label={tr("Vota {0}", n)} aria-pressed={e.score === n} onClick={() => { const score = e.score === n ? null : n; go({ score }, () => setScore({ animeId, score })); }} className={`grid h-10 flex-1 place-items-center border-y border-r border-line text-sm font-semibold first:rounded-l first:border-l last:rounded-r hover:bg-tide ${e.score && n <= e.score ? "!bg-gold text-abyss" : ""}`}>{n}</button>)}</div></fieldset>
      {error && <p role="alert" className="text-sm text-[#ff9aa6]">{error}</p>}
      {lists && <dialog ref={dialog} aria-label={tr("Le tue liste")} className="m-auto w-[min(92vw,26rem)] rounded-lg border border-line bg-deep p-5 text-paper backdrop:bg-black/70">
        <div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-semibold">{tr("Le tue liste")}</h2><button type="button" aria-label={tr("Chiudi")} className="grid size-11 place-items-center" onClick={() => dialog.current?.close()}><Icon name="close" /></button></div>
        <ul className="mb-4 max-h-64 overflow-y-auto">{lists.map((l) => <li key={l.id}><label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5 accent-koi" checked={l.has} disabled={pending} onChange={(x) => { const on = x.target.checked; run(() => toggleListItem({ listId: l.id, animeId, on })); }} />{l.title}</label></li>)}{!lists.length && <li className="text-mist">{tr("Non hai ancora liste.")}</li>}</ul>
        <ActionForm action={saveList} resetOnOk className="grid gap-2 border-t border-line pt-4"><input type="hidden" name="animeId" value={animeId} /><label className="label" htmlFor="nl">{tr("Nuova lista con questo titolo")}</label><div className="flex gap-2"><input id="nl" name="title" className="field" required maxLength={80} placeholder={tr("Es. Da vedere con gli amici")} /><Submit>{tr("Crea")}</Submit></div></ActionForm>
      </dialog>}
    </div>
  );
}
export function Summary({ slug }: { slug: string }) { const tr = useTr();
  const { pending, error, run } = useCall(), out = useRef<HTMLParagraphElement>(null);
  return <div className="mt-3"><button type="button" className="btn btn-line btn-sm" disabled={pending} onClick={() => run(async () => { const r = await fetch("/api/riassunto", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug }) }), d = await r.json(); return r.ok ? { data: d.text as string } : { error: d.error as string }; }, (t) => { out.current!.textContent = t; })}><Icon name="spark" size={16} />{pending ? tr("Sto leggendo la trama…") : tr("In breve, senza spoiler")}</button><p ref={out} aria-live="polite" className="mt-3 max-w-prose border-l-2 border-mint pl-4 empty:hidden" />{error && <p role="alert" className="mt-2 text-sm text-[#ff9aa6]">{error}</p>}</div>;
}
