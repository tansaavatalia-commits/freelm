import type { Metadata } from "next";
import { requireStaff } from "@/server/admin";
import { withActor } from "@/server/db";
import { answerRequest } from "@/actions/admin";
import { ActionForm, Submit } from "@/components/form";
import { AHead, Box } from "@/components/admin";
import { REQUEST, plural } from "@/lib/labels";

export const metadata: Metadata = { title: "Richieste" };
export default async function Requests() {
  const v = await requireStaff("editor"), items = await withActor(v, (tx) => tx.many<{ id: number; title: string; note: string; status: string; staff_reply: string; vote_count: number }>("select id,title,note,status,staff_reply,vote_count from title_requests order by status in ('DONE','REJECTED'),vote_count desc,id limit 200"));
  return <><AHead title="Richieste"><p>I titoli più votati sono i primi per cui cercare una licenza o un partner.</p></AHead>{items.map((r) => <Box key={r.id}><h2 className="font-semibold">{r.title} <span className="font-normal text-mist">{plural(r.vote_count, "voto", "voti")}</span></h2>{r.note && <p className="text-mist">{r.note}</p>}<ActionForm action={answerRequest} className="mt-3 flex flex-wrap items-center gap-2"><input type="hidden" name="id" value={r.id} /><select name="status" defaultValue={r.status} aria-label="Stato" className="field !w-auto">{Object.entries(REQUEST).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><input name="reply" defaultValue={r.staff_reply} maxLength={500} aria-label="Risposta pubblica" placeholder="Risposta pubblica" className="field !w-auto min-w-40 flex-1" /><Submit className="btn btn-line">Salva</Submit></ActionForm></Box>)}{!items.length && <p className="text-mist">Nessuna richiesta.</p>}</>;
}
