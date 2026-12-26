import { destination } from "@/server/revenue";
import { getTr } from "@/i18n/server";
import { track } from "@/server/request";

/** Clic in uscita: conta e reindirizza. Nel conteggio non entra nulla che identifichi la persona. */
export async function GET(req: Request, ctx: RouteContext<"/vai/[kind]/[id]">) {
  const { kind, id } = await ctx.params, to = /^\d{1,9}$/.test(id) ? await destination(kind, Number(id)) : null;
  if (!to) return new Response((await getTr())("Collegamento non più disponibile."), { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  if (!/bot|crawl|spider|preview/i.test(req.headers.get("user-agent") ?? "")) await track(to.metric, to.key);
  return new Response(null, { status: 302, headers: { location: to.url, "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "strict-origin-when-cross-origin" } });
}
