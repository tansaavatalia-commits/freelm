import { suggest } from "@/server/catalog";
import { handle, limitByIp } from "@/server/request";

export const GET = (req: Request) => handle(async () => {
  await limitByIp("sug", 300, 60);
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 80);
  return Response.json({ items: q.length < 2 ? [] : await suggest(null, q) }, { headers: { "cache-control": "private, max-age=60" } });
});
