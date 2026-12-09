import { describe, expect, it } from 'vitest';

import { marketStats, nicePrice, parseWallapop } from '../src/lib/market';
import { decodeItem, encodeItem, hashString, makeSyncKey, mergeItems, normalizeKey, type RemoteRow } from '../src/lib/sync-core';
import type { Item } from '../src/lib/types';

const item = (over: Partial<Item> = {}): Item => ({
  id: 'a', createdAt: 1, updatedAt: 10, photos: ['data:image/jpeg;base64,AAA', 'data:image/jpeg;base64,BBB'],
  title: 'T', description: '', category: '', brand: '', size: '', color: '', material: '', condition: 'buone',
  keywords: [], cost: 0, price: 10, parcel: 'piccolo', status: 'bozza', listings: {}, notes: '', ...over,
});

describe('market stats', () => {
  it('parses Wallapop, drops reserved and irrelevant listings, trims outliers', () => {
    const raw = { data: { section: { payload: { items: [
      ...[20, 22, 25, 25, 27, 30].map((p, i) => ({ title: `Nike Air Max ${i}`, price: { amount: p }, web_slug: `n-${i}`, reserved: { flag: false } })),
      { title: 'Nike Air Max lote 10 pares', price: { amount: 400 }, web_slug: 'lote' },
      { title: 'Nike Air Max reservada', price: { amount: 21 }, reserved: { flag: true } },
      { title: 'Lámpara de pie', price: { amount: 15 } },
    ] } } } };
    const ex = parseWallapop(raw);
    expect(ex).toHaveLength(8);
    expect(ex[0].url).toBe('https://es.wallapop.com/item/n-0');
    const s = marketStats('nike air max', ex);
    expect(s.count).toBe(6); // lamp (irrelevant) and the 400€ bundle (outlier) are out
    expect(s.median).toBe(25);
    expect(s.max).toBe(30);
    expect(s.suggested).toBe(20);
  });
  it('nice prices', () => {
    expect([nicePrice(7.6), nicePrice(13), nicePrice(27), nicePrice(62), nicePrice(92), nicePrice(240)]).toEqual([7, 12, 25, 59, 89, 239]);
  });
});

describe('sync core', () => {
  it('stores photos once, by content, and restores them', () => {
    const { data, photos } = encodeItem(item());
    expect(photos).toHaveLength(2);
    expect(JSON.parse(data).photos).toEqual(photos.map((p) => 'h:' + p.hash));
    expect(hashString('x')).toBe(hashString('x'));
    expect(hashString('x')).not.toBe(hashString('y'));
    const back = decodeItem(data, (h) => photos.find((p) => p.hash === h)?.data);
    expect(back.photos).toEqual(item().photos);
  });

  it('last write wins, deletions win over older copies, and local changes are pushed', () => {
    const local = [item({ id: 'a', updatedAt: 10 }), item({ id: 'b', updatedAt: 50 }), item({ id: 'c', updatedAt: 5 })];
    const remote: RemoteRow[] = [
      { id: 'a', updated: 20, deleted: false, data: JSON.stringify(item({ id: 'a', updatedAt: 20, title: 'nuovo' })) },
      { id: 'b', updated: 40, deleted: false, data: JSON.stringify(item({ id: 'b', updatedAt: 40, title: 'vecchio' })) },
      { id: 'c', updated: 9, deleted: true },
      { id: 'd', updated: 30, deleted: false, data: JSON.stringify(item({ id: 'd', updatedAt: 30 })) },
      { id: 'e', updated: 30, deleted: false, data: JSON.stringify(item({ id: 'e', updatedAt: 30 })) },
    ];
    const r = mergeItems(local, remote, { e: 35, z: 1 }, (row) => JSON.parse(row.data!));
    const byId = Object.fromEntries(r.items.map((i) => [i.id, i]));
    expect(byId.a.title).toBe('nuovo');          // cloud newer
    expect(byId.b.title).toBe('T');              // local newer…
    expect(r.toPush.map((i) => i.id)).toEqual(['b']); // …and pushed
    expect(byId.c).toBeUndefined();              // deleted elsewhere
    expect(byId.d).toBeDefined();                // new from another device
    expect(byId.e).toBeUndefined();              // deleted here after the cloud copy
    expect(r.toDelete.sort()).toEqual(['e', 'z']);
    expect(r.changed).toBe(true);
  });

  it('makes readable keys and forgives typos in them', () => {
    const k = makeSyncKey((n) => Uint8Array.from({ length: n }, (_, i) => i * 7));
    expect(k).toMatch(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){5}$/);
    expect(normalizeKey(' ab0o-il1 ')).toBe('AB00111');
  });
});

