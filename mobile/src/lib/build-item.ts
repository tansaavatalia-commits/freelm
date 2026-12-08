import type { AiResult } from './ai';
import { buildListing } from './listing';
import type { Item, Settings } from './types';

/** Merge an AI analysis into an item and (re)build every platform listing. */
export function itemFromAi(base: Item, ai: AiResult | null, settings: Settings): Item {
  const item: Item = ai
    ? {
        ...base,
        title: ai.title,
        description: ai.description,
        category: ai.category,
        brand: ai.brand,
        size: ai.size,
        color: ai.color,
        material: ai.material,
        condition: ai.condition,
        keywords: ai.keywords,
        price: ai.price.recommended,
        priceMin: ai.price.min,
        priceMax: ai.price.max,
        parcel: ai.parcel,
        notes: ai.warnings.length ? `Da controllare: ${ai.warnings.join('; ')}` : base.notes,
      }
    : base;
  const listings: Item['listings'] = {};
  for (const id of settings.platforms) listings[id] = buildListing(item, id, settings, ai?.platforms[id]);
  return { ...item, listings };
}
