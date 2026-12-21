import { createMiddleware } from "hono/factory";
import { HttpError, type Env } from "./http";

const encoder = new TextEncoder();
const PHOTO_URL_TTL = 15 * 60;

/** Un secret mancante o debole blocca tutto, invece di lasciare l'API aperta. */
function apiToken(env: Env): string {
  if (!env.API_TOKEN || env.API_TOKEN.length < 32) {
    throw new HttpError(500, "misconfigured", "Secret API_TOKEN mancante o più corto di 32 caratteri");
  }
  return env.API_TOKEN;
}

export const requireToken = createMiddleware<{ Bindings: Env }>(async (c, next) => {
  const expected = apiToken(c.env);
  const given = c.req.header("Authorization")?.match(/^Bearer (.+)$/i)?.[1] ?? "";
  // Si confrontano gli hash: stessa lunghezza, tempo costante.
  const [a, b] = await Promise.all(
    [expected, given].map((s) => crypto.subtle.digest("SHA-256", encoder.encode(s))),
  );
  if (!crypto.subtle.timingSafeEqual(a!, b!)) {
    throw new HttpError(401, "unauthorized", "Token mancante o non valido");
  }
  await next();
});

const hmacKey = (env: Env) =>
  crypto.subtle.importKey(
    "raw",
    encoder.encode(`photo-url:${apiToken(env)}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
const payload = (photoId: string, exp: number) => encoder.encode(`${photoId}:${exp}`);

export type PhotoUrl = (photoId: string) => Promise<string>;

/**
 * Crea URL firmati per vedere le foto senza header Authorization (il bucket resta privato).
 * La scadenza è arrotondata: per 15 minuti l'URL non cambia e l'iPhone può usare la sua cache.
 * Ogni URL vale quindi tra 15 e 30 minuti.
 */
export async function photoUrlSigner(env: Env, requestUrl: string): Promise<PhotoUrl> {
  const key = await hmacKey(env);
  const exp = (Math.floor(Date.now() / 1000 / PHOTO_URL_TTL) + 2) * PHOTO_URL_TTL;
  return async (photoId) => {
    const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, payload(photoId, exp)));
    const sig = Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
    return new URL(`/photos/${photoId}/file?exp=${exp}&sig=${sig}`, requestUrl).href;
  };
}

/** Restituisce i secondi di validità rimasti, o rifiuta. */
export async function verifyPhotoUrl(env: Env, photoId: string, exp = "", sig = "") {
  const invalid = new HttpError(403, "invalid_signature", "Link della foto scaduto o non valido");
  if (!/^\d{1,12}$/.test(exp) || !/^[0-9a-f]{64}$/.test(sig)) throw invalid;
  const mac = Uint8Array.from(sig.match(/../g)!, (h) => parseInt(h, 16));
  const valid = await crypto.subtle.verify("HMAC", await hmacKey(env), mac, payload(photoId, Number(exp)));
  const secondsLeft = Number(exp) - Math.floor(Date.now() / 1000);
  if (!valid || secondsLeft <= 0) throw invalid;
  return secondsLeft;
}
