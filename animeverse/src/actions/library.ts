"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { callAction, formAction } from "@/server/action";
import { mustViewer } from "@/server/auth";
import * as lib from "@/server/library";
import { rateLimit } from "@/server/request";
import { LIST, type ListStatus } from "@/lib/labels";

const animeId = z.number().int().positive();
const me = async () => { const v = await mustViewer(); await rateLimit(`lib:${v.id}`, 120, 60); return v; };

export const setStatus = callAction(z.object({ animeId, status: z.enum(Object.keys(LIST) as [ListStatus, ...ListStatus[]]).nullable() }), async (d) => { await lib.setStatus(await me(), d.animeId, d.status); });
export const setFavorite = callAction(z.object({ animeId, on: z.boolean() }), async (d) => { await lib.setFavorite(await me(), d.animeId, d.on); });
export const setScore = callAction(z.object({ animeId, score: z.number().int().min(1).max(10).nullable() }), async (d) => { await lib.setScore(await me(), d.animeId, d.score); });
export const clearHistory = callAction(z.object({ id: z.number().int().optional() }), async (d) => { await lib.clearHistory(await me(), d.id); });
export const toggleListItem = callAction(z.object({ listId: z.uuid(), animeId, on: z.boolean() }), async (d) => { await lib.toggleListItem(await me(), d.listId, d.animeId, d.on); });
export const saveList = formAction(z.object({
  id: z.uuid().optional(), title: z.string().trim().min(1, "Dai un nome alla lista.").max(80), description: z.string().trim().max(500).default(""), isPublic: z.string().optional().transform((v) => v === "on"), animeId: z.coerce.number().int().positive().optional(),
}), async (d) => {
  const v = await me(), id = await lib.saveList(v, d);
  if (d.animeId) { await lib.toggleListItem(v, id, d.animeId, true); return "Lista creata."; }
  if (!d.id) redirect(`/liste/${id}`);
});
export const deleteList = callAction(z.object({ id: z.uuid() }), async (d) => { await lib.deleteList(await me(), d.id); redirect("/libreria?vista=liste"); });
