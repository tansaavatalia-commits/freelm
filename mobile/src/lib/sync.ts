/**
 * Cloud backup & sync client. Talks to the app's own Worker (/api/sync, D1).
 * The pure rules are in sync-core.ts; this file does the network round trip:
 *
 *   pull rows changed since last time → fetch photos it lacks → merge →
 *   upload photos the cloud lacks → push newer items and deletions.
 *
 * The sync key is the only credential: whoever has it sees the shop, so it is
 * random (24 chars) and shown only in Settings to link another device.
 */
import { appBaseUrl } from './ai';
import type { MarketStats } from './market';
import { decodeItem, encodeItem, isPhotoRef, makeSyncKey, mergeItems, normalizeKey, PHOTO_REF, type RemoteRow } from './sync-core';
import type { Item } from './types';

type FetchLike = typeof fetch;

export interface SyncDeps {
  key: string;
  base?: string | null;
  fetch?: FetchLike;
  /** Native: turn a file:// photo into a data URL for upload (web photos already are). */
  photoToData?: (uri: string) => Promise<string | null>;
}

export interface SyncOutcome {
  items: Item[];
  changed: boolean;
  since: number;
  pushed: number;
  pulled: number;
  /** Tombstones the cloud now knows (safe to forget locally). */
  syncedDeletes: string[];
}

export function newSyncKey(): string {
  const random = (n: number) => {
    const a = new Uint8Array(n);
    const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
    if (c?.getRandomValues) return c.getRandomValues(a);
    for (let i = 0; i < n; i++) a[i] = Math.floor(Math.random() * 256);
    return a;
  };
  return makeSyncKey(random);
}

export function formatKey(key: string): string {
  return normalizeKey(key).match(/.{1,4}/g)?.join('-') ?? '';
}

async function call<T>(deps: SyncDeps, path: string, init: RequestInit = {}): Promise<T> {
  const base = deps.base ?? appBaseUrl();
  if (!base) throw new Error('sincronizzazione non disponibile in questa versione');
  const res = await (deps.fetch ?? fetch)(`${base}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', 'x-rivendo-key': normalizeKey(deps.key), ...(init.headers ?? {}) },
  });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`risposta non valida dal cloud (${res.status})`);
  }
  if (!res.ok) throw new Error((body as { error?: { message?: string } })?.error?.message ?? `errore ${res.status}`);
  return body as T;
}

async function pool<T>(list: T[], size: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, list.length) }, async () => {
    while (i < list.length) await fn(list[i++]);
  }));
}

export async function syncNow(local: Item[], tombstones: Record<string, number>, since: number, deps: SyncDeps): Promise<SyncOutcome> {
  // 1. Pull.
  const pulled = await call<{ now: number; items: RemoteRow[] }>(deps, `/api/sync/items?since=${since}`);

  // 2. Photos: what we already have locally (by hash), then fetch the missing ones.
  const known = new Map<string, string>();
  for (const it of local) for (const p of encodeItem(it).photos) known.set(p.hash, p.data);
  const localById = new Map(local.map((i) => [i.id, i]));
  const needed = new Set<string>();
  for (const row of pulled.items) {
    if (row.deleted || !row.data) continue;
    if ((localById.get(row.id)?.updatedAt ?? -1) >= row.updated) continue;
    for (const p of (JSON.parse(row.data) as Item).photos) if (isPhotoRef(p) && !known.has(p.slice(PHOTO_REF.length))) needed.add(p.slice(PHOTO_REF.length));
  }
  await pool([...needed], 4, async (h) => {
    try {
      const r = await call<{ data: string }>(deps, `/api/sync/photo?h=${encodeURIComponent(h)}`);
      known.set(h, r.data);
    } catch {
      // a missing photo must not block the rest
    }
  });

  // 3. Merge.
  const merged = mergeItems(local, pulled.items, tombstones, (row) => decodeItem(row.data!, (h) => known.get(h)));

  // 4. Push newer items (photos first, only those the cloud lacks).
  const rows: { id: string; updated: number; deleted?: boolean; data?: string }[] = [];
  const photos = new Map<string, string>();
  for (const it of merged.toPush) {
    let item = it;
    if (deps.photoToData && it.photos.some((p) => !p.startsWith('data:') && !isPhotoRef(p))) {
      const converted = await Promise.all(it.photos.map(async (p) => (p.startsWith('data:') || isPhotoRef(p) ? p : (await deps.photoToData!(p)) ?? p)));
      item = { ...it, photos: converted.filter((p) => p.startsWith('data:') || isPhotoRef(p)) };
    }
    const enc = encodeItem(item);
    for (const p of enc.photos) photos.set(p.hash, p.data);
    rows.push({ id: it.id, updated: it.updatedAt, data: enc.data });
  }
  if (photos.size) {
    const { missing } = await call<{ missing: string[] }>(deps, '/api/sync/photos/missing', { method: 'POST', body: JSON.stringify({ hashes: [...photos.keys()] }) });
    await pool(missing, 3, async (h) => {
      await call(deps, '/api/sync/photo', { method: 'PUT', body: JSON.stringify({ hash: h, data: photos.get(h) }) });
    });
  }
  for (const id of merged.toDelete) rows.push({ id, updated: tombstones[id] ?? Date.now(), deleted: true });
  for (let i = 0; i < rows.length; i += 50) {
    await call(deps, '/api/sync/items', { method: 'PUT', body: JSON.stringify({ items: rows.slice(i, i + 50) }) });
  }

  return {
    items: merged.items,
    changed: merged.changed,
    // A small overlap: a write landing in the same instant as this pull is fetched next time (re-pulling is harmless).
    since: Math.max(0, pulled.now - 10_000),
    pushed: merged.toPush.length,
    pulled: pulled.items.length,
    syncedDeletes: merged.toDelete,
  };
}

export function getMeta<T>(deps: SyncDeps, key: 'settings' | 'memory' | 'inbox' | 'reports') {
  return call<{ updated: number; data: T | null }>(deps, `/api/sync/meta/${key}`);
}
export function putMeta(deps: SyncDeps, key: 'settings' | 'memory' | 'inbox' | 'reports', data: unknown) {
  return call(deps, `/api/sync/meta/${key}`, { method: 'PUT', body: JSON.stringify(data) });
}
export function deleteMeta(deps: SyncDeps, key: 'inbox') {
  return call(deps, `/api/sync/meta/${key}`, { method: 'DELETE' });
}
export function runCloudRoutine(deps: SyncDeps) {
  return call<{ answer: string; proposals: number }>(deps, '/api/autopilot/run', { method: 'POST' });
}

/** Live market prices (no key needed). */
export async function fetchMarket(query: string, f: FetchLike = fetch): Promise<MarketStats> {
  const base = appBaseUrl();
  if (!base) throw new Error('prezzi di mercato non disponibili in questa versione');
  const res = await f(`${base}/api/market?q=${encodeURIComponent(query)}`);
  if (!res.ok) throw new Error(`mercato non raggiungibile (${res.status})`);
  return res.json();
}

