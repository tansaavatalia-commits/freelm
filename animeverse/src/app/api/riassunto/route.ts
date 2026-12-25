import { z } from "zod";
import { getViewer } from "@/server/auth";
import { summarize } from "@/server/ai/assistant";
import { AppError } from "@/server/errors";
import { assertSameOrigin, handle, json, limitByIp, rateLimit } from "@/server/request";

export const maxDuration = 60;
export const POST = (req: Request) => handle(async () => {
  assertSameOrigin(req);
  const v = await getViewer();
  await (v ? rateLimit(`sum:${v.id}`, 10, 600) : limitByIp("sum", 10, 600));
  const d = z.object({ slug: z.string().max(200) }).safeParse(await req.json().catch(() => null));
  if (!d.success) throw new AppError("Dati non validi.");
  return json({ text: await summarize(d.data.slug) });
});
