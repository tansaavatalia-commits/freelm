import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { checkMediaToken, mediaFile } from "@/server/playback";

/** Serve l'HLS locale solo con un token valido per quell'asset, rilasciato da resolvePlayback dopo i controlli di licenza. */
export async function GET(_req: Request, ctx: RouteContext<"/media/[token]/[asset]/[...path]">) {
  const { token, asset, path } = await ctx.params;
  if (!checkMediaToken(token, asset)) return new Response("Collegamento scaduto", { status: 403 });
  const m = mediaFile(asset, path);
  const s = m && (await stat(/* turbopackIgnore: true */ m.file).catch(() => null));
  if (!m || !s?.isFile()) return new Response(null, { status: 404 });
  return new Response(Readable.toWeb(createReadStream(/* turbopackIgnore: true */ m.file)) as ReadableStream, {
    headers: { "content-type": m.type, "content-length": String(s.size), "cache-control": "private, max-age=3600" },
  });
}
