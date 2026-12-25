import { z } from "zod";
import { getViewer } from "@/server/auth";
import { ask } from "@/server/ai/assistant";
import { aiEnabled, aiSettings } from "@/server/ai/client";
import { AppError } from "@/server/errors";
import { withSystem } from "@/server/db";
import { env } from "@/server/env";
import { assertSameOrigin, clientIp, handle, json, limitByIp, rateLimit, track } from "@/server/request";

export const maxDuration = 60;
const body = z.object({ message: z.string().trim().min(2, "Scrivi cosa cerchi.").max(500, "Massimo 500 caratteri."), history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(1200) })).max(12).default([]) });
/** Oltre la quota giornaliera la ricerca continua a funzionare con le sole regole, senza modello. */
export const POST = (req: Request) => handle(async () => {
  assertSameOrigin(req);
  const v = await getViewer(), who = v?.id ?? `ip:${await clientIp()}`;
  await (v ? rateLimit(`ai:${who}`, 12, 60) : limitByIp("ai", 12, 60));
  const d = body.safeParse(await req.json().catch(() => null));
  if (!d.success) throw new AppError(d.error.issues[0]!.message);
  let useAi = await aiEnabled(), overQuota = false;
  if (useAi) {
    const s = await aiSettings(), max = v?.isPremium ? s.dailyPremium : s.dailyFree * (v || env().TRUST_PROXY ? 1 : 20); // visitatori indistinguibili senza proxy: tetto comune
    const ok = await withSystem((tx) => tx.one<{ ok: boolean }>("select app.hit($1,$2,86400) ok", [`aiday:${who}`, max]));
    if (!ok?.ok) { useAi = false; overQuota = true; }
  }
  const a = await ask(v, d.data.message, d.data.history, useAi);
  void track("ai_ask", a.ai ? "modello" : "regole");
  return json({ ...a, overQuota });
});
