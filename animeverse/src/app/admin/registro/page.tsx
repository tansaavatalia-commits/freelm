import type { Metadata } from "next";
import { requireStaff } from "@/server/admin";
import { withActor } from "@/server/db";
import { AHead, Scroll } from "@/components/admin";
import { Pager } from "@/components/ui";

export const metadata: Metadata = { title: "Registro" };
const when = new Intl.DateTimeFormat("it-IT", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Rome" });
export default async function Audit({ searchParams }: PageProps<"/admin/registro">) {
  const v = await requireStaff(), page = Math.min(9999, Math.max(1, Number((await searchParams).pagina) || 1));
  const rows = await withActor(v, (tx) => tx.many<{ id: number; who: string | null; action: string; target: string; details: object; created_at: Date; full: number }>(`select l.id,p.username who,l.action,l.target,l.details,l.created_at,(count(*) over())::int as "full" from audit_log l left join profiles p on p.user_id=l.actor_id order by l.id desc limit 50 offset $1`, [(page - 1) * 50]));
  return <><AHead title="Registro"><p>Ogni modifica dello staff. Non si può cambiare né cancellare dall&apos;app.</p></AHead><Scroll><table className="table"><thead><tr><th>Quando</th><th>Chi</th><th>Azione</th><th>Su</th><th>Dettagli</th></tr></thead><tbody>{rows.map((r) => <tr key={r.id}><td className="whitespace-nowrap">{when.format(r.created_at)}</td><td>{r.who ?? "sistema"}</td><td className="whitespace-nowrap">{r.action}</td><td className="[overflow-wrap:anywhere]">{r.target}</td><td className="text-mist [overflow-wrap:anywhere]">{Object.entries(r.details).map(([k, x]) => `${k}: ${x}`).join(", ")}</td></tr>)}</tbody></table></Scroll>{!rows.length && <p className="py-6 text-mist">Ancora nessuna azione.</p>}<Pager page={page} pages={Math.ceil((rows[0]?.full ?? 0) / 50)} href={(p) => `/admin/registro?pagina=${p}`} /></>;
}
