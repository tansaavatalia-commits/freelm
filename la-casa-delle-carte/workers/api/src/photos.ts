import { PhotoList } from "@lcdc/shared";
import { Hono } from "hono";
import { photoUrlSigner, requireToken, verifyPhotoUrl } from "./auth";
import type { PhotoRow } from "./cards";
import { cardNotFound, HttpError, photoNotFound, type Env } from "./http";

const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const MAX_PHOTOS_PER_REQUEST = 10;

async function readJpeg(file: File): Promise<ArrayBuffer> {
  if (file.size > MAX_PHOTO_BYTES) {
    throw new HttpError(413, "photo_too_large", `${file.name}: massimo 10 MB per foto`);
  }
  const bytes = await file.arrayBuffer();
  const [a, b, c] = new Uint8Array(bytes, 0, Math.min(3, bytes.byteLength));
  if (a !== 0xff || b !== 0xd8 || c !== 0xff) {
    throw new HttpError(415, "not_jpeg", `${file.name}: la foto deve essere in formato JPEG`);
  }
  return bytes;
}

/** Montato su /cards. */
export const cardPhotos = new Hono<{ Bindings: Env }>();

cardPhotos.post("/:id/photos", async (c) => {
  const { DB, PHOTOS } = c.env;
  const cardId = c.req.param("id");
  if (!(await DB.prepare("SELECT 1 FROM cards WHERE id = ?").bind(cardId).first())) {
    throw cardNotFound();
  }

  let form: FormData;
  try {
    form = await c.req.formData();
  } catch {
    throw new HttpError(400, "invalid_form", "Serve un corpo multipart/form-data");
  }
  const files = (form.getAll("photo") as unknown[]).filter((f): f is File => f instanceof File);
  if (files.length === 0) {
    throw new HttpError(400, "invalid_form", 'Manca la foto: usa uno o più campi file "photo"');
  }
  if (files.length > MAX_PHOTOS_PER_REQUEST) {
    throw new HttpError(400, "too_many_photos", `Massimo ${MAX_PHOTOS_PER_REQUEST} foto per richiesta`);
  }
  // Si controllano tutte prima di salvarne una: o entrano tutte o nessuna.
  const uploads = [];
  for (const file of files) {
    const id = crypto.randomUUID();
    uploads.push({ id, key: `cards/${cardId}/${id}.jpg`, bytes: await readJpeg(file) });
  }

  const now = new Date().toISOString();
  let rows: PhotoRow[];
  try {
    for (const u of uploads) {
      await PHOTOS.put(u.key, u.bytes, { httpMetadata: { contentType: "image/jpeg" } });
    }
    const results = await DB.batch<PhotoRow>(
      uploads.map((u) =>
        DB.prepare(
          `INSERT INTO photos (id, card_id, r2_key, position, created_at)
           SELECT ?1, ?2, ?3, coalesce(max(position) + 1, 0), ?4 FROM photos WHERE card_id = ?2
           RETURNING *`,
        ).bind(u.id, cardId, u.key, now),
      ),
    );
    rows = results.flatMap((r) => r.results);
  } catch (error) {
    // Non lasciare in R2 file che nessuna riga del database conosce.
    await PHOTOS.delete(uploads.map((u) => u.key)).catch(() => {});
    throw error;
  }

  const photoUrl = await photoUrlSigner(c.env, c.req.url);
  return c.json(
    PhotoList.parse({
      photos: await Promise.all(rows.map(async (p) => ({ ...p, url: await photoUrl(p.id) }))),
    }),
    201,
  );
});

/** Montato su /photos. */
export const photos = new Hono<{ Bindings: Env }>();

// Unica rotta senza token: la protegge la firma nell'URL.
photos.get("/:id/file", async (c) => {
  const id = c.req.param("id");
  const secondsLeft = await verifyPhotoUrl(c.env, id, c.req.query("exp"), c.req.query("sig"));
  const row = await c.env.DB.prepare("SELECT r2_key FROM photos WHERE id = ?")
    .bind(id)
    .first<{ r2_key: string }>();
  const object = row && (await c.env.PHOTOS.get(row.r2_key));
  if (!object) throw photoNotFound();
  return new Response(object.body, {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(object.size),
      "Cache-Control": `private, max-age=${secondsLeft}`,
      "X-Content-Type-Options": "nosniff",
    },
  });
});

photos.delete("/:id", requireToken, async (c) => {
  // Prima la riga, poi il file: se il secondo passo fallisce resta un file orfano,
  // mai una foto rotta nella scheda della carta.
  const row = await c.env.DB.prepare("DELETE FROM photos WHERE id = ? RETURNING r2_key")
    .bind(c.req.param("id"))
    .first<{ r2_key: string }>();
  if (!row) throw photoNotFound();
  await c.env.PHOTOS.delete(row.r2_key);
  return c.body(null, 204);
});
