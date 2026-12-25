"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { formAction } from "@/server/action";
import * as auth from "@/server/auth";
import { mailReady } from "@/server/mail";
import { clientIp, rateLimit, track } from "@/server/request";
import { AppError } from "@/server/errors";

const email = z.string().trim().toLowerCase().pipe(z.email("Controlla l'indirizzo email.").max(254));
const password = z.string().min(10, "La password deve avere almeno 10 caratteri.").max(200);
/** Solo percorsi interni: niente open redirect. */
const next = z.string().optional().transform((v) => (v && /^\/(?![/\\])/.test(v) ? v : "/"));

export const register = formAction(z.object({
  email, password, username: z.string().trim().regex(/^[A-Za-z0-9_]{3,20}$/, "Il nome utente può avere da 3 a 20 lettere, numeri o _."), next,
  terms: z.literal("on", "Per registrarti devi accettare termini e privacy."), age: z.literal("on", "Devi avere almeno 14 anni per registrarti."),
}), async (d) => {
  await rateLimit(`reg:${await clientIp()}`, 8, 3600);
  const id = await auth.createUser(d);
  await auth.startSession(id);
  void track("signup");
  redirect(d.next);
});
export const login = formAction(z.object({ email, password: z.string().min(1, "Inserisci la password.").max(200), next }), async (d) => {
  await rateLimit(`login:${await clientIp()}`, 30, 600);
  await rateLimit(`login:${d.email}`, 8, 600);
  await auth.startSession(await auth.checkCredentials(d.email, d.password));
  redirect(d.next);
});
export async function logout() { await auth.endSession(); redirect("/"); }
export const forgot = formAction(z.object({ email }), async (d) => {
  if (!mailReady()) throw new AppError("L'invio delle email non è ancora configurato su questo sito.", 503);
  await rateLimit(`reset:${await clientIp()}`, 10, 3600);
  await rateLimit(`reset:${d.email}`, 3, 3600);
  await auth.requestReset(d.email);
  return "Se l'indirizzo è registrato, riceverai un link valido per un'ora.";
});
export const reset = formAction(z.object({ token: z.string().min(20).max(200), password }), async (d) => {
  await rateLimit(`reset2:${await clientIp()}`, 10, 3600);
  await auth.resetPassword(d.token, d.password);
  redirect("/accedi?reimpostata=1");
});
export const changePassword = formAction(z.object({ current: z.string().min(1, "Inserisci la password attuale."), password }), async (d) => {
  const v = await auth.mustViewer();
  await rateLimit(`pwd:${v.id}`, 6, 900);
  await auth.changePassword(v, d.current, d.password);
  await auth.startSession(v.id);
  return "Password aggiornata. Gli altri dispositivi sono stati disconnessi.";
});
