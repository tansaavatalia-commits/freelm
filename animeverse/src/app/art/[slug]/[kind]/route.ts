import { artSvg } from "@/lib/art";

/** I generi arrivano nell'URL (`?g=`): niente database, risposta immutabile e adatta alla CDN. */
export async function GET(req: Request, ctx: RouteContext<"/art/[slug]/[kind]">) {
  const { slug, kind } = await ctx.params;
  if (!/^[a-z0-9-]{1,120}$/.test(slug) || (kind !== "poster.svg" && kind !== "banner.svg")) return new Response(null, { status: 404 });
  const g = (new URL(req.url).searchParams.get("g") ?? "").slice(0, 120).split(",");
  return new Response(artSvg(slug, g, kind === "poster.svg" ? "poster" : "banner"), {
    headers: { "content-type": "image/svg+xml; charset=utf-8", "cache-control": "public, max-age=31536000, immutable", "content-security-policy": "default-src 'none'" },
  });
}
