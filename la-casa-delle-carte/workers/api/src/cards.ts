import {
  CardCreate,
  CardDetail,
  CardList,
  CardListQuery,
  CardPatch,
  type Card,
  type CardSummary,
  type Listing,
  type Sale,
} from "@lcdc/shared";
import { Hono } from "hono";
import { photoUrlSigner } from "./auth";
import { alreadySold, cardNotFound, HttpError, parseBody, parseInput, type AppContext, type Env } from "./http";

export type PhotoRow = {
  id: string;
  card_id: string;
  r2_key: string;
  position: number;
  created_at: string;
};

// --- Ricerca senza distinzione di maiuscole e accenti ("evoli" trova "Évoli") ---

/** Le lettere accentate usate nei nomi di carte e set; lower() di SQLite conosce solo l'ASCII. */
const ACCENTS: Record<string, string> = {
  a: "àáâäÀÁÂÄ",
  c: "çÇ",
  e: "èéêëÈÉÊË",
  i: "ìíîïÌÍÎÏ",
  n: "ñÑ",
  o: "òóôöÒÓÔÖ",
  u: "ùúûüÙÚÛÜ",
};

const HAYSTACK = Object.entries(ACCENTS).reduce(
  (sql, [plain, accented]) =>
    [...accented].reduce((inner, ch) => `replace(${inner},'${ch}','${plain}')`, sql),
  `concat_ws(' ', name_fr, name_en, name_original, set_name, set_code, number)`,
);

const UNACCENT = new Map(
  Object.entries(ACCENTS).flatMap(([plain, accented]) => [...accented].map((ch) => [ch, plain])),
);

/** Ogni parola deve comparire in un campo: "evoli 25" cerca nome e numero insieme. */
function searchWords(q: string): string[] {
  const plain = Array.from(q.normalize("NFC"), (ch) => UNACCENT.get(ch) ?? ch).join("");
  // Solo A-Z, come lower() di SQLite: le due parti devono trasformare il testo allo stesso modo.
  return plain
    .replace(/[A-Z]/g, (ch) => ch.toLowerCase())
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 10);
}

// --- Lettura ---

/** Colonne in più che servono a `toSummaries`, da usare in una SELECT su cards. */
export const SUMMARY_COLUMNS = `cards.*,
  (SELECT id FROM photos WHERE card_id = cards.id ORDER BY position, id LIMIT 1) AS cover_id,
  (SELECT group_concat(platform) FROM listings
    WHERE card_id = cards.id AND status = 'live') AS live`;

type SummaryRow = Card & { cover_id: string | null; live: string | null };

export async function toSummaries(c: AppContext, rows: unknown[]): Promise<CardSummary[]> {
  const photoUrl = await photoUrlSigner(c.env, c.req.url);
  return Promise.all(
    (rows as SummaryRow[]).map(async (row) => ({
      ...row,
      cover_url: row.cover_id ? await photoUrl(row.cover_id) : null,
      live_platforms: (row.live?.split(",") ?? []) as CardSummary["live_platforms"],
    })),
  );
}

async function cardDetail(c: AppContext, id: string): Promise<CardDetail> {
  const db = c.env.DB;
  const [cards, photos, listings, sales] = await db.batch([
    db.prepare("SELECT * FROM cards WHERE id = ?").bind(id),
    db.prepare("SELECT * FROM photos WHERE card_id = ? ORDER BY position, id").bind(id),
    db.prepare("SELECT * FROM listings WHERE card_id = ? ORDER BY platform").bind(id),
    db.prepare("SELECT * FROM sales WHERE card_id = ?").bind(id),
  ]);
  const card = cards!.results[0] as Card | undefined;
  if (!card) throw cardNotFound();
  const photoUrl = await photoUrlSigner(c.env, c.req.url);
  return CardDetail.parse({
    ...card,
    photos: await Promise.all(
      (photos!.results as PhotoRow[]).map(async (p) => ({ ...p, url: await photoUrl(p.id) })),
    ),
    listings: listings!.results as Listing[],
    sale: (sales!.results[0] as Sale | undefined) ?? null,
  });
}

export const cards = new Hono<{ Bindings: Env }>();

cards.get("/", async (c) => {
  const { status, q, limit, offset } = parseInput(CardListQuery, c.req.query());
  const words = searchWords(q);
  const conditions = words.map(() => `instr(lower(${HAYSTACK}), ?) > 0`);
  const params: (string | number)[] = [...words];
  if (status) {
    conditions.push("status = ?");
    params.push(status);
  }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  const [rows, count] = await c.env.DB.batch([
    c.env.DB.prepare(
      `SELECT ${SUMMARY_COLUMNS} FROM cards ${where}
       ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    ).bind(...params, limit, offset),
    c.env.DB.prepare(`SELECT count(*) AS total FROM cards ${where}`).bind(...params),
  ]);
  return c.json(
    CardList.parse({
      cards: await toSummaries(c, rows!.results),
      total: (count!.results[0] as { total: number }).total,
    }),
  );
});

// I nomi delle colonne qui sotto vengono dagli schemi Zod "strict", mai dalla richiesta.

cards.post("/", async (c) => {
  const input = await parseBody(c, CardCreate);
  const now = new Date().toISOString();
  const row = { ...input, status: "draft", created_at: now, updated_at: now };
  const columns = Object.keys(row);
  // Il numero si calcola dentro la INSERT: due creazioni insieme non prendono lo stesso id.
  const created = await c.env.DB.prepare(
    `INSERT INTO cards (id, ${columns.join(", ")})
     SELECT printf('LC-%06d', coalesce(max(CAST(substr(id, 4) AS INTEGER)), 0) + 1),
            ${columns.map(() => "?").join(", ")}
     FROM cards
     RETURNING id`,
  )
    .bind(...Object.values(row))
    .first<{ id: string }>();
  return c.json(await cardDetail(c, created!.id), 201);
});

cards.get("/:id", async (c) => c.json(await cardDetail(c, c.req.param("id"))));

cards.patch("/:id", async (c) => {
  const id = c.req.param("id");
  const patch = await parseBody(c, CardPatch);
  const row = { ...patch, updated_at: new Date().toISOString() };
  // Una carta venduta non torna in vendita, e una pubblicata non torna bozza (la vendita di
  // una bozza è rifiutata). I controlli sono nella UPDATE: valgono anche se la vendita
  // arriva nello stesso istante.
  const guards = [];
  if (patch.status) guards.push("status NOT IN ('sold', 'shipped')");
  if (patch.status === "draft") {
    guards.push("NOT EXISTS (SELECT 1 FROM listings WHERE card_id = cards.id AND status = 'live')");
  }
  const { meta } = await c.env.DB.prepare(
    `UPDATE cards SET ${Object.keys(row).map((k) => `${k} = ?`).join(", ")}
     WHERE ${["id = ?", ...guards].join(" AND ")}`,
  )
    .bind(...Object.values(row), id)
    .run();
  const card = await cardDetail(c, id); // 404 se non esiste
  if (meta.changes === 0) {
    if (card.sale || card.status === "sold" || card.status === "shipped") throw alreadySold();
    throw new HttpError(409, "card_is_live", "La carta è pubblicata: prima ritira gli annunci");
  }
  return c.json(card);
});
