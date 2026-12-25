import { suggest } from "@/server/catalog";
import { clientIp, handle, rateLimit } from "@/server/request";

export const GET = (req: Request) => handle(async () => {
  await rateLimit(`sug:${await clientIp()}`, 300, 60);
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 80);
  return Response.json({ items: q.length < 2 ? [] : await suggest(null, q) }, { headers: { "cache-control": "public, max-age=60" } });
});
