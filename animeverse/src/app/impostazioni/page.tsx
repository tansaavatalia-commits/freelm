import type { Metadata } from "next";
import { requireViewer } from "@/server/auth";
import { withActor } from "@/server/db";
import { changePassword } from "@/actions/auth";
import { deleteAccount, savePreferences, saveProfile } from "@/actions/account";
import { ActionForm, Submit } from "@/components/form";
import { Area, Avatar, Check, Field, PageHead, Select } from "@/components/ui";
import { LANG } from "@/lib/labels";

export const metadata: Metadata = { title: "Impostazioni", robots: { index: false } };
export default async function Settings() {
  const v = await requireViewer("/impostazioni"), p = (await withActor(v, (tx) => tx.one<{ bio: string; is_public: boolean }>("select bio,is_public from profiles where user_id=app.uid()")))!;
  const box = "panel grid content-start gap-4 p-5 sm:p-6", langs = Object.entries(LANG).filter(([k]) => k !== "und");
  return <><PageHead title="Impostazioni" /><div className="wrap grid items-start gap-6 lg:grid-cols-2">
    <ActionForm action={saveProfile} className={box}><h2 className="text-lg font-semibold">Profilo</h2><div className="flex items-center gap-4"><Avatar name={v.displayName} hue={v.avatarHue} url={v.avatarUrl} size={64} /><div className="min-w-0"><label className="label" htmlFor="avatar">Immagine del profilo</label><input id="avatar" name="avatar" type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="w-full text-sm file:btn file:btn-line file:btn-sm file:mr-3" /><p className="mt-1 text-sm text-mist">Fino a 5 MB.</p></div></div>{v.avatarUrl && <Check name="removeAvatar" label="Togli l'immagine attuale" />}
      <Field label="Nome mostrato" name="displayName" required maxLength={40} defaultValue={v.displayName} /><Area label="Bio" name="bio" rows={3} maxLength={300} defaultValue={p.bio} /><Check name="isPublic" label="Profilo pubblico. Se lo spegni, recensioni e commenti restano ma senza il tuo nome." defaultChecked={p.is_public} /><Submit>Salva profilo</Submit></ActionForm>
    <ActionForm action={savePreferences} className={box}><h2 className="text-lg font-semibold">Visione</h2><Select label="Audio preferito" name="audio" options={langs} defaultValue={v.prefs.audio} /><Select label="Sottotitoli" name="subtitles" options={[["off", "Disattivati"], ...langs]} defaultValue={v.prefs.subtitles} /><Check name="autoplay" label="Avvia da solo l'episodio successivo" defaultChecked={v.prefs.autoplay} /><Check name="autoSkip" label="Salta la sigla in automatico" defaultChecked={v.prefs.autoSkip} /><Check name="history" label="Registra la cronologia di visione" defaultChecked={v.prefs.history} /><Submit>Salva preferenze</Submit></ActionForm>
    <ActionForm action={changePassword} resetOnOk className={box}><h2 className="text-lg font-semibold">Password</h2><Field label="Password attuale" name="current" type="password" autoComplete="current-password" required /><Field label="Nuova password" name="password" type="password" autoComplete="new-password" required minLength={10} hint="Almeno 10 caratteri." /><Submit>Cambia password</Submit></ActionForm>
    <div className={box}><h2 className="text-lg font-semibold">I tuoi dati</h2><p className="text-mist">Account collegato a {v.email}.</p><p><a className="btn btn-line" href="/api/esporta" download>Scarica tutti i miei dati</a></p>
      <details className="border-t border-line pt-4"><summary className="font-semibold">Elimina l&apos;account</summary><ActionForm action={deleteAccount} className="mt-4 grid gap-4"><p className="text-mist">Cancella subito profilo, liste, cronologia, recensioni e commenti. Non si può annullare.</p><Field label="Password" name="password" id="del-pw" aria-label="Password" type="password" autoComplete="current-password" required /><Field label="Scrivi ELIMINA" name="confirm" aria-label="Scrivi ELIMINA" required autoComplete="off" /><Submit className="btn btn-line">Elimina definitivamente</Submit></ActionForm></details></div>
  </div></>;
}
