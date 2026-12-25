import { z } from "zod";
import { mustViewer } from "@/server/auth";
import { saveProgress } from "@/server/library";
import { AppError } from "@/server/errors";
import { assertSameOrigin, handle, json, rateLimit } from "@/server/request";

const body = z.object({ episodeId: z.number().int().positive(), position: z.number().min(0).max(86400), duration: z.number().positive().max(86400), watched: z.number().min(0).max(600) });
export const POST = (req: Request) => handle(async () => {
  assertSameOrigin(req);
  const v = await mustViewer();
  await rateLimit(`prog:${v.id}`, 60, 60);
  const d = body.safeParse(await req.json().catch(() => null));
  if (!d.success) throw new AppError("Dati non validi.");
  return json(await saveProgress(v, { ...d.data, position: Math.min(d.data.position, d.data.duration) }));
});
