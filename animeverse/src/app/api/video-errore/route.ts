import { z } from "zod";
import { AppError } from "@/server/errors";
import { withSystem } from "@/server/db";
import { assertSameOrigin, clientCountry, handle, json, limitByIp, track } from "@/server/request";

const body = z.object({ source: z.number().int().positive(), code: z.number().int().min(2).max(999) });
/** Un video ufficiale non è partito: conteggio per video, codice e Paese, senza dati di chi guarda. Serve in redazione. */
export const POST = (req: Request) => handle(async () => {
  assertSameOrigin(req);
  await limitByIp("yt-errore", 30, 600);
  const d = body.safeParse(await req.json().catch(() => null));
  if (!d.success || !(await withSystem((tx) => tx.one("select 1 from video_sources where id=$1 and provider='YOUTUBE'", [d.data.source])))) throw new AppError("Dati non validi.");
  await track("yt_error", `${d.data.source}:${d.data.code}:${await clientCountry()}`);
  return json({ ok: true });
});
