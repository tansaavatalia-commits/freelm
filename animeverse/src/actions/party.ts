"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { callAction } from "@/server/action";
import { mustViewer } from "@/server/auth";
import * as party from "@/server/party";
import { clientCountry, rateLimit } from "@/server/request";

const id = z.uuid();
export const createParty = callAction(z.object({ episodeId: z.number().int().positive() }), async (d) => { const v = await mustViewer(); await rateLimit(`party:${v.id}`, 10, 3600); redirect(`/party/${await party.createParty(v, d.episodeId, await clientCountry())}`); });
export const endParty = callAction(z.object({ id }), async (d) => { await party.endParty(await mustViewer(), d.id); });
export const leaveParty = callAction(z.object({ id }), async (d) => { await party.leaveParty(await mustViewer(), d.id); redirect("/"); });
