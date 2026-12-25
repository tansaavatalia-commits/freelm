"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { callAction, formAction } from "@/server/action";
import { mustViewer } from "@/server/auth";
import * as c from "@/server/community";
import { limitByIp, rateLimit } from "@/server/request";
import { requestAd } from "@/server/revenue";
import { REASON } from "@/lib/labels";

const id = z.number().int().positive(), cid = z.coerce.number().int().positive();
const on = z.string().optional().transform((v) => v === "on");
/** Scrittura: pochi messaggi al minuto e un tetto giornaliero. */
const writer = async () => { const v = await mustViewer(); await rateLimit(`post:${v.id}`, 6, 60); await rateLimit(`postday:${v.id}`, 150, 86400); return v; };
const tapper = async () => { const v = await mustViewer(); await rateLimit(`tap:${v.id}`, 90, 60); return v; };

export const saveReview = formAction(z.object({
  animeId: cid, score: z.coerce.number("Scegli un voto.").int().min(1, "Scegli un voto.").max(10), title: z.string().trim().min(3, "Dai un titolo alla recensione.").max(120),
  body: z.string().trim().min(40, "Una recensione ha almeno 40 caratteri. Per un pensiero veloce usa i commenti.").max(8000), spoiler: on,
}), async (d) => { await c.saveReview(await writer(), d); return "Recensione pubblicata."; });
export const voteReview = callAction(z.object({ id, on: z.boolean() }), async (d) => { await c.voteReview(await tapper(), d.id, d.on); });
export const addComment = formAction(z.object({ target: z.enum(["animeId", "episodeId", "discussionId"]), targetId: cid, parentId: cid.optional(), body: z.string().trim().min(1, "Scrivi qualcosa.").max(2000, "Il commento supera i 2000 caratteri."), spoiler: on }), async (d) => {
  await c.addComment(await writer(), { [d.target]: d.targetId } as c.Target, d);
  return "Pubblicato.";
});
export const deleteOwn = callAction(z.object({ kind: z.enum(["comments", "reviews", "discussions"]), id }), async (d) => { await c.deleteOwn(await tapper(), d.kind, d.id); if (d.kind === "discussions") redirect("/community"); });
export const createDiscussion = formAction(z.object({
  title: z.string().trim().min(5, "Il titolo deve avere almeno 5 caratteri.").max(140), body: z.string().trim().min(1, "Scrivi il messaggio di apertura.").max(8000), spoiler: on,
  animeSlug: z.string().trim().max(160).optional().transform((v) => v || undefined),
}), async (d) => { redirect(`/community/${await c.createDiscussion(await writer(), d)}`); });
export const setFollow = callAction(z.object({ userId: z.uuid(), on: z.boolean() }), async (d) => { await c.setFollow(await tapper(), d.userId, d.on); });
export const markRead = callAction(z.null(), async () => { await c.markRead(await tapper()); });
export const createRequest = formAction(z.object({ title: z.string().trim().min(2, "Scrivi il titolo.").max(160), note: z.string().trim().max(500).default("") }), async (d) => {
  const v = await writer();
  await rateLimit(`req:${v.id}`, 5, 86400);
  await c.createRequest(v, d.title, d.note);
  return "Richiesta inviata.";
});
export const voteRequest = callAction(z.object({ id, on: z.boolean() }), async (d) => { await c.voteRequest(await tapper(), d.id, d.on); });
export const report = formAction(z.object({ type: z.enum(["REVIEW", "COMMENT", "DISCUSSION", "PROFILE"]), id: z.string().max(60), reason: z.enum(Object.keys(REASON) as [keyof typeof REASON, ...(keyof typeof REASON)[]], "Scegli un motivo."), details: z.string().trim().max(1000).default("") }), async (d) => {
  const v = await tapper();
  await rateLimit(`rep:${v.id}`, 20, 3600);
  await c.report(v, d);
  return "Grazie, la moderazione controllerà.";
});
export const copyrightClaim = formAction(z.object({
  claimant: z.string().trim().min(2, "Indica chi segnala.").max(200), email: z.email("Controlla l'indirizzo email."), work: z.string().trim().min(2, "Indica l'opera.").max(300), url: z.url("Incolla il link completo della pagina.").max(500),
  statement: z.string().trim().min(20, "Descrivi il problema in almeno 20 caratteri.").max(4000), goodFaith: z.literal("on", "Serve la dichiarazione di buona fede."),
}), async (d) => { await limitByIp("dmca", 10, 3600); await c.copyrightClaim(d); return "Segnalazione ricevuta. Ti rispondiamo all'indirizzo indicato."; });
export const adRequest = formAction(z.object({
  business: z.string().trim().min(2, "Scrivi il nome dell'attività.").max(120), email: z.email("Controlla l'indirizzo email.").max(200),
  website: z.union([z.literal("").transform(() => null), z.string().trim().regex(/^https?:\/\/\S+$/, "Incolla il link completo, con https://").max(300)]), placement: z.enum(["HOME", "ANIME", "BOTH"]), message: z.string().trim().max(2000).default(""),
}), async (d) => { await limitByIp("ads", 5, 3600); await requestAd(d); return "Richiesta ricevuta. Ti rispondiamo all'indirizzo indicato."; });
