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
  it('leaves fee-free platforms alone and grosses up Todocoleccion', () => {
    expect(platformPrice(50, 'wallapop', true)).toBe(50);
    expect(platformPrice(50, 'vinted', true)).toBe(50);
    const tc = platformPrice(50, 'todocoleccion', true);
    expect(tc).toBe(55);
    expect(netProceeds(tc, 'todocoleccion')).toBeGreaterThanOrEqual(50);
    expect(platformPrice(50, 'todocoleccion', false)).toBe(50);
  });
  it('computes net proceeds', () => {
    expect(netProceeds(100, 'vinted')).toBe(100);
    expect(netProceeds(100, 'todocoleccion')).toBe(92);
    expect(netProceeds(0, 'todocoleccion')).toBe(0);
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
    // Spanish is the default listing language (selling in Spain).
    expect(l.description).toContain('Talla: 42');
    expect(l.description).toContain('Estado: Muy bueno');
    expect(l.description).toContain('Spedisco in 24h');
    expect(l.description).toMatch(/#nike/);
    expect(l.price).toBe(50);
  });
  it('strips hashtags where they do not belong and prices for fees', () => {
    const l = buildListing(item(), 'todocoleccion', settings, { title: 'Nike Air Max 90', description: 'Preciosas #nike #sneakers' });
    expect(l.title).toBe('Nike Air Max 90');
    expect(l.description).not.toContain('#');
    expect(l.price).toBe(55);
  });
  it('writes the details block in the chosen language, once', () => {
    expect(buildListing(item(), 'wallapop', { ...settings, listingLanguage: 'ca' }).description).toContain('Estat: Molt bo');
    expect(buildListing(item(), 'wallapop', { ...settings, listingLanguage: 'en' }).description).toContain('Size: 42');
    expect(buildListing(item(), 'wallapop', { ...settings, listingLanguage: 'it' }).description).toContain('Taglia: 42');
    const ai = { description: 'Zapatillas cómodas.\nTalla: 42\nEstado: Muy bueno' };
    const d = buildListing(item(), 'milanuncios', settings, ai).description;
    expect(d.match(/Talla:/g)).toHaveLength(1);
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
      wallapop: buildListing(it1, 'wallapop', settings),
      milanuncios: buildListing(it1, 'milanuncios', settings),
    };
    it1 = markPublished(it1, 'vinted', NOW);
    it1 = markPublished(it1, 'wallapop', NOW);
    expect(it1.status).toBe('in_vendita');

    it1 = markSold(it1, 'vinted', 48, NOW);
    expect(it1.status).toBe('venduto');
    expect(it1.listings.wallapop?.needsRemoval).toBe(true);
    expect(it1.listings.vinted?.needsRemoval).toBeFalsy();
    expect(it1.listings.milanuncios?.needsRemoval).toBeFalsy(); // never published there
    expect(pendingRemovals([it1])).toEqual([{ item: it1, platform: 'wallapop' }]);

    it1 = markRemoved(it1, 'wallapop', NOW);
    expect(pendingRemovals([it1])).toEqual([]);
  });
});

describe('stats and stale items', () => {
  it('computes profit, ROI and monthly buckets', () => {
    const sold = item({ id: 's', status: 'venduto', soldOn: 'vinted', soldPrice: 50, soldAt: NOW, cost: 20 });
    const soldTc = item({ id: 'e', status: 'venduto', soldOn: 'todocoleccion', soldPrice: 100, soldAt: NOW - 40 * DAY, cost: 50 });
    const stock = item({ id: 'k', status: 'in_vendita', cost: 10, price: 30 });
    const s = computeStats([sold, soldTc, stock], NOW);
    expect(s.soldCount).toBe(2);
    expect(s.monthProfit).toBe(30);
    expect(s.profit).toBe(round(30 + 92 - 50));
    expect(s.stockCount).toBe(1);
    expect(s.stockValue).toBe(30);
    expect(s.monthly).toHaveLength(6);
    expect(s.monthly[5]).toEqual({ label: 'Dic', profit: 30 });
    expect(s.byPlatform.todocoleccion?.count).toBe(1);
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

describe('Vinted country', () => {
  it('opens vinted.hr for a Croatian account and keeps the other sites Spanish', async () => {
    const { platformSite } = await import('../src/lib/platforms');
    const hr = platformSite('vinted', { vintedCountry: 'hr' });
    expect(hr.sellUrl).toBe('https://www.vinted.hr/items/new');
    expect(hr.loginUrl).toContain('www.vinted.hr');
    expect(hr.siteLang).toBe('hr');
    expect(platformSite('vinted', {}).sellUrl).toBe('https://www.vinted.es/items/new');
    expect(platformSite('wallapop', { vintedCountry: 'hr' }).sellUrl).toContain('es.wallapop.com');
  });
});
