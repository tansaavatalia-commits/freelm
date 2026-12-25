import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff } from "@/server/admin";
import { withActor } from "@/server/db";
import { grantPremium, setRole, suspend } from "@/actions/admin";
import { ActionForm, CallButton, Submit } from "@/components/form";
import { AHead, Box, Pill } from "@/components/admin";
import { Pager } from "@/components/ui";
import { ROLE, fmtDate } from "@/lib/labels";

export const metadata: Metadata = { title: "Utenti" };
type U = { id: string; email: string; role: keyof typeof ROLE; username: string; display_name: string; created_at: Date; suspended_until: Date | null; origin: string | null; until: Date | null; premium: boolean; full: number };
export default async function Users({ searchParams }: PageProps<"/admin/utenti">) {
  const v = await requireStaff(), sp = await searchParams, q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "", page = Math.min(9999, Math.max(1, Number(sp.pagina) || 1));
  const users = await withActor(v, (tx) => tx.many<U>(`select u.id,u.email,u.role,p.username,p.display_name,u.created_at,u.suspended_until,s.origin,s.current_period_end as until,coalesce(s.status in ('ACTIVE','TRIALING') and (s.current_period_end is null or s.current_period_end>now()),false) premium,(count(*) over())::int as "full"
    from users u join profiles p on p.user_id=u.id left join subscriptions s on s.user_id=u.id where $1='' or strpos(lower(u.email),lower($1))>0 or strpos(lower(p.username),lower($1))>0 order by u.role desc,u.created_at desc limit 30 offset $2`, [q, (page - 1) * 30]));
  return <><AHead title="Utenti" /><form className="mb-5 flex gap-2"><input name="q" defaultValue={q} aria-label="Email o nome utente" placeholder="Email o nome utente" className="field" /><button className="btn btn-line">Cerca</button></form>
    {users.map((u) => { const off = u.suspended_until && u.suspended_until > new Date(); return <Box key={u.id} className="!mb-3"><div className="flex flex-wrap items-center gap-x-4 gap-y-3"><div className="min-w-0 flex-1 basis-56"><p><Link className="font-semibold hover:text-koi" href={`/u/${u.username}`}>{u.display_name}</Link> <span className="text-mist">@{u.username}</span> {u.premium && <Pill tone="gold">Premium{u.origin === "MANUAL" && " omaggio"}</Pill>} {off && <Pill tone="bad">Sospeso fino al {fmtDate(u.suspended_until!)}</Pill>}</p><p className="truncate text-sm text-mist">{u.email}, iscritto il {fmtDate(u.created_at)}</p></div>
      {u.id === v.id ? <Pill>{ROLE[u.role]}, sei tu</Pill> : <><ActionForm action={setRole} className="flex items-center gap-2"><input type="hidden" name="id" value={u.id} /><select name="role" defaultValue={u.role} aria-label={`Ruolo di ${u.username}`} className="field !w-auto !min-h-9 !py-1">{Object.entries(ROLE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><Submit className="btn btn-line btn-sm">Cambia</Submit></ActionForm>{u.origin !== "STRIPE" || !u.premium ? <CallButton action={grantPremium} input={{ id: u.id, days: u.premium ? 0 : 30 }}>{u.premium ? "Togli Premium" : "Regala 30 giorni"}</CallButton> : null}{off ? <CallButton action={suspend} input={{ id: u.id, days: 0 }}>Riattiva</CallButton> : <CallButton action={suspend} input={{ id: u.id, days: 7 }} confirm={`Sospendere ${u.username} per 7 giorni? Viene disconnesso subito.`}>Sospendi 7 giorni</CallButton>}</>}</div></Box>; })}
    {!users.length && <p className="text-mist">Nessun utente trovato.</p>}<Pager page={page} pages={Math.ceil((users[0]?.full ?? 0) / 30)} href={(p) => `/admin/utenti?${new URLSearchParams({ q, pagina: String(p) })}`} /></>;
}
