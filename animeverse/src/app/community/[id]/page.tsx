import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getViewer } from "@/server/auth";
import { commentsFor, getDiscussion } from "@/server/community";
import { deleteOwn } from "@/actions/community";
import { CallButton } from "@/components/form";
import { Comments, Report } from "@/components/community";
import { Ad } from "@/components/offers";
import { Avatar, UserName, UserText } from "@/components/ui";
import { fmtDate } from "@/lib/labels";
import { clip } from "@/lib/text";

type P = PageProps<"/community/[id]">;
const load = cache(async (id: string) => { const d = /^\d{1,9}$/.test(id) ? await getDiscussion(await getViewer(), Number(id)) : null; return d?.status === "VISIBLE" ? d : null; });
export async function generateMetadata({ params }: P): Promise<Metadata> { const tr = await getTr(); const d = await load((await params).id); return d ? { title: d.title, description: d.has_spoiler ? tr("Discussione con spoiler.") : clip(d.body, 150), alternates: { canonical: `/community/${d.id}` } } : { title: tr("Discussione non trovata") }; }
export default async function Thread({ params }: P) { const tr = await getTr();
  const d = await load((await params).id), v = await getViewer();
  if (!d) notFound();
  const comments = await commentsFor(v, { discussionId: d.id });
  return <div className="wrap pt-10"><div className="max-w-3xl"><p className="text-sm"><Link className="link" href="/community">{tr("Community")}</Link>{d.anime_title && <> / <Link className="link" href={`/anime/${d.anime_slug}`}>{d.anime_title}</Link></>}</p>
    <h1 className="display mt-3 text-3xl [overflow-wrap:anywhere]">{d.title}</h1><p className="mt-4 flex items-center gap-2.5 text-mist"><Avatar name={d.display_name} hue={d.avatar_hue} url={d.avatar_url} size={32} /><UserName a={d} /><span className="text-sm">{fmtDate(d.created_at, tr.lang)}</span></p>
    <div className="mt-5 text-lg"><UserText body={d.body} spoiler={d.has_spoiler} /></div>{v && <div className="mt-4 flex gap-4">{v.id === d.user_id ? <CallButton action={deleteOwn} input={{ kind: "discussions" as const, id: d.id }} confirm={tr("Eliminare la discussione e tutte le risposte?")} className="text-sm text-mist hover:text-paper">{tr("Elimina")}</CallButton> : <Report type="DISCUSSION" id={d.id} />}</div>}
    <h2 className="display mb-5 mt-12 text-xl">{tr("Risposte")}</h2><Comments items={comments} v={v} target="discussionId" id={d.id} locked={d.is_locked} next={`/community/${d.id}`} /></div>{comments.length > 2 && <Ad v={v} />}</div>;
}
