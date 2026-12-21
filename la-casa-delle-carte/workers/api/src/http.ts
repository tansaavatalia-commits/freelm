import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { z } from "zod";

export type Env = {
  DB: D1Database;
  PHOTOS: R2Bucket;
  API_TOKEN: string;
};
export type AppContext = Context<{ Bindings: Env }>;

/** Errore previsto: diventa {"error":{"code","message"}} con lo stato indicato. */
export class HttpError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const cardNotFound = () => new HttpError(404, "card_not_found", "Carta non trovata");
export const photoNotFound = () => new HttpError(404, "photo_not_found", "Foto non trovata");

export const listingNotFound = () =>
  new HttpError(404, "listing_not_found", "Annuncio non trovato");
export const alreadySold = () => new HttpError(409, "already_sold", "La carta è già venduta");

export function parseInput<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const message = result.error.issues
    .map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message))
    .join("; ");
  throw new HttpError(400, "invalid_input", message);
}

export async function parseBody<T extends z.ZodType>(c: AppContext, schema: T) {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new HttpError(400, "invalid_json", "Il corpo della richiesta non è JSON valido");
  }
  return parseInput(schema, body);
}
