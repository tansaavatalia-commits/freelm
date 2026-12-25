import type { Metadata } from "next";
import { requireStaff } from "@/server/admin";
import { withActor } from "@/server/db";
import { saveBanner, saveSection, setBanner } from "@/actions/admin";
import { ActionForm, CallButton, Submit } from "@/components/form";
import { AHead, Box, Pill } from "@/components/admin";
import { Check, Field } from "@/components/ui";
import { fmtShort } from "@/lib/labels";

export const metadata: Metadata = { title: "Homepage" };
export default async function HomeAdmin() {
  const v = await requireStaff("editor"), d = await withActor(v, async (tx) => ({
    banners: await tx.many<{ id: number; title: string; kicker: string; tagline: string; position: number; is_active: boolean; ends_at: Date | null }>("select b.id,a.title,b.kicker,b.tagline,b.position,b.is_active,b.ends_at from banners b join anime a on a.id=b.anime_id order by b.position,b.id"),
    sections: await tx.many<{ key: string; title: string; position: number; is_enabled: boolean }>("select * from home_sections order by position"),
  }));
  return <><AHead title="Homepage" /><Box title="Hero"><p className="mb-4 text-mist">Senza banner attivi l&apos;hero mostra da solo i titoli guardabili e i più popolari.</p>{d.banners.map((b) => <div key={b.id} className="flex flex-wrap items-center gap-3 border-b border-line/60 py-3"><Pill tone={b.is_active ? "mint" : "mist"}>{b.is_active ? "Attivo" : "Spento"}</Pill><span className="min-w-0 flex-1"><span className="font-semibold">{b.title}</span><span className="block text-sm text-mist">{[b.kicker, b.tagline, b.ends_at && `fino al ${fmtShort(b.ends_at)}`].filter(Boolean).join(". ")}</span></span><CallButton action={setBanner} input={{ id: b.id, op: b.is_active ? ("off" as const) : ("on" as const) }}>{b.is_active ? "Spegni" : "Accendi"}</CallButton><CallButton action={setBanner} input={{ id: b.id, op: "delete" as const }} confirm="Eliminare il banner?">Elimina</CallButton></div>)}
      <ActionForm action={saveBanner} resetOnOk className="mt-5 grid gap-4 sm:grid-cols-2"><Field label="Titolo (indirizzo della scheda)" name="slug" required placeholder="one-piece" /><Field label="Occhiello" name="kicker" maxLength={60} /><div className="sm:col-span-2"><Field label="Frase" name="tagline" maxLength={240} /></div><Field label="Dal" name="starts" type="date" /><Field label="Fino al (escluso)" name="ends" type="date" /><Field label="Ordine" name="position" type="number" min={0} defaultValue={0} /><div className="self-end"><Submit>Aggiungi banner</Submit></div></ActionForm></Box>
    <Box title="Sezioni">{d.sections.map((s) => <ActionForm key={s.key} action={saveSection} className="mb-3 grid items-center gap-x-3 gap-y-1 border-b border-line/60 pb-3 sm:grid-cols-[4.5rem_1fr_auto_auto]"><input type="hidden" name="key" value={s.key} /><input name="position" type="number" min={0} defaultValue={s.position} aria-label={`Ordine di ${s.title}`} className="field" /><input name="title" defaultValue={s.title} aria-label="Titolo della sezione" required maxLength={80} className="field" /><Check name="enabled" label="Visibile" defaultChecked={s.is_enabled} /><Submit className="btn btn-line btn-sm">Salva</Submit></ActionForm>)}</Box></>;
}
