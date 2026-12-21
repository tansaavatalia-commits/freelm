/** Tipi e schemi Zod condivisi tra il Worker lcdc-api e l'app iPhone. */
import { z } from "zod";

// --- Stati e valori ammessi (specifica, § Schema database) ---

export const CardStatus = z.enum(["draft", "available", "reserved", "sold", "shipped"]);
/** `sold` e `shipped` li imposta solo la vendita, mai una modifica a mano. */
export const EditableCardStatus = z.enum(["draft", "available", "reserved"]);
export const Condition = z.enum(["mint", "near_mint", "excellent", "good", "played"]);
export const Game = z.enum(["pokemon", "yugioh", "altro"]);
export const Platform = z.enum(["vinted", "cardmarket", "delcampe"]);
export const ListingStatus = z.enum(["draft", "live", "to_remove", "removed"]);
export const ShippingStatus = z.enum(["to_ship", "shipped", "delivered"]);

export const CardId = z.string().regex(/^LC-\d{6,}$/);
/** Codice lingua: fr, en, ja, zh-hans... */
export const Language = z.string().regex(/^[a-z]{2,3}(-[a-z]{2,8})?$/);
const Cents = z.number().int().nonnegative();
const Timestamp = z.iso.datetime();

// --- Input ---

/** Testo facoltativo: NFC (la ricerca confronta le lettere accentate), "" diventa null. */
const text = (max: number) =>
  z
    .string()
    .trim()
    .normalize("NFC")
    .max(max)
    .transform((s) => (s === "" ? null : s))
    .nullable();

const optionalFields = {
  name_fr: text(200),
  name_en: text(200),
  name_original: text(200),
  set_name: text(200),
  set_code: text(50),
  number: text(50),
  rarity: text(100),
  finish: text(100),
  illustrator: text(200),
  grading_company: text(50),
  grade: text(20),
  cert_number: text(50),
  defects: text(2000),
  min_price_cents: Cents.nullable(),
  notes: text(5000),
};

/** Una carta nasce sempre `draft`. I campi sconosciuti sono rifiutati, non ignorati. */
export const CardCreate = z.strictObject({
  ...z.object(optionalFields).partial().shape,
  game: Game.default("pokemon"),
  language: Language,
  condition: Condition,
});

export const CardPatch = z
  .strictObject({
    ...optionalFields,
    game: Game,
    language: Language,
    condition: Condition,
    status: EditableCardStatus,
  })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, "Nessun campo da modificare");

const listingFields = {
  language: Language,
  title: z.string().trim().min(1).max(300),
  description: z.string().trim().min(1).max(10_000),
  hashtags: text(1000),
  price_cents: Cents.min(1),
};

export const ListingCreate = z.strictObject({
  ...listingFields,
  platform: Platform,
  hashtags: listingFields.hashtags.default(null),
});

/** Testo e prezzo, il link, oppure `status: "live"` dopo aver pubblicato sulla piattaforma. */
export const ListingPatch = z
  .strictObject({
    ...listingFields,
    url: z.url({ protocol: /^https$/ }).max(2000),
    status: z.literal("live"),
  })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, "Nessun campo da modificare");

export const SellInput = z.strictObject({
  platform: Platform,
  price_cents: Cents,
  fees_cents: Cents.nullable().default(null),
  shipping_cents: Cents.nullable().default(null),
  /** Se manca, vale adesso. */
  sold_at: Timestamp.optional(),
});

export const ShippingPatch = z
  .strictObject({ shipping_status: z.enum(["shipped", "delivered"]), tracking: text(100) })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, "Nessun campo da modificare");

export const CardListQuery = z.object({
  status: z.preprocess((v) => (v === "" ? undefined : v), CardStatus.optional()),
  q: z.string().trim().max(100).default(""),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

// --- Output ---

export const Photo = z.object({
  id: z.string(),
  position: z.number().int(),
  /** URL firmato a scadenza breve: va usato subito, non salvato. */
  url: z.url(),
  created_at: Timestamp,
});

const nullable = z.string().nullable();

export const Card = z.object({
  id: CardId,
  name_fr: nullable,
  name_en: nullable,
  name_original: nullable,
  game: Game,
  set_name: nullable,
  set_code: nullable,
  number: nullable,
  language: Language,
  rarity: nullable,
  finish: nullable,
  illustrator: nullable,
  grading_company: nullable,
  grade: nullable,
  cert_number: nullable,
  condition: Condition,
  defects: nullable,
  min_price_cents: Cents.nullable(),
  status: CardStatus,
  notes: nullable,
  created_at: Timestamp,
  updated_at: Timestamp,
});

export const Listing = z.object({
  id: z.string(),
  card_id: CardId,
  platform: Platform,
  language: Language,
  title: z.string(),
  description: z.string(),
  hashtags: nullable,
  price_cents: Cents,
  url: nullable,
  status: ListingStatus,
  published_at: Timestamp.nullable(),
  removed_at: Timestamp.nullable(),
  created_at: Timestamp,
  updated_at: Timestamp,
});

export const Sale = z.object({
  id: z.string(),
  card_id: CardId,
  platform: Platform,
  price_cents: Cents,
  fees_cents: Cents.nullable(),
  shipping_cents: Cents.nullable(),
  sold_at: Timestamp,
  shipping_status: ShippingStatus,
  tracking: nullable,
});

export const CardDetail = Card.extend({
  photos: z.array(Photo),
  listings: z.array(Listing),
  sale: Sale.nullable(),
});

/** La carta come appare in un elenco. */
export const CardSummary = Card.extend({
  cover_url: z.url().nullable(),
  live_platforms: z.array(Platform),
});

export const CardList = z.object({
  cards: z.array(CardSummary),
  /** Carte che rispettano il filtro, non solo quelle di questa pagina. */
  total: z.number().int(),
});

export const PhotoList = z.object({ photos: z.array(Photo) });

/** Risposta della vendita: `to_remove` è la lista delle piattaforme da cui togliere la carta. */
export const SellResult = z.object({ sale: Sale, to_remove: z.array(Listing) });

/** Scheda Oggi. */
export const Todo = z.object({
  to_remove: z.array(z.object({ listing: Listing, card: CardSummary })),
  to_ship: z.array(z.object({ sale: Sale, card: CardSummary })),
  drafts: z.array(z.object({ listing: Listing, card: CardSummary })),
});

export const ApiError = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});

export type Card = z.infer<typeof Card>;
export type CardCreate = z.infer<typeof CardCreate>;
export type CardPatch = z.infer<typeof CardPatch>;
export type CardListQuery = z.infer<typeof CardListQuery>;
export type CardDetail = z.infer<typeof CardDetail>;
export type CardList = z.infer<typeof CardList>;
export type CardSummary = z.infer<typeof CardSummary>;
export type ListingPatch = z.infer<typeof ListingPatch>;
export type SellResult = z.infer<typeof SellResult>;
export type Todo = z.infer<typeof Todo>;
export type Listing = z.infer<typeof Listing>;
export type Photo = z.infer<typeof Photo>;
export type Sale = z.infer<typeof Sale>;
export type ApiError = z.infer<typeof ApiError>;
