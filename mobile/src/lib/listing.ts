/**
 * Pure business logic: no I/O, time is injected. Everything here is unit-tested.
 */
import { PLATFORMS } from './platforms';
import type { Condition, Item, ListingLang, PlatformId, PlatformListing, Settings } from './types';

export const CONDITION_LABELS: Record<Condition, string> = {
  nuovo_con_cartellino: 'Nuovo con cartellino',
  nuovo_senza_cartellino: 'Nuovo senza cartellino',
  ottime: 'Ottime condizioni',
  buone: 'Buone condizioni',
  discrete: 'Discrete condizioni',
};

const DAY_MS = 86_400_000;

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Price to ask on a platform so that, after its seller fees, you keep `base`. */
export function platformPrice(base: number, platform: PlatformId, feeMarkup: boolean): number {
  const p = PLATFORMS[platform];
  if (!feeMarkup || base <= 0 || (p.sellerFeePct === 0 && p.sellerFeeFixed === 0)) return base;
  return Math.ceil((base + p.sellerFeeFixed) / (1 - p.sellerFeePct));
}

/** What you actually pocket from a sale on that platform. */
export function netProceeds(price: number, platform: PlatformId): number {
  const p = PLATFORMS[platform];
  if (price <= 0) return 0;
  return round2(Math.max(0, price - price * p.sellerFeePct - p.sellerFeeFixed));
}

/** Cut a title at a word boundary so it fits the platform limit (0 = no title field). */
export function fitTitle(title: string, max: number): string {
  const clean = title.replace(/\s+/g, ' ').trim();
  if (max <= 0 || clean.length <= max) return clean;
  const cut = clean.slice(0, max + 1);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : clean.slice(0, max)).trim();
}

export function hashtagsFrom(keywords: string[], limit = 8): string {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const k of keywords) {
    const tag = k
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '');
    if (tag.length < 2 || seen.has(tag)) continue;
    seen.add(tag);
    tags.push('#' + tag);
    if (tags.length >= limit) break;
  }
  return tags.join(' ');
}

/** Words used inside the listings, per listing language (Vinted ES condition names for es). */
export const LISTING_WORDS: Record<
  ListingLang,
  { brand: string; size: string; color: string; material: string; condition: string; conditions: Record<Condition, string> }
> = {
  es: {
    brand: 'Marca', size: 'Talla', color: 'Color', material: 'Material', condition: 'Estado',
    conditions: {
      nuovo_con_cartellino: 'Nuevo con etiquetas',
      nuovo_senza_cartellino: 'Nuevo sin etiquetas',
      ottime: 'Muy bueno',
      buone: 'Bueno',
      discrete: 'Satisfactorio',
    },
  },
  ca: {
    brand: 'Marca', size: 'Talla', color: 'Color', material: 'Material', condition: 'Estat',
    conditions: {
      nuovo_con_cartellino: 'Nou amb etiquetes',
      nuovo_senza_cartellino: 'Nou sense etiquetes',
      ottime: 'Molt bo',
      buone: 'Bo',
      discrete: 'Acceptable',
    },
  },
  en: {
    brand: 'Brand', size: 'Size', color: 'Colour', material: 'Material', condition: 'Condition',
    conditions: {
      nuovo_con_cartellino: 'New with tags',
      nuovo_senza_cartellino: 'New without tags',
      ottime: 'Very good',
      buone: 'Good',
      discrete: 'Satisfactory',
    },
  },
  it: {
    brand: 'Marca', size: 'Taglia', color: 'Colore', material: 'Materiale', condition: 'Condizioni',
    conditions: CONDITION_LABELS,
  },
  hr: {
    brand: 'Marka', size: 'Veličina', color: 'Boja', material: 'Materijal', condition: 'Stanje',
    // Vinted.hr's own condition names.
    conditions: {
      nuovo_con_cartellino: 'Novo s etiketom',
      nuovo_senza_cartellino: 'Novo bez etikete',
      ottime: 'Vrlo dobro',
      buone: 'Dobro',
      discrete: 'Zadovoljavajuće',
    },
  },
};

