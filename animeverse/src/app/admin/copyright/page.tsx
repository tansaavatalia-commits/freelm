import type { Metadata } from "next";
import { requireStaff } from "@/server/admin";
import { withActor } from "@/server/db";
import { decideClaim } from "@/actions/admin";
import { ActionForm, Submit } from "@/components/form";
import { AHead, Box, Pill } from "@/components/admin";
import { Area, Select } from "@/components/ui";
import { fmtDate } from "@/lib/labels";

export const metadata: Metadata = { title: "Copyright" };
type C = { id: number; claimant: string; email: string; work: string; url: string; statement: string; status: "OPEN" | "UPHELD" | "REJECTED"; resolution: string; created_at: Date };
export default async function Claims() {
  const v = await requireStaff(), items = await withActor(v, (tx) => tx.many<C>("select * from copyright_claims order by status<>'OPEN',created_at desc limit 100"));
  return <><AHead title="Reclami copyright"><p>Se il reclamo è plausibile spegni prima la sorgente dalla scheda dell&apos;episodio, poi verifica.</p></AHead>{items.map((c) => <Box key={c.id}><div className="flex flex-wrap justify-between gap-2"><h2 className="font-semibold">{c.work}</h2><Pill tone={c.status === "OPEN" ? "gold" : c.status === "UPHELD" ? "bad" : "mist"}>{{ OPEN: "Da valutare", UPHELD: "Accolto", REJECTED: "Respinto" }[c.status]}</Pill></div><p className="text-sm text-mist [overflow-wrap:anywhere]">{c.claimant} ({c.email}), {fmtDate(c.created_at)}. Pagina: {c.url}</p><p className="my-3 whitespace-pre-wrap [overflow-wrap:anywhere]">{c.statement}</p>{c.status === "OPEN" ? <ActionForm action={decideClaim} className="grid gap-3"><input type="hidden" name="id" value={c.id} /><Select label="Esito" name="status" options={{ UPHELD: "Fondato", REJECTED: "Non fondato" }} /><Area label="Motivazione" name="resolution" rows={2} required /><div><Submit>Registra</Submit></div></ActionForm> : <p className="text-mist">{c.resolution}</p>}</Box>)}{!items.length && <p className="text-mist">Nessun reclamo.</p>}</>;
}
