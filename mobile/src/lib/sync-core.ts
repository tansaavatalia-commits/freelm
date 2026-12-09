/**
 * Cloud backup & sync — pure core (merge rules, photo addressing), unit-tested.
 *
 * Model: every device holds the full shop; the cloud (D1 behind the app's Worker)
 * holds one row per item plus content-addressed photos. Last write wins per item
 * (`updatedAt`); deletions travel as tombstones so a deleted item does not come back.
 */
import type { Item } from './types';

export interface RemoteRow {
  id: string;
  updated: number;
  deleted: boolean;
  /** Item JSON with photos replaced by `h:<hash>` refs (absent when deleted). */
  data?: string;
}

/** FNV-1a 64-bit (as two 32-bit halves) + length: fast, sync, no crypto needed. */
export function hashString(s: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return h1.toString(36) + h2.toString(36) + s.length.toString(36);
}

export const PHOTO_REF = 'h:';
export const isPhotoRef = (p: string) => p.startsWith(PHOTO_REF);

/** Item → cloud JSON: photos (data URLs) become refs; returns the photos to upload. */
export function encodeItem(item: Item): { data: string; photos: { hash: string; data: string }[] } {
  const photos: { hash: string; data: string }[] = [];
  const refs = item.photos.map((p) => {
    if (isPhotoRef(p)) return p;
    if (!p.startsWith('data:')) return p; // not uploadable as-is (native file): caller converts first
    const hash = hashString(p);
    photos.push({ hash, data: p });
    return PHOTO_REF + hash;
  });
  return { data: JSON.stringify({ ...item, photos: refs }), photos };
}

/** Cloud JSON → item; refs are resolved through `photo(hash)` (unknown ones are dropped). */
export function decodeItem(data: string, photo: (hash: string) => string | undefined): Item {
  const item = JSON.parse(data) as Item;
  return {
    ...item,
    photos: item.photos.map((p) => (isPhotoRef(p) ? photo(p.slice(PHOTO_REF.length)) : p)).filter((p): p is string => !!p),
  };
}

export interface MergeResult {
  items: Item[];
  /** Local items newer than the cloud (to push). */
  toPush: Item[];
  /** Ids deleted locally that the cloud still has (to push as tombstones). */
  toDelete: string[];
  changed: boolean;
}

/**
 * Merge the cloud rows into the local list. `tombstones` are local deletions
 * (id → time). `decode` turns a row into an item (photos resolved).
 */
export function mergeItems(
  local: Item[],
  remote: RemoteRow[],
  tombstones: Record<string, number>,
  decode: (row: RemoteRow) => Item,
): MergeResult {
  const byId = new Map(local.map((i) => [i.id, i]));
  const seen = new Set<string>();
  let changed = false;
  const toDelete: string[] = [];
  for (const row of remote) {
    seen.add(row.id);
    const mine = byId.get(row.id);
    const deletedAt = tombstones[row.id];
    if (row.deleted) {
      if (mine && mine.updatedAt <= row.updated) {
        byId.delete(row.id);
        changed = true;
      }
      continue;
    }
    if (deletedAt !== undefined && deletedAt >= row.updated) {
      toDelete.push(row.id);
      continue;
    }
    if (!mine || row.updated > mine.updatedAt) {
      byId.set(row.id, decode(row));
      changed = true;
    }
  }
  const remoteUpdated = new Map(remote.map((r) => [r.id, r.updated]));
  const items = [...byId.values()].sort((a, b) => b.createdAt - a.createdAt);
  const toPush = items.filter((i) => !seen.has(i.id) || i.updatedAt > (remoteUpdated.get(i.id) ?? 0));
  const remoteDeleted = new Set(remote.filter((r) => r.deleted).map((r) => r.id));
  for (const id of Object.keys(tombstones)) if (!remoteDeleted.has(id) && !toDelete.includes(id)) toDelete.push(id);
  return { items, toPush, toDelete, changed };
}

/** Readable linking code from random bytes: 24 chars of Crockford base32 in groups. */
export function makeSyncKey(random: (n: number) => Uint8Array): string {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  const bytes = random(24);
  let out = '';
  for (let i = 0; i < 24; i++) out += alphabet[bytes[i] % 32];
  return out.match(/.{4}/g)!.join('-');
}

export const normalizeKey = (k: string) => k.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