describe('syncNow between two devices', () => {
  /** In-memory copy of the worker's sync routes. */
  function fakeCloud() {
    let clock = 1000;
    const rows = new Map<string, { id: string; updated: number; synced: number; deleted: boolean; data: string | null }>();
    const photos = new Map<string, string>();
    const f = async (url: string, init: RequestInit = {}) => {
      const u = new URL(url);
      const body = init.body ? JSON.parse(String(init.body)) : null;
      const ok = (x: unknown) => new Response(JSON.stringify(x), { status: 200 });
      if (u.pathname === '/api/sync/items' && (init.method ?? 'GET') === 'GET') {
        const since = Number(u.searchParams.get('since'));
        const now = ++clock;
        return ok({ now, items: [...rows.values()].filter((r) => r.synced > since && r.synced <= now).sort((a, b) => a.synced - b.synced) });
      }
      if (u.pathname === '/api/sync/items') {
        for (const r of body.items) {
          const old = rows.get(r.id);
          if (!old || r.updated >= old.updated) rows.set(r.id, { id: r.id, updated: r.updated, synced: ++clock, deleted: !!r.deleted, data: r.deleted ? null : r.data });
        }
        return ok({ ok: true });
      }
      if (u.pathname === '/api/sync/photos/missing') return ok({ missing: body.hashes.filter((h: string) => !photos.has(h)) });
      if (u.pathname === '/api/sync/photo' && init.method === 'PUT') { photos.set(body.hash, body.data); return ok({ ok: true }); }
      if (u.pathname === '/api/sync/photo') return ok({ data: photos.get(u.searchParams.get('h')!) });
      return new Response('{}', { status: 404 });
    };
    return { f, rows, photos };
  }

  it('converges: new items, edits and deletions travel both ways, photos upload once', async () => {
    const { syncNow } = await import('../src/lib/sync');
    const cloud = fakeCloud();
    const deps = { key: 'ABCDEFGHJKMNPQRSTVWXYZ12', base: 'https://x.test', fetch: cloud.f as typeof fetch };

    // Phone adds two items.
    let phone = [item({ id: 'a', updatedAt: 10 }), item({ id: 'b', updatedAt: 10, photos: ['data:image/jpeg;base64,AAA'] })];
    const p1 = await syncNow(phone, {}, 0, deps);
    expect(p1.pushed).toBe(2);
    expect(cloud.photos.size).toBe(2); // AAA shared by both items, stored once

    // Laptop starts empty and receives both, photos restored.
    const l1 = await syncNow([], {}, 0, deps);
    let laptop = l1.items;
    expect(laptop.map((i) => i.id).sort()).toEqual(['a', 'b']);
    expect(laptop.find((i) => i.id === 'a')!.photos).toEqual(item().photos);

    // Laptop edits a, deletes b.
    laptop = laptop.filter((i) => i.id !== 'b').map((i) => ({ ...i, title: 'Modificato', updatedAt: 20 }));
    const l2 = await syncNow(laptop, { b: 21 }, l1.since, deps);
    expect(l2.syncedDeletes).toEqual(['b']);

    // Phone pulls the edit and the deletion.
    const p2 = await syncNow(phone, {}, p1.since, deps);
    phone = p2.items;
    expect(phone.map((i) => i.id)).toEqual(['a']);
    expect(phone[0].title).toBe('Modificato');
    expect(p2.pushed).toBe(0);
  });
});
