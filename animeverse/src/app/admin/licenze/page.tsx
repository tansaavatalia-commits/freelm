import type { Metadata } from "next";
import { requireStaff } from "@/server/admin";
import { withActor } from "@/server/db";
import { revokeLicense, saveLicense } from "@/actions/admin";
import { ActionForm, CallButton, Submit } from "@/components/form";
import { AHead, Box, Pill } from "@/components/admin";
import { Check, Field, Select } from "@/components/ui";
import { fmtDate, isoDay, plural } from "@/lib/labels";

export const metadata: Metadata = { title: "Licenze" };
const KIND = { OWNED: "Contenuto nostro", LICENSED: "Licenza acquisita", OPEN: "Licenza aperta", EMBED: "Canale YouTube ufficiale" };
type L = { id: number; name: string; kind: keyof typeof KIND; holder: string; proof_url: string | null; attribution: string; territories: string[]; starts_at: Date | null; ends_at: Date | null; watch_party_allowed: boolean; revoked_at: Date | null; sources: number };
export default async function Licenses() {
  const v = await requireStaff("editor"), admin = v.role === "admin", items = await withActor(v, (tx) => tx.many<L>("select l.*,(select count(*)::int from video_sources s where s.license_id=l.id) sources from licenses l order by l.revoked_at nulls first,l.ends_at nulls last,l.id")), now = new Date();
  return <><AHead title="Licenze"><p>Un video parte solo se collegato a una licenza valida per data e Paese. Revocarla lo blocca subito ovunque.</p></AHead>
    {items.map((l) => <Box key={l.id}><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold">{l.name}</h2><p className="text-mist">{KIND[l.kind]}, {l.holder}. {l.territories.length ? l.territories.join(", ") : "Tutto il mondo"}{l.ends_at && `, fino al ${fmtDate(l.ends_at)}`}. {plural(l.sources, "video", "video")}.{l.watch_party_allowed && " Visione di gruppo consentita."}</p>{l.proof_url && <a className="link text-sm" href={l.proof_url} target="_blank" rel="noopener noreferrer">Documento</a>}</div><Pill tone={l.revoked_at || (l.ends_at && l.ends_at < now) ? "bad" : l.starts_at && l.starts_at > now ? "gold" : "mint"}>{l.revoked_at ? "Revocata" : l.ends_at && l.ends_at < now ? "Scaduta" : l.starts_at && l.starts_at > now ? "Futura" : "Valida"}</Pill></div>
      {admin && <div className="mt-3 flex flex-wrap items-start gap-3"><details className="min-w-0 flex-1"><summary className="text-mist">Modifica</summary><Form l={l} /></details><CallButton action={revokeLicense} input={{ id: l.id, revoked: !l.revoked_at }} confirm={l.revoked_at ? undefined : `Revocare la licenza? ${plural(l.sources, "video si blocca", "video si bloccano")} subito.`}>{l.revoked_at ? "Ripristina" : "Revoca"}</CallButton></div>}</Box>)}
    {admin && <Box title="Nuova licenza"><Form /></Box>}</>;
}
const Form = ({ l }: { l?: L }) => <ActionForm action={saveLicense} resetOnOk={!l} className="mt-4 grid gap-4 sm:grid-cols-2">{l && <input type="hidden" name="id" value={l.id} />}<Field label="Nome" name="name" required defaultValue={l?.name} /><Select label="Tipo" name="kind" options={KIND} defaultValue={l?.kind} /><Field label="Titolare dei diritti" name="holder" required defaultValue={l?.holder} /><Field label="Link al contratto, alla licenza o al canale" name="proof" type="url" defaultValue={l?.proof_url ?? ""} /><div className="sm:col-span-2"><Field label="Attribuzione da mostrare" name="attribution" defaultValue={l?.attribution} /></div><Field label="Paesi (vuoto = tutto il mondo)" name="territories" defaultValue={l?.territories.join(", ")} placeholder="IT, CH" /><div className="self-end pb-2"><Check name="party" label="Visione di gruppo consentita" defaultChecked={l?.watch_party_allowed} /></div><Field label="Dal" name="starts" type="date" defaultValue={l?.starts_at ? isoDay(l.starts_at) : ""} /><Field label="Fino al (escluso)" name="ends" type="date" defaultValue={l?.ends_at ? isoDay(l.ends_at) : ""} /><div><Submit>Salva licenza</Submit></div></ActionForm>;
