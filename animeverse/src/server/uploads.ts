import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { env } from "./env";
import { createHash } from "node:crypto";
import { AppError } from "./errors";

export const uploadDir = () => path.join(path.resolve(/* turbopackIgnore: true */ env().DATA_DIR), "uploads");
/** Decodifica e ricodifica in WebP: elimina EXIF (posizione compresa) e qualsiasi contenuto che non sia un'immagine. */
export async function saveImage(file: File, box: { width: number; height: number }): Promise<string> {
  if (file.size > 5 * 1024 * 1024) throw new AppError("L'immagine supera i 5 MB.");
  let out: Buffer;
  try {
    const img = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 40_000_000 });
    if (!["jpeg", "png", "webp", "avif", "heif"].includes((await img.metadata()).format ?? "")) throw new Error("formato");
    out = await img.rotate().resize({ ...box, fit: "cover" }).webp({ quality: 84 }).toBuffer();
  } catch { throw new AppError("Immagine non leggibile. Usa JPG, PNG, WebP o AVIF."); }
  const name = `${createHash("sha256").update(out).digest("hex").slice(0, 32)}.webp`;
  await mkdir(uploadDir(), { recursive: true });
  await writeFile(path.join(uploadDir(), name), out);
  return `/uploads/${name}`;
}
