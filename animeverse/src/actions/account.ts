"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { formAction, callAction } from "@/server/action";
import { checkCredentials, endSession, mustViewer } from "@/server/auth";
import { withActor } from "@/server/db";
import { saveImage } from "@/server/uploads";
import { rateLimit } from "@/server/request";
import { checkoutUrl, portalUrl } from "@/server/billing";
import { AppError } from "@/server/errors";
import { LANG } from "@/lib/labels";

const lang = z.string().refine((l) => l === "off" || l in LANG, "Lingua non valida.");
const on = z.string().optional().transform((v) => v === "on");

export const saveProfile = formAction(z.object({
  displayName: z.string().trim().min(1, "Scrivi un nome da mostrare.").max(40), bio: z.string().trim().max(300, "La bio può avere al massimo 300 caratteri."), isPublic: on, removeAvatar: on,
  avatar: z.instanceof(File).optional(),
}), async (d) => {
  const v = await mustViewer();
  let url: string | null = d.removeAvatar ? null : v.avatarUrl;
  if (d.avatar?.size) { await rateLimit(`upload:${v.id}`, 10, 3600); url = await saveImage(d.avatar, { width: 320, height: 320 }); }
  await withActor(v, (tx) => tx.run("update profiles set display_name=$1,bio=$2,is_public=$3,avatar_url=$4 where user_id=$5", [d.displayName, d.bio, d.isPublic, url, v.id]));
  return "Profilo aggiornato.";
});
export const savePreferences = formAction(z.object({ audio: lang, subtitles: lang, autoplay: on, autoSkip: on, history: on }), async (d) => {
  const v = await mustViewer();
  await withActor(v, (tx) => tx.run("update user_preferences set audio_lang=$1,subtitle_lang=$2,autoplay_next=$3,auto_skip_intro=$4,record_history=$5,updated_at=now() where user_id=$6", [d.audio, d.subtitles, d.autoplay, d.autoSkip, d.history, v.id]));
  return "Preferenze salvate.";
});
export const deleteAccount = formAction(z.object({ password: z.string().min(1, "Inserisci la password."), confirm: z.enum(["ELIMINA", "DELETE"], "Scrivi ELIMINA per confermare.") }), async (d) => {
  const v = await mustViewer();
  await rateLimit(`pwd:${v.id}`, 6, 900);
  await checkCredentials(v.email, d.password);
  if (v.role === "admin") throw new AppError("Un amministratore non può eliminare il proprio account da qui: togli prima il ruolo.", 409);
  const sub = await withActor(v, (tx) => tx.one("select 1 from subscriptions where user_id=$1 and origin='STRIPE' and status in ('ACTIVE','TRIALING','PAST_DUE')", [v.id]));
  if (sub) throw new AppError("Disdici prima l'abbonamento, così non ricevi altri addebiti.", 409);
  await withActor(v, (tx) => tx.run("delete from users where id=$1", [v.id]));
  await endSession();
  redirect("/?account=eliminato");
});
export const startCheckout = callAction(z.enum(["month", "year"]), async (plan) => { const v = await mustViewer(); await rateLimit(`checkout:${v.id}`, 10, 3600); return checkoutUrl(v, plan); });
export const openPortal = callAction(z.null(), async () => portalUrl(await mustViewer()));
