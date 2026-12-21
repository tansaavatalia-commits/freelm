import { Listing, ListingCreate, ListingPatch, type Card } from "@lcdc/shared";
import { Hono } from "hono";
import {
  alreadySold,
  cardNotFound,
  HttpError,
  listingNotFound,
  parseBody,
  type Env,
} from "./http";

const isSold = (status: Card["status"]) => status === "sold" || status === "shipped";

function checkMinPrice(price: number | undefined, min: number | null) {
  if (price !== undefined && min !== null && price < min) {
    throw new HttpError(409, "below_min_price", "Il prezzo è sotto il prezzo minimo della carta");
  }
}

/** Montato su /cards. */
export const cardListings = new Hono<{ Bindings: Env }>();

cardListings.post("/:id/listings", async (c) => {
  const cardId = c.req.param("id");
  const input = await parseBody(c, ListingCreate);
  const card = await c.env.DB.prepare("SELECT status, min_price_cents FROM cards WHERE id = ?")
    .bind(cardId)
    .first<Pick<Card, "status" | "min_price_cents">>();
  if (!card) throw cardNotFound();
  if (isSold(card.status)) throw alreadySold();
  checkMinPrice(input.price_cents, card.min_price_cents);

  const now = new Date().toISOString();
  const row = await c.env.DB.prepare(
    `INSERT INTO listings
       (id, card_id, platform, language, title, description, hashtags, price_cents, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)
     ON CONFLICT (card_id, platform) DO NOTHING
     RETURNING *`,
  )
    .bind(
      crypto.randomUUID(),
      cardId,
      input.platform,
      input.language,
      input.title,
      input.description,
      input.hashtags,
      input.price_cents,
      now,
      now,
    )
    .first();
  if (!row) {
    throw new HttpError(409, "listing_exists", `La carta ha già un annuncio su ${input.platform}`);
  }
  return c.json(Listing.parse(row), 201);
});

/** Montato su /listings. */
export const listings = new Hono<{ Bindings: Env }>();

listings.patch("/:id", async (c) => {
  const { DB } = c.env;
  const id = c.req.param("id");
  const { status, ...fields } = await parseBody(c, ListingPatch);
  const current = await DB.prepare(
    `SELECT listings.url, cards.min_price_cents FROM listings
     JOIN cards ON cards.id = listings.card_id WHERE listings.id = ?`,
  )
    .bind(id)
    .first<{ url: string | null; min_price_cents: number | null }>();
  if (!current) throw listingNotFound();
  checkMinPrice(fields.price_cents, current.min_price_cents);

  const now = new Date().toISOString();
  const row = { ...fields, updated_at: now };
  const set = Object.keys(row).map((k) => `${k} = ?`);
  const params: (string | number | null)[] = Object.values(row);

  if (status !== "live") {
    const updated = await DB.prepare(`UPDATE listings SET ${set.join(", ")} WHERE id = ? RETURNING *`)
      .bind(...params, id)
      .first();
    return c.json(Listing.parse(updated));
  }

  if (!fields.url && !current.url) {
    throw new HttpError(400, "url_required", "Per segnare l'annuncio pubblicato serve il suo link");
  }
  // Il controllo "non venduta" sta nella UPDATE: una vendita arrivata nel frattempo non può
  // lasciare online un annuncio che nessuno ritirerà. Una bozza pubblicata diventa disponibile,
  // altrimenti la sua vendita verrebbe rifiutata.
  const [updated] = await DB.batch([
    DB.prepare(
      `UPDATE listings SET ${set.join(", ")},
         published_at = CASE WHEN status = 'live' THEN published_at ELSE ? END,
         removed_at = NULL,
         status = 'live'
       WHERE id = ?
         AND (SELECT status FROM cards WHERE id = card_id) NOT IN ('sold', 'shipped')
       RETURNING *`,
    ).bind(...params, now, id),
    DB.prepare(
      `UPDATE cards SET status = 'available', updated_at = ?
       WHERE id = (SELECT card_id FROM listings WHERE id = ?) AND status = 'draft'`,
    ).bind(now, id),
  ]);
  if (updated!.results.length === 0) throw alreadySold();
  return c.json(Listing.parse(updated!.results[0]));
});

listings.post("/:id/removed", async (c) => {
  const { DB } = c.env;
  const id = c.req.param("id");
  const now = new Date().toISOString();
  // Vale anche per un annuncio `live` che si toglie senza aver venduto. Ripeterlo non fa danni.
  const [, found] = await DB.batch([
    DB.prepare(
      `UPDATE listings SET status = 'removed', removed_at = ?1, updated_at = ?1
       WHERE id = ?2 AND status IN ('live', 'to_remove')`,
    ).bind(now, id),
    DB.prepare("SELECT * FROM listings WHERE id = ?").bind(id),
  ]);
  if (found!.results.length === 0) throw listingNotFound();
  const listing = Listing.parse(found!.results[0]);
  if (listing.status !== "removed") {
    throw new HttpError(409, "not_published", "L'annuncio non è mai stato pubblicato");
  }
  return c.json(listing);
});
