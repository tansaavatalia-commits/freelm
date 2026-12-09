/**
 * Market prices from live listings (pure helpers, shared by the Worker and the app).
 * The Worker queries Wallapop's public search; these functions turn the raw answer
 * into robust statistics: outliers are trimmed so one €999 "collection" listing does
 * not move the median.
 */

export interface MarketExample {
  title: string;
  price: number;
  url: string;
  city?: string;
}

export interface MarketStats {
  source: 'wallapop';
  query: string;
  count: number;
  median: number | null;
  p25: number | null;
  p75: number | null;
  min: number | null;
  max: number | null;
  /** Suggested selling price: a bit under the median, rounded, to sell in days not weeks. */
  suggested: number | null;
  examples: MarketExample[];
}

export function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

const round = (n: number) => Math.round(n * 100) / 100;
const fold = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Nice retail price just under x: 9, 12, 15, 19, 24, 29, 39, 49… */
export function nicePrice(x: number): number {
  if (!(x > 0)) return 0;
  if (x < 10) return Math.max(1, Math.floor(x));
  const steps = [10, 12, 15, 19, 20, 24, 25, 29, 30, 35, 39, 40, 45, 49, 50];
  if (x < 50) return [...steps].reverse().find((s) => s <= x) ?? Math.floor(x);
  if (x < 200) return Math.floor(x / 5) * 5 - (Math.floor(x / 5) * 5 % 10 === 0 ? 1 : 0);
  return Math.floor(x / 10) * 10 - 1;
}

export function marketStats(query: string, examples: MarketExample[]): MarketStats {
  // Keep listings that share at least one meaningful word with the query.
  const words = fold(query).split(/\s+/).filter((w) => w.length > 2);
  const relevant = examples.filter((e) => e.price > 0 && (!words.length || words.some((w) => fold(e.title).includes(w))));
  const prices = relevant.map((e) => e.price).sort((a, b) => a - b);
  if (!prices.length) {
    return { source: 'wallapop', query, count: 0, median: null, p25: null, p75: null, min: null, max: null, suggested: null, examples: [] };
  }
  // Tukey fences on the IQR to drop bundles, typos and "price on request" listings.
  const q1 = quantile(prices, 0.25);
  const q3 = quantile(prices, 0.75);
  const iqr = q3 - q1;
  const kept = prices.length >= 5 ? prices.filter((p) => p >= q1 - 1.5 * iqr && p <= q3 + 1.5 * iqr) : prices;
  const median = quantile(kept, 0.5);
  return {
    source: 'wallapop',
    query,
    count: kept.length,
    median: round(median),
    p25: round(quantile(kept, 0.25)),
    p75: round(quantile(kept, 0.75)),
    min: kept[0],
    max: kept[kept.length - 1],
    suggested: nicePrice(median * 0.95),
    examples: relevant.filter((e) => kept.includes(e.price)).slice(0, 8),
  };
}

/** Wallapop v3 search answer → examples. Tolerant to shape changes. */
export function parseWallapop(json: unknown): MarketExample[] {
  const root = json as { data?: { section?: { payload?: { items?: unknown[] } } }; search_objects?: unknown[] };
  const items = (root?.data?.section?.payload?.items ?? root?.search_objects ?? []) as Record<string, unknown>[];
  const out: MarketExample[] = [];
  for (const it of items) {
    const price = it.price as { amount?: number } | number | undefined;
    const amount = typeof price === 'number' ? price : Number(price?.amount);
    const reserved = (it.reserved as { flag?: boolean } | undefined)?.flag;
    if (!Number.isFinite(amount) || amount <= 0 || reserved) continue;
    out.push({
      title: String(it.title ?? ''),
      price: amount,
      url: it.web_slug ? `https://es.wallapop.com/item/${it.web_slug}` : '',
      city: (it.location as { city?: string } | undefined)?.city,
    });
  }
  return out;
}