/** Details block that every description ends with (only the fields we know). */
export function detailsBlock(item: Item, lang: ListingLang = 'es'): string {
  const w = LISTING_WORDS[lang];
  const rows: string[] = [];
  if (item.brand) rows.push(`${w.brand}: ${item.brand}`);
  if (item.size) rows.push(`${w.size}: ${item.size}`);
  if (item.color) rows.push(`${w.color}: ${item.color}`);
  if (item.material) rows.push(`${w.material}: ${item.material}`);
  rows.push(`${w.condition}: ${w.conditions[item.condition]}`);
  return rows.join('\n');
}

export interface AiPlatformText {
  title?: string;
  description?: string;
}

/**
 * Build the text for one platform from the item, the AI's platform-specific copy
 * (if any) and the user's settings. Limits are enforced here, never trusted to the AI.
 */
export function buildListing(
  item: Item,
  platform: PlatformId,
  settings: Pick<Settings, 'feeMarkup' | 'signature'> & Partial<Pick<Settings, 'listingLanguage'>>,
  ai?: AiPlatformText,
): PlatformListing {
  const p = PLATFORMS[platform];
  const title = fitTitle(ai?.title || item.title, p.titleMax || 80);
  let body = (ai?.description || item.description).trim();
  const lang = settings.listingLanguage ?? 'es';
  const w = LISTING_WORDS[lang];
  // The AI usually lists the details itself; add our block only when it did not.
  if (!new RegExp(`(${w.brand}|${w.size}|${w.condition}):`, 'i').test(body)) {
    body = `${body}\n\n${detailsBlock(item, lang)}`.trim();
  }
  if (settings.signature.trim()) body += `\n\n${settings.signature.trim()}`;
  if (p.hashtags) {
    if (!body.includes('#')) {
      const tags = hashtagsFrom(
        [...item.keywords, item.brand, item.category],
        platform === 'depop' ? 5 : 8,
      );
      if (tags) body += `\n\n${tags}`;
    }
  } else {
    body = body.replace(/(^|\s)#[\p{L}\p{N}_]+/gu, '').replace(/[ \t]+\n/g, '\n').trim();
  }
  if (body.length > p.descriptionMax) body = body.slice(0, p.descriptionMax - 1).trimEnd() + '…';
  // Depop has no title field: the first line of the description is the title.
  if (p.titleMax === 0 && !body.startsWith(title)) body = `${title}\n\n${body}`.slice(0, p.descriptionMax);
  return {
    title,
    description: body,
    price: platformPrice(item.price, platform, settings.feeMarkup),
    published: item.listings[platform]?.published ?? false,
    publishedAt: item.listings[platform]?.publishedAt,
  };
}

export function markPublished(item: Item, platform: PlatformId, now: number): Item {
  const current = item.listings[platform];
  if (!current) return item;
  return {
    ...item,
    status: item.status === 'bozza' ? 'in_vendita' : item.status,
    updatedAt: now,
    listings: { ...item.listings, [platform]: { ...current, published: true, publishedAt: now } },
  };
}

/** Sold on one platform: every other live listing must be taken down. */
export function markSold(item: Item, platform: PlatformId, price: number, now: number): Item {
  const listings: Item['listings'] = {};
  for (const [id, l] of Object.entries(item.listings) as [PlatformId, PlatformListing][]) {
    listings[id] =
      id !== platform && l.published && !l.removedAt ? { ...l, needsRemoval: true } : l;
  }
  return { ...item, listings, status: 'venduto', soldOn: platform, soldPrice: price, soldAt: now, updatedAt: now };
}

export function markRemoved(item: Item, platform: PlatformId, now: number): Item {
  const l = item.listings[platform];
  if (!l) return item;
  return {
    ...item,
    updatedAt: now,
    listings: { ...item.listings, [platform]: { ...l, needsRemoval: false, published: false, removedAt: now } },
  };
}

export function pendingRemovals(items: Item[]): { item: Item; platform: PlatformId }[] {
  const out: { item: Item; platform: PlatformId }[] = [];
  for (const item of items) {
    for (const [id, l] of Object.entries(item.listings) as [PlatformId, PlatformListing][]) {
      if (l.needsRemoval) out.push({ item, platform: id });
    }
  }
  return out;
}

/** Unsold items older than `staleDays`, oldest first, with a suggested new price (-10%). */
export function staleItems(items: Item[], staleDays: number, now: number) {
  return items
    .filter((i) => i.status === 'in_vendita' && now - (i.repricedAt ?? i.createdAt) >= staleDays * DAY_MS)
    .sort((a, b) => (a.repricedAt ?? a.createdAt) - (b.repricedAt ?? b.createdAt))
    .map((item) => ({
      item,
      days: Math.floor((now - (item.repricedAt ?? item.createdAt)) / DAY_MS),
      suggestedPrice: Math.max(item.priceMin ?? 1, Math.floor(item.price * 0.9)),
    }));
}

export interface Stats {
  revenue: number;
  profit: number;
  roi: number;
  soldCount: number;
  stockCount: number;
  stockCost: number;
  stockValue: number;
  monthRevenue: number;
  monthProfit: number;
  avgDaysToSell: number | null;
  byPlatform: Partial<Record<PlatformId, { count: number; revenue: number }>>;
  /** Profit per month for the last 6 months, oldest first. */
  monthly: { label: string; profit: number }[];
}

const MONTHS = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic'];

export function computeStats(items: Item[], now: number): Stats {
  const monthKey = (t: number) => {
    const x = new Date(t);
    return x.getFullYear() * 12 + x.getMonth();
  };
  const thisMonth = monthKey(now);
  const monthly = Array.from({ length: 6 }, (_, i) => {
    const k = thisMonth - 5 + i;
    return { key: k, label: MONTHS[((k % 12) + 12) % 12], profit: 0 };
  });

  let revenue = 0, profit = 0, soldCost = 0, soldCount = 0, monthRevenue = 0, monthProfit = 0;
  let stockCount = 0, stockCost = 0, stockValue = 0, daysSum = 0;
  const byPlatform: Stats['byPlatform'] = {};

  for (const i of items) {
    if (i.status === 'venduto' && i.soldOn && i.soldPrice != null) {
      const net = netProceeds(i.soldPrice, i.soldOn);
      const p = net - i.cost;
      revenue += net;
      profit += p;
      soldCost += i.cost;
      soldCount++;
      daysSum += Math.max(0, ((i.soldAt ?? now) - i.createdAt) / DAY_MS);
      const bp = (byPlatform[i.soldOn] ??= { count: 0, revenue: 0 });
      bp.count++;
      bp.revenue = round2(bp.revenue + net);
      const k = monthKey(i.soldAt ?? now);
      if (k === thisMonth) {
        monthRevenue += net;
        monthProfit += p;
      }
      const slot = monthly.find((m) => m.key === k);
      if (slot) slot.profit = round2(slot.profit + p);
    } else {
      stockCount++;
      stockCost += i.cost;
      stockValue += i.price;
    }
  }
  return {
    revenue: round2(revenue),
    profit: round2(profit),
    roi: soldCost > 0 ? round2((profit / soldCost) * 100) : 0,
    soldCount,
    stockCount,
    stockCost: round2(stockCost),
    stockValue: round2(stockValue),
    monthRevenue: round2(monthRevenue),
    monthProfit: round2(monthProfit),
    avgDaysToSell: soldCount ? Math.round(daysSum / soldCount) : null,
    byPlatform,
    monthly: monthly.map(({ label, profit }) => ({ label, profit })),
  };
}

export function formatEur(n: number): string {
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  const s = Number.isInteger(abs) ? abs.toFixed(0) : abs.toFixed(2).replace('.', ',');
  return `${sign}€${s}`;
}

/** CSV export (Excel-friendly: `;` separator, comma decimals) of the whole inventory. */
export function toCsv(items: Item[]): string {
  const esc = (v: string | number) => {
    const s = typeof v === 'number' ? String(v).replace('.', ',') : v;
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ['Titolo', 'Marca', 'Taglia', 'Categoria', 'Stato', 'Costo', 'Prezzo', 'Venduto su', 'Prezzo vendita', 'Data creazione', 'Data vendita'];
  const rows = items.map((i) =>
    [
      i.title, i.brand, i.size, i.category, i.status, i.cost, i.price,
      i.soldOn ? PLATFORMS[i.soldOn].name : '', i.soldPrice ?? '',
      new Date(i.createdAt).toISOString().slice(0, 10),
      i.soldAt ? new Date(i.soldAt).toISOString().slice(0, 10) : '',
    ].map(esc).join(';'),
  );
  return [head.join(';'), ...rows].join('\n');
}
