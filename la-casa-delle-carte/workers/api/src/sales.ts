/** Vendite e ritiri: solo codice, nessuna IA (specifica, principio 2). */
import {
  Sale,
  SellInput,
  SellResult,
  ShippingPatch,
  Todo,
  type Card,
  type Listing,
} from "@lcdc/shared";
import { Hono } from "hono";
import { SUMMARY_COLUMNS, toSummaries } from "./cards";
import { alreadySold, cardNotFound, HttpError, parseBody, type Env } from "./http";

/** Montato su /cards. */
export const sales = new Hono<{ Bindings: Env }>();

sales.post("/:id/sell", async (c) => {
  const { DB } = c.env;
  const cardId = c.req.param("id");
  const input = await parseBody(c, SellInput);
  const now = new Date().toISOString();
  const saleId = crypto.randomUUID();

  // batch() è una transazione: o passano tutte le istruzioni o nessuna. La prima crea la
  // vendita solo se la carta è vendibile; le altre agiscono solo se quella vendita esiste.
  const [, , , sale, toRemove, card] = await DB.batch([
    DB.prepare(
      `INSERT INTO sales (id, card_id, platform, price_cents, fees_cents, shipping_cents, sold_at)
       SELECT ?1, id, ?3, ?4, ?5, ?6, ?7 FROM cards
       WHERE id = ?2 AND status IN ('available', 'reserved')`,
    ).bind(
      saleId,
      cardId,
      input.platform,
      input.price_cents,
      input.fees_cents,
      input.shipping_cents,
      input.sold_at ?? now,
    ),
    DB.prepare(
      `UPDATE cards SET status = 'sold', updated_at = ?1
       WHERE id = (SELECT card_id FROM sales WHERE id = ?2)`,
    ).bind(now, saleId),
    DB.prepare(
      `UPDATE listings SET
         status = CASE WHEN platform = ?1 THEN 'removed' ELSE 'to_remove' END,
         removed_at = CASE WHEN platform = ?1 THEN ?2 END,
         updated_at = ?2
       WHERE card_id = (SELECT card_id FROM sales WHERE id = ?3) AND status = 'live'`,
    ).bind(input.platform, now, saleId),
    DB.prepare("SELECT * FROM sales WHERE id = ?").bind(saleId),
    DB.prepare(
      "SELECT * FROM listings WHERE card_id = ? AND status = 'to_remove' ORDER BY platform",
    ).bind(cardId),
    DB.prepare("SELECT status FROM cards WHERE id = ?").bind(cardId),
  ]);

  if (sale!.results.length === 0) {
    const status = (card!.results[0] as Pick<Card, "status"> | undefined)?.status;
    if (!status) throw cardNotFound();
    if (status === "draft") {
      throw new HttpError(409, "card_is_draft", "La carta è una bozza: prima segnala disponibile");
    }
    throw alreadySold();
  }
  return c.json(SellResult.parse({ sale: sale!.results[0], to_remove: toRemove!.results }), 201);
});

sales.patch("/:id/sale", async (c) => {
  const { DB } = c.env;
  const cardId = c.req.param("id");
  const patch = await parseBody(c, ShippingPatch);
  const row = { ...patch };
  // Si va solo avanti: to_ship -> shipped -> delivered.
  const guard = patch.shipping_status === "shipped" ? "AND shipping_status <> 'delivered'" : "";
  const [updated, , found] = await DB.batch([
    DB.prepare(
      `UPDATE sales SET ${Object.keys(row).map((k) => `${k} = ?`).join(", ")}
       WHERE card_id = ? ${guard}`,
    ).bind(...Object.values(row), cardId),
    DB.prepare(
      `UPDATE cards SET status = 'shipped', updated_at = ?1
       WHERE id = ?2 AND status = 'sold'
         AND EXISTS (SELECT 1 FROM sales WHERE card_id = ?2 AND shipping_status <> 'to_ship')`,
    ).bind(new Date().toISOString(), cardId),
    DB.prepare("SELECT * FROM sales WHERE card_id = ?").bind(cardId),
  ]);
  if (found!.results.length === 0) {
    throw new HttpError(404, "sale_not_found", "Nessuna vendita per questa carta");
  }
  if (updated!.meta.changes === 0) {
    throw new HttpError(409, "already_delivered", "La carta risulta già consegnata");
  }
  return c.json(Sale.parse(found!.results[0]));
});

/** Montato su /todo. */
export const todo = new Hono<{ Bindings: Env }>();

const TODO_LISTINGS = `SELECT listings.* FROM listings JOIN cards ON cards.id = card_id
  WHERE listings.status = 'to_remove'
     OR (listings.status = 'draft' AND cards.status NOT IN ('sold', 'shipped'))`;
const TODO_SALES = "SELECT * FROM sales WHERE shipping_status = 'to_ship'";

todo.get("/", async (c) => {
  const { DB } = c.env;
  const [listingRows, saleRows, cardRows] = await DB.batch([
    DB.prepare(`${TODO_LISTINGS} ORDER BY listings.updated_at, listings.id`),
    DB.prepare(`${TODO_SALES} ORDER BY sold_at, id`),
    DB.prepare(
      `SELECT ${SUMMARY_COLUMNS} FROM cards
       WHERE id IN (SELECT card_id FROM (${TODO_LISTINGS}))
          OR id IN (SELECT card_id FROM (${TODO_SALES}))`,
    ),
  ]);
  const cards = new Map((await toSummaries(c, cardRows!.results)).map((card) => [card.id, card]));
  const listings = (listingRows!.results as Listing[]).map((listing) => ({
    listing,
    card: cards.get(listing.card_id),
  }));
  return c.json(
    Todo.parse({
      to_remove: listings.filter(({ listing }) => listing.status === "to_remove"),
      to_ship: (saleRows!.results as Sale[]).map((sale) => ({ sale, card: cards.get(sale.card_id) })),
      drafts: listings.filter(({ listing }) => listing.status === "draft"),
    }),
  );
});
