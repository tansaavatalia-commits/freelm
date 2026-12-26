import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import { requireViewer } from "@/server/auth";
import { withActor } from "@/server/db";
import { changePassword } from "@/actions/auth";
import { deleteAccount, savePreferences, saveProfile } from "@/actions/account";
import { ActionForm, Submit } from "@/components/form";
import { Area, Avatar, Check, Field, PageHead, Select } from "@/components/ui";
import { LANG, langName } from "@/lib/labels";

export async function generateMetadata(): Promise<Metadata> { const tr = await getTr(); return { title: tr("Impostazioni"), robots: { index: false } }; }
export default async function Settings() { const tr = await getTr();
  const v = await requireViewer("/impostazioni"), p = (await withActor(v, (tx) => tx.one<{ bio: string; is_public: boolean }>("select bio,is_public from profiles where user_id=app.uid()")))!;
  const box = "panel grid content-start gap-4 p-5 sm:p-6", langs = Object.keys(LANG).filter((k) => k !== "und").map((k) => [k, langName(k, tr.lang)]);
  return <><PageHead title={tr("Impostazioni")} /><div className="wrap grid items-start gap-6 lg:grid-cols-2">
    <ActionForm action={saveProfile} className={box}><h2 className="text-lg font-semibold">{tr("Profilo")}</h2><div className="flex items-center gap-4"><Avatar name={v.displayName} hue={v.avatarHue} url={v.avatarUrl} size={64} /><div className="min-w-0"><label className="label" htmlFor="avatar">{tr("Immagine del profilo")}</label><input id="avatar" name="avatar" type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="w-full text-sm file:btn file:btn-line file:btn-sm file:mr-3" /><p className="mt-1 text-sm text-mist">{tr("Fino a 5 MB.")}</p></div></div>{v.avatarUrl && <Check name="removeAvatar" label={tr("Togli l'immagine attuale")} />}
      <Field label={tr("Nome mostrato")} name="displayName" required maxLength={40} defaultValue={v.displayName} /><Area label={tr("Bio")} name="bio" rows={3} maxLength={300} defaultValue={p.bio} /><Check name="isPublic" label={tr("Profilo pubblico. Se lo spegni, recensioni e commenti restano ma senza il tuo nome.")} defaultChecked={p.is_public} /><Submit>{tr("Salva profilo")}</Submit></ActionForm>
    <ActionForm action={savePreferences} className={box}><h2 className="text-lg font-semibold">{tr("Visione")}</h2><Select label={tr("Audio preferito")} name="audio" options={langs} defaultValue={v.prefs.audio} /><Select label={tr("Sottotitoli")} name="subtitles" options={[["off", tr("Disattivati")], ...langs]} defaultValue={v.prefs.subtitles} /><Check name="autoplay" label={tr("Avvia da solo l'episodio successivo")} defaultChecked={v.prefs.autoplay} /><Check name="autoSkip" label={tr("Salta la sigla in automatico")} defaultChecked={v.prefs.autoSkip} /><Check name="history" label={tr("Registra la cronologia di visione")} defaultChecked={v.prefs.history} /><Submit>{tr("Salva preferenze")}</Submit></ActionForm>
    <ActionForm action={changePassword} resetOnOk className={box}><h2 className="text-lg font-semibold">{tr("Password")}</h2><Field label={tr("Password attuale")} name="current" type="password" autoComplete="current-password" required /><Field label={tr("Nuova password")} name="password" type="password" autoComplete="new-password" required minLength={10} hint={tr("Almeno 10 caratteri.")} /><Submit>{tr("Cambia password")}</Submit></ActionForm>
    <div className={box}><h2 className="text-lg font-semibold">{tr("I tuoi dati")}</h2><p className="text-mist">{tr("Account collegato a")} {v.email}.</p><p><a className="btn btn-line" href="/api/esporta" download>{tr("Scarica tutti i miei dati")}</a></p>
      <details className="border-t border-line pt-4"><summary className="font-semibold">{tr("Elimina l'account")}</summary><ActionForm action={deleteAccount} className="mt-4 grid gap-4"><p className="text-mist">{tr("Cancella subito profilo, liste, cronologia, recensioni e commenti. Non si può annullare.")}</p><Field label={tr("Password")} name="password" id="del-pw" aria-label={tr("Password")} type="password" autoComplete="current-password" required /><Field label={tr("Scrivi ELIMINA")} name="confirm" aria-label={tr("Scrivi ELIMINA")} required autoComplete="off" /><Submit className="btn btn-line">{tr("Elimina definitivamente")}</Submit></ActionForm></details></div>
  </div></>;
}
