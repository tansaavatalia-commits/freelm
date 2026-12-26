import { useTr } from "#i18n";
import Link from "next/link";
import type { Activity, Comment, Review } from "@/server/community";
import type { Viewer } from "@/server/auth";
import { addComment, deleteOwn, report, voteReview } from "@/actions/community";
import { REASON, ago, names } from "@/lib/labels";
import { ActionForm, CallButton, Submit } from "./form";
import { Area, Avatar, Check, Empty, Select, UserName, UserText } from "./ui";
import { Icon } from "./icons";

const VERB: Record<string, string> = { COMPLETED: "ha completato", FAVORITE: "ha messo tra i preferiti", REVIEW: "ha recensito", DISCUSSION: "ha aperto", LIST: "ha creato la lista" };
export const ActivityLine = ({ a }: { a: Activity }) => { const tr = useTr(); return <li className="flex items-start gap-2.5"><Avatar name={a.display_name} hue={a.avatar_hue} url={a.avatar_url} size={28} /><p><UserName a={a} /> <span className="text-mist">{tr(VERB[a.kind] ?? "")}</span> <Link href={a.link} className="font-medium hover:text-koi" prefetch={false}>{a.label || a.anime_title}</Link><span className="ml-2 text-sm text-mist">{ago(a.created_at, tr.lang)}</span></p></li>; };

export function Report({ type, id }: { type: "REVIEW" | "COMMENT" | "DISCUSSION" | "PROFILE"; id: string | number }) { const tr = useTr();
  return <details className="relative inline-block"><summary className="flex list-none items-center gap-1 text-sm text-mist hover:text-paper [&::-webkit-details-marker]:hidden"><Icon name="flag" size={14} />{tr("Segnala")}</summary>
    <ActionForm action={report} className="absolute left-0 z-20 mt-1 grid w-64 gap-3 rounded-md border border-line bg-deep p-4 shadow-2xl"><input type="hidden" name="type" value={type} /><input type="hidden" name="id" value={id} /><Select label={tr("Motivo")} name="reason" id={`r-${type}-${id}`} aria-label={tr("Motivo")} options={names(tr, REASON)} empty={tr("Scegli")} /><Submit className="btn btn-koi btn-sm">{tr("Invia segnalazione")}</Submit></ActionForm></details>;
}
export function ReviewItem({ r, v, linked }: { r: Review; v: Viewer | null; linked?: boolean }) { const tr = useTr();
  return <article className="border-b border-line/60 py-6 first:pt-0" id={`recensione-${r.id}`}>
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-mist"><Avatar name={r.display_name} hue={r.avatar_hue} url={r.avatar_url} size={32} /><UserName a={r} /><span className="flex items-center gap-1 font-semibold text-gold"><Icon name="star" size={15} fill />{r.score}</span>{linked && <Link href={`/anime/${r.anime_slug}`} className="link">{r.anime_title}</Link>}<span className="text-sm">{ago(r.created_at, tr.lang)}</span></div>
    <h3 className="mb-1.5 mt-3 text-lg font-semibold">{r.title}</h3><div className="max-w-prose"><UserText body={r.body} spoiler={r.has_spoiler} /></div>
    <div className="mt-3 flex flex-wrap items-center gap-4">{r.user_id === v?.id ? <CallButton action={deleteOwn} input={{ kind: "reviews" as const, id: r.id }} confirm={tr("Eliminare la recensione?")} className="text-sm text-mist hover:text-paper">{tr("Elimina")}</CallButton>
      : <><CallButton action={voteReview} input={{ id: r.id, on: !r.voted }} aria-pressed={r.voted} className="btn btn-line btn-sm aria-pressed:border-mint aria-pressed:text-mint">{tr("Utile")}{r.helpful_count > 0 && ` (${r.helpful_count})`}</CallButton>{v && <Report type="REVIEW" id={r.id} />}</>}</div>
  </article>;
}
type Target = "animeId" | "episodeId" | "discussionId";
const Write = ({ target, id, parent, label }: { target: Target; id: number; parent?: number; label?: string }) => { const tr = useTr(); return (
  <ActionForm action={addComment} resetOnOk className="grid gap-2.5"><input type="hidden" name="target" value={target} /><input type="hidden" name="targetId" value={id} />{parent && <input type="hidden" name="parentId" value={parent} />}
    <Area label={label ?? tr("Scrivi un commento")} name="body" id={`c-${parent ?? "nuovo"}`} aria-label={label ?? tr("Scrivi un commento")} rows={parent ? 2 : 3} required maxLength={2000} /><div className="flex flex-wrap items-center justify-between gap-3"><Check name="spoiler" label={tr("Contiene spoiler")} /><Submit className="btn btn-koi btn-sm">{tr("Pubblica")}</Submit></div></ActionForm>
); };
export function Comments({ items, v, target, id, locked, next }: { items: Comment[]; v: Viewer | null; target: Target; id: number; locked?: boolean; next: string }) { const tr = useTr();
  const top = items.filter((c) => !c.parent_id), kids = Map.groupBy(items.filter((c) => c.parent_id), (c) => c.parent_id!);
  const One = ({ c, child }: { c: Comment; child?: boolean }) => <div className="flex gap-3" id={`commento-${c.id}`}><Avatar name={c.display_name} hue={c.avatar_hue} url={c.avatar_url} size={child ? 28 : 36} /><div className="min-w-0 flex-1"><p className="text-sm text-mist"><UserName a={c} /> {ago(c.created_at, tr.lang)}</p>
    <div className="mt-1 max-w-prose">{c.status === "REMOVED" ? <p className="text-mist">{tr("Rimosso dalla moderazione.")}</p> : <UserText body={c.body} spoiler={c.has_spoiler} />}</div>
    {v && c.status === "VISIBLE" && <div className="mt-1.5 flex flex-wrap items-start gap-4">{!child && !locked && <details className="group min-w-0 open:w-full"><summary className="list-none text-sm text-mist hover:text-paper [&::-webkit-details-marker]:hidden">{tr("Rispondi")}</summary><div className="mt-2"><Write target={target} id={id} parent={c.id} label={tr("La tua risposta")} /></div></details>}
      {c.user_id === v.id ? <CallButton action={deleteOwn} input={{ kind: "comments" as const, id: c.id }} confirm={tr("Eliminare il commento?")} className="text-sm text-mist hover:text-paper">{tr("Elimina")}</CallButton> : <Report type="COMMENT" id={c.id} />}</div>}</div></div>;
  return <div className="grid gap-6">
    {locked ? <p className="text-mist">{tr("La discussione è chiusa: puoi leggere ma non rispondere.")}</p> : v ? <Write target={target} id={id} /> : <p className="text-mist"><Link className="link" href={`/accedi?next=${encodeURIComponent(next)}`}>{tr("Accedi")}</Link> {tr("per partecipare.")}</p>}
    {top.length ? <ul className="grid gap-6">{top.map((c) => <li key={c.id}><One c={c} />{kids.get(c.id) && <ul className="ml-6 mt-4 grid gap-4 border-l border-line pl-4 sm:ml-12">{kids.get(c.id)!.toReversed().map((k) => <li key={k.id}><One c={k} child /></li>)}</ul>}</li>)}</ul> : <Empty title={tr("Ancora nessun commento")}>{!locked && tr("Rompi il ghiaccio: basta una frase.")}</Empty>}
  </div>;
}
