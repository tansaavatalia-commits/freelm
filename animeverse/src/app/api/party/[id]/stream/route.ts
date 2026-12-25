import { z } from "zod";
import { mustViewer } from "@/server/auth";
import { AppError } from "@/server/errors";
import { partyState, subscribe } from "@/server/party";
import { handle } from "@/server/request";

/** Server-Sent Events: avvisa solo che qualcosa è cambiato; lo stato si legge con la GET, con i permessi di chi chiede. */
export const GET = (req: Request, ctx: RouteContext<"/api/party/[id]/stream">) => handle(async () => {
  const v = await mustViewer(), id = z.uuid().safeParse((await ctx.params).id);
  if (!id.success) throw new AppError("Stanza non trovata.", 404);
  await partyState(v, id.data); // 404 se non è membro
  const enc = new TextEncoder();
  let stop = () => {};
  return new Response(new ReadableStream({
    async start(c) {
      const send = (s: string) => { try { c.enqueue(enc.encode(s)); } catch { stop(); } };
      const off = await subscribe(id.data, () => send("data: update\n\n")), beat = setInterval(() => send(": ok\n\n"), 25_000);
      stop = () => { clearInterval(beat); off(); };
      req.signal.addEventListener("abort", () => { stop(); try { c.close(); } catch { /* già chiuso */ } });
      send("retry: 3000\ndata: update\n\n");
    }, cancel: () => stop(),
  }), { headers: { "content-type": "text/event-stream", "cache-control": "no-store", "x-accel-buffering": "no" } });
});
