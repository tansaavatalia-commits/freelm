import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/server/admin";
import { withActor } from "@/server/db";
import { env } from "@/server/env";
import { addSource, deleteEpisode, saveEpisode, setSource } from "@/actions/admin";
import { ActionForm, CallButton, Submit } from "@/components/form";
import { AHead, Box, Pill } from "@/components/admin";
import { Area, Check, Field, Select } from "@/components/ui";
import { fmtDate, isoDay, LANG } from "@/lib/labels";

export const metadata: Metadata = { title: "Episodio" };
const PROVIDER = { YOUTUBE: "YouTube, canale ufficiale", LOCAL_HLS: "HLS su questo server", HLS: "HLS esterno", MP4: "MP4 esterno", MUX: "Mux", CLOUDFLARE: "Cloudflare Stream" };
type E = { id: number; anime_id: number; anime: string; season: number; number: number; title: string; synopsis: string; duration_sec: number | null; aired_at: Date | null; intro_start: number | null; intro_end: number | null; outro_start: number | null; outro_end: number | null; is_premium: boolean; is_published: boolean; playable: boolean };
export default async function EditEpisode({ params }: PageProps<"/admin/episodi/[id]">) {
  const v = await requireStaff("editor"), { id } = await params;
  if (!/^\d{1,9}$/.test(id)) notFound();
  const d = await withActor(v, async (tx) => ({
    e: await tx.one<E>("select e.*,a.title anime,s.number season,app.playable(e.id) playable from episodes e join anime a on a.id=e.anime_id join seasons s on s.id=e.season_id where e.id=$1", [id]),
    src: await tx.many<{ id: number; provider: keyof typeof PROVIDER; ref: string; is_active: boolean; license: string; ends_at: Date | null; revoked_at: Date | null }>("select s.id,s.provider,s.ref,s.is_active,l.name license,l.ends_at,l.revoked_at from video_sources s join licenses l on l.id=s.license_id where s.episode_id=$1 order by s.priority,s.id", [id]),
    lic: await tx.many<{ id: number; name: string }>("select id,name from licenses where revoked_at is null and (ends_at is null or ends_at>now()) order by name"),
  }));
  const e = d.e, m = env();
  if (!e) notFound();
  return <><AHead title={`${e.anime}, ${e.season}×${e.number}`}><p><Link className="link" href={`/admin/catalogo/${e.anime_id}`}>Torna alla scheda</Link>{e.playable && <> · <Link className="link" href={`/guarda/${e.id}`}>Guarda</Link></>}</p></AHead>
    <Box title="Video">{d.src.map((s) => <div key={s.id} className="mb-3 flex flex-wrap items-center gap-3 border-b border-line/60 pb-3"><Pill tone={s.revoked_at || (s.ends_at && s.ends_at < new Date()) ? "bad" : s.is_active ? "mint" : "mist"}>{s.revoked_at ? "Licenza revocata" : s.ends_at && s.ends_at < new Date() ? "Licenza scaduta" : s.is_active ? "Attiva" : "Spenta"}</Pill><span className="min-w-0 flex-1 truncate">{PROVIDER[s.provider]}: {s.ref}<br /><span className="text-sm text-mist">{s.license}{s.ends_at && `, fino al ${fmtDate(s.ends_at)}`}</span></span><CallButton action={setSource} input={{ id: s.id, active: !s.is_active }}>{s.is_active ? "Spegni" : "Accendi"}</CallButton></div>)}
      {d.lic.length ? <ActionForm action={addSource} resetOnOk className="grid gap-4 sm:grid-cols-2"><input type="hidden" name="episodeId" value={e.id} /><Select label="Licenza" name="licenseId" options={d.lic.map((l) => [String(l.id), l.name])} empty="Scegli" /><Select label="Dove si trova il video" name="provider" options={PROVIDER} /><Field label="Riferimento" name="ref" required hint={`Link di YouTube, nome della cartella in DATA_DIR/media, ID Mux o Cloudflare, oppure indirizzo https. Host ammessi: ${m.MEDIA_HOSTS.join(", ") || "nessuno"}.`} /><Field label="Priorità (0 = prima scelta)" name="priority" type="number" min={0} defaultValue={0} /><Select label="Lingua dell'audio" name="audio" options={LANG} empty="Non indicata" /><Field label="Sottotitoli" name="subs" placeholder="it, en" /><div><Submit>Aggiungi sorgente</Submit></div></ActionForm> : <p className="text-mist">Prima di caricare un video serve una licenza valida. <Link className="link" href="/admin/licenze">Vai alle licenze</Link></p>}</Box>
    <Box title="Dati"><ActionForm action={saveEpisode} className="grid gap-4 sm:grid-cols-2"><input type="hidden" name="id" value={e.id} /><Field label="Titolo" name="title" defaultValue={e.title} /><Field label="Numero" name="number" type="number" min={0} required defaultValue={e.number} /><div className="sm:col-span-2"><Area label="Sinossi" name="synopsis" rows={4} defaultValue={e.synopsis} /></div><Field label="Data di uscita" name="airedAt" type="date" defaultValue={e.aired_at ? isoDay(e.aired_at) : ""} /><Field label="Durata (minuti)" name="minutes" type="number" min={1} defaultValue={e.duration_sec ? Math.max(1, Math.round(e.duration_sec / 60)) : ""} />
      <Field label="Sigla iniziale: da (secondi)" name="introStart" type="number" min={0} defaultValue={e.intro_start ?? ""} /><Field label="Sigla iniziale: a (secondi)" name="introEnd" type="number" min={0} defaultValue={e.intro_end ?? ""} /><Field label="Sigla finale: da (secondi)" name="outroStart" type="number" min={0} defaultValue={e.outro_start ?? ""} /><Field label="Sigla finale: a (secondi)" name="outroEnd" type="number" min={0} defaultValue={e.outro_end ?? ""} />
      <div className="flex flex-wrap items-center gap-5 sm:col-span-2"><Check name="published" label="Pubblicato" defaultChecked={e.is_published} /><Check name="premium" label="Riservato a Premium" defaultChecked={e.is_premium} /><Submit>Salva</Submit></div></ActionForm></Box>
    <CallButton action={deleteEpisode} input={{ id: e.id, animeId: e.anime_id }} confirm="Eliminare l'episodio e i progressi degli utenti?">Elimina episodio</CallButton></>;
}
