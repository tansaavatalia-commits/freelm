import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff } from "@/server/admin";
import { withActor } from "@/server/db";
import { decideReport, lockThread, setContent } from "@/actions/admin";
import { CallButton } from "@/components/form";
import { AHead, Box, Scroll } from "@/components/admin";
import { REASON, ago, plural } from "@/lib/labels";
import { clip } from "@/lib/text";

export const metadata: Metadata = { title: "Moderazione" };
type R = { id: number; target_type: "REVIEW" | "COMMENT" | "DISCUSSION" | "PROFILE"; target_id: string; reason: keyof typeof REASON; details: string; created_at: Date; n: number; body: string | null; author: string | null };
const TYPE = { REVIEW: "Recensione", COMMENT: "Commento", DISCUSSION: "Discussione", PROFILE: "Profilo" };
export default async function Moderation() {
  const v = await requireStaff("moderator"), d = await withActor(v, async (tx) => ({
    reports: await tx.many<R>(`select distinct on (r.target_type,r.target_id) r.*,(count(*) over (partition by r.target_type,r.target_id))::int n,
      coalesce(rv.title||': '||rv.body,c.body,d.title||': '||d.body,pp.bio) body,coalesce(p.username,pp.username) author
      from reports r left join reviews rv on r.target_type='REVIEW' and rv.id::text=r.target_id left join comments c on r.target_type='COMMENT' and c.id::text=r.target_id
      left join discussions d on r.target_type='DISCUSSION' and d.id::text=r.target_id left join profiles pp on r.target_type='PROFILE' and pp.user_id::text=r.target_id
      left join profiles p on p.user_id=coalesce(rv.user_id,c.user_id,d.user_id) where r.status='OPEN' order by r.target_type,r.target_id,r.created_at limit 100`),
    removed: await tx.many<{ type: "REVIEW" | "COMMENT" | "DISCUSSION"; id: number; body: string; created_at: Date }>("select * from (select 'REVIEW' as type,id,title||': '||body as body,created_at from reviews where status='REMOVED' union all select 'COMMENT',id,body,created_at from comments where status='REMOVED' union all select 'DISCUSSION',id,title,created_at from discussions where status='REMOVED') x order by created_at desc limit 30"),
    threads: await tx.many<{ id: number; title: string; is_locked: boolean; last_activity_at: Date }>("select id,title,is_locked,last_activity_at from discussions where status='VISIBLE' order by last_activity_at desc limit 15"),
  }));
  return <><AHead title="Moderazione" />
    {d.reports.map((r) => <Box key={r.id}><p className="text-sm text-mist">{TYPE[r.target_type]}{r.author && <> di <Link className="link" href={`/u/${r.author}`}>{r.author}</Link></>}, {plural(r.n, "segnalazione", "segnalazioni")}, {ago(r.created_at)}</p><p className="mt-1 font-semibold">{REASON[r.reason]}{r.details && `: ${r.details}`}</p><blockquote className="my-3 whitespace-pre-wrap rounded bg-abyss p-3 [overflow-wrap:anywhere]">{r.body === null ? "Contenuto già eliminato dall'autore." : clip(r.body || "(vuoto)", 1200)}</blockquote><div className="flex gap-2"><CallButton action={decideReport} input={{ id: r.id, remove: true }} className="btn btn-koi btn-sm" confirm="Rimuovere il contenuto?">{r.target_type === "PROFILE" ? "Svuota bio e avatar" : "Rimuovi"}</CallButton><CallButton action={decideReport} input={{ id: r.id, remove: false }}>Va bene così</CallButton></div></Box>)}
    {!d.reports.length && <p className="mb-8 rounded-lg bg-deep p-6 text-mist">Nessuna segnalazione aperta.</p>}
    <Box title="Discussioni recenti"><Scroll><table className="table"><tbody>{d.threads.map((t) => <tr key={t.id}><td><Link className="hover:text-koi" href={`/community/${t.id}`}>{t.title}</Link></td><td className="whitespace-nowrap text-mist">{ago(t.last_activity_at)}</td><td className="whitespace-nowrap text-right"><CallButton action={lockThread} input={{ id: t.id, locked: !t.is_locked }}>{t.is_locked ? "Riapri" : "Chiudi"}</CallButton></td></tr>)}</tbody></table></Scroll></Box>
    {d.removed.length > 0 && <Box title="Contenuti rimossi"><Scroll><table className="table"><tbody>{d.removed.map((c) => <tr key={c.type + c.id}><td className="whitespace-nowrap text-mist">{TYPE[c.type]}</td><td>{clip(c.body, 160)}</td><td className="text-right"><CallButton action={setContent} input={{ type: c.type, id: c.id, status: "VISIBLE" as const }}>Ripristina</CallButton></td></tr>)}</tbody></table></Scroll></Box>}</>;
}
