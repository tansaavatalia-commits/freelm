import { describe, expect, it } from 'vitest';

import {
  buildListing, computeStats, fitTitle, formatEur, hashtagsFrom, markPublished, markRemoved,
  markSold, netProceeds, pendingRemovals, platformPrice, staleItems, toCsv,
} from '../src/lib/listing';
import type { Item } from '../src/lib/types';

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 8, 12).getTime();

function item(over: Partial<Item> = {}): Item {
  return {
    id: 'a', createdAt: NOW - 10 * DAY, updatedAt: NOW, photos: ['f1.jpg'],
    title: 'Sneakers Nike Air Max 90 bianche taglia 42 ottime condizioni come nuove',
    description: 'Sneakers comode, usate poco.', category: 'Uomo > Scarpe', brand: 'Nike', size: '42',
    color: 'Bianco', material: '', condition: 'ottime', keywords: ['nike', 'air max', 'sneakers'],
    cost: 20, price: 50, parcel: 'medio', status: 'bozza', listings: {}, notes: '', ...over,
  };
}

const settings = { feeMarkup: true, signature: 'Spedisco in 24h' };

describe('prices', () => {
  it('leaves fee-free platforms alone and grosses up eBay', () => {
    expect(platformPrice(50, 'vinted', true)).toBe(50);
    const ebay = platformPrice(50, 'ebay', true);
    expect(ebay).toBe(55);
    expect(netProceeds(ebay, 'ebay')).toBeGreaterThanOrEqual(50);
    expect(platformPrice(50, 'ebay', false)).toBe(50);
  });
  it('computes net proceeds', () => {
    expect(netProceeds(100, 'vinted')).toBe(100);
    expect(netProceeds(100, 'ebay')).toBe(91.65);
    expect(netProceeds(0, 'ebay')).toBe(0);
  });
  it('formats euros the Italian way', () => {
    expect(formatEur(12)).toBe('€12');
    expect(formatEur(12.5)).toBe('€12,50');
    expect(formatEur(-3)).toBe('-€3');
  });
});

describe('text', () => {
  it('cuts titles on a word boundary', () => {
    const t = fitTitle('Sneakers Nike Air Max 90 bianche taglia 42 ottime condizioni come nuove', 50);
    expect(t.length).toBeLessThanOrEqual(50);
    expect(t.endsWith(' ')).toBe(false);
    expect('Sneakers Nike Air Max 90 bianche taglia 42 ottime condizioni come nuove'.startsWith(t)).toBe(true);
  });
  it('builds clean, deduplicated hashtags', () => {
    expect(hashtagsFrom(['Air Max', 'air max', 'Città', 'x'])).toBe('#airmax #citta');
  });
});

describe('buildListing', () => {
  it('respects limits, adds details, signature and hashtags on Vinted', () => {
    const l = buildListing(item(), 'vinted', settings);
    expect(l.title.length).toBeLessThanOrEqual(60);
    expect(l.description).toContain('Marca: Nike');
    expect(l.description).toContain('Spedisco in 24h');
    expect(l.description).toMatch(/#nike/);
    expect(l.price).toBe(50);
  });
  it('strips hashtags where they do not belong and prices for fees', () => {
    const l = buildListing(item(), 'ebay', settings, { title: 'Nike Air Max 90', description: 'Bellissime #nike #sneakers' });
    expect(l.title).toBe('Nike Air Max 90');
    expect(l.description).not.toContain('#');
    expect(l.price).toBe(55);
  });
  it('puts the title in the description on Depop (no title field)', () => {
    const l = buildListing(item(), 'depop', settings, { title: 'Nike Air Max 90', description: 'Vibes y2k' });
    expect(l.description.startsWith('Nike Air Max 90')).toBe(true);
    expect(l.description.length).toBeLessThanOrEqual(1000);
  });
  it('truncates over-long descriptions', () => {
    const l = buildListing(item({ description: 'x'.repeat(5000) }), 'wallapop', settings);
    expect(l.description.length).toBeLessThanOrEqual(640);
  });
});

describe('cross-listing lifecycle', () => {
  it('publish → sold elsewhere → flagged for removal → removed', () => {
    let it1 = item();
    it1.listings = {
      vinted: buildListing(it1, 'vinted', settings),
      ebay: buildListing(it1, 'ebay', settings),
      subito: buildListing(it1, 'subito', settings),
    };
    it1 = markPublished(it1, 'vinted', NOW);
    it1 = markPublished(it1, 'ebay', NOW);
    expect(it1.status).toBe('in_vendita');

    it1 = markSold(it1, 'vinted', 48, NOW);
    expect(it1.status).toBe('venduto');
    expect(it1.listings.ebay?.needsRemoval).toBe(true);
    expect(it1.listings.vinted?.needsRemoval).toBeFalsy();
    expect(it1.listings.subito?.needsRemoval).toBeFalsy(); // never published there
    expect(pendingRemovals([it1])).toEqual([{ item: it1, platform: 'ebay' }]);

    it1 = markRemoved(it1, 'ebay', NOW);
    expect(pendingRemovals([it1])).toEqual([]);
  });
});

describe('stats and stale items', () => {
  it('computes profit, ROI and monthly buckets', () => {
    const sold = item({ id: 's', status: 'venduto', soldOn: 'vinted', soldPrice: 50, soldAt: NOW, cost: 20 });
    const soldEbay = item({ id: 'e', status: 'venduto', soldOn: 'ebay', soldPrice: 100, soldAt: NOW - 40 * DAY, cost: 50 });
    const stock = item({ id: 'k', status: 'in_vendita', cost: 10, price: 30 });
    const s = computeStats([sold, soldEbay, stock], NOW);
    expect(s.soldCount).toBe(2);
    expect(s.monthProfit).toBe(30);
    expect(s.profit).toBe(round(30 + 91.65 - 50));
    expect(s.stockCount).toBe(1);
    expect(s.stockValue).toBe(30);
    expect(s.monthly).toHaveLength(6);
    expect(s.monthly[5]).toEqual({ label: 'Dic', profit: 30 });
    expect(s.byPlatform.ebay?.count).toBe(1);
  });
  it('suggests a 10% drop for items unsold too long, respecting reprice date', () => {
    const old = item({ status: 'in_vendita', createdAt: NOW - 40 * DAY, price: 50 });
    expect(staleItems([old], 30, NOW)[0]).toMatchObject({ days: 40, suggestedPrice: 45 });
    expect(staleItems([{ ...old, repricedAt: NOW - DAY }], 30, NOW)).toEqual([]);
  });
  it('exports Excel-friendly CSV', () => {
    const csv = toCsv([item({ title: 'Giacca; "vintage"', cost: 12.5 })]);
    expect(csv.split('\n')[1]).toContain('"Giacca; ""vintage"""');
    expect(csv).toContain('12,5');
  });
});

function round(n: number) {
  return Math.round(n * 100) / 100;
}
