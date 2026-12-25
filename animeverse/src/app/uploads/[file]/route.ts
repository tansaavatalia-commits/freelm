import { readFile } from "node:fs/promises";
import path from "node:path";
import { uploadDir } from "@/server/uploads";

export async function GET(_req: Request, ctx: RouteContext<"/uploads/[file]">) {
  const { file } = await ctx.params;
  if (!/^[a-f0-9]{32}\.webp$/.test(file)) return new Response(null, { status: 404 });
  const data = await readFile(/* turbopackIgnore: true */ path.join(uploadDir(), file)).catch(() => null);
  if (!data) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(data), { headers: { "content-type": "image/webp", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" } });
}
