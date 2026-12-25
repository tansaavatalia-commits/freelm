import { z } from "zod";
import { mustViewer } from "@/server/auth";
import { AppError } from "@/server/errors";
import { controlParty, partyState, sendPartyMessage } from "@/server/party";
import { spamReason } from "@/server/community";
import { assertSameOrigin, handle, json, rateLimit } from "@/server/request";

type C = RouteContext<"/api/party/[id]">;
const pid = async (ctx: C) => { const r = z.uuid().safeParse((await ctx.params).id); if (!r.success) throw new AppError("Stanza non trovata.", 404); return r.data; };
const body = z.discriminatedUnion("type", [z.object({ type: z.literal("control"), isPlaying: z.boolean(), position: z.number().min(0).max(86400) }), z.object({ type: z.literal("message"), body: z.string().trim().min(1).max(500) })]);

export const GET = (req: Request, ctx: C) => handle(async () => { const v = await mustViewer(); return json(await partyState(v, await pid(ctx), Number(new URL(req.url).searchParams.get("after")) || 0)); });
export const POST = (req: Request, ctx: C) => handle(async () => {
  assertSameOrigin(req);
  const v = await mustViewer(), id = await pid(ctx), d = body.safeParse(await req.json().catch(() => null));
  if (!d.success) throw new AppError("Dati non validi.");
  if (d.data.type === "control") { await rateLimit(`pctl:${v.id}`, 120, 60); await controlParty(v, id, d.data); }
  else { await rateLimit(`pmsg:${v.id}`, 20, 30); const bad = spamReason(d.data.body); if (bad) throw new AppError(bad); await sendPartyMessage(v, id, d.data.body); }
  return json({ ok: true });
});
