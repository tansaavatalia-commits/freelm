import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { Platform } from 'react-native';

import { appBaseUrl, DEFAULT_PROVIDERS, setAppBaseUrl } from './ai';
import { isPlatformId, PLATFORM_IDS } from './platforms';
import { deletePhotos, toBase64 } from './photos';
import { loadJson, saveJson, secure } from './storage';
import { formatKey, newSyncKey, putMeta, syncNow, type SyncDeps } from './sync';
import { normalizeKey } from './sync-core';
import type { Item, Settings } from './types';

const ITEMS_KEY = 'rivendo.items.v1';
const SETTINGS_KEY = 'rivendo.settings.v1';
const keyName = (id: string) => `rivendo_key_${id}`;
const SYNC_KEY = 'rivendo_sync_key';
const SINCE_KEY = 'rivendo.sync.since.v1';
const TOMB_KEY = 'rivendo.sync.tombstones.v1';

export interface SyncState {
  status: 'off' | 'idle' | 'syncing' | 'error';
  key?: string;
  last?: number;
  error?: string;
}

export const DEFAULT_SETTINGS: Settings = {
  providers: DEFAULT_PROVIDERS,
  platforms: PLATFORM_IDS,
  feeMarkup: true,
  autoPublish: true,
  listingLanguage: 'es',
  vintedCountry: 'es',
  agentAutonomy: 'ask',
  cloudAutopilot: true,
  cloudUrl: '',
  signature: 'Envío en 24/48 h, bien embalado. ¡Cualquier duda, escríbeme!',
  staleDays: 30,
};

interface StoreValue {
  ready: boolean;
  items: Item[];
  settings: Settings;
  getItem(id: string): Item | undefined;
  saveItem(item: Item): void;
  deleteItem(id: string): void;
  updateSettings(patch: Partial<Settings>): void;
  sync: SyncState;
  syncNow(): Promise<void>;
  /** Join the shop of another device (its key replaces this one; both shops merge). */
  linkDevice(code: string): Promise<void>;
  syncDeps(): SyncDeps | null;
}

const StoreContext = createContext<StoreValue | null>(null);

/** Remove listings for marketplaces this version no longer knows. */
function sanitizeItem(item: Item): Item {
  const listings: Item['listings'] = {};
  for (const [id, l] of Object.entries(item.listings ?? {})) if (isPlatformId(id)) listings[id] = l;
  const soldOn = item.soldOn && isPlatformId(item.soldOn) ? item.soldOn : undefined;
  return { ...item, listings, soldOn, status: item.status === 'venduto' && !soldOn ? 'in_vendita' : item.status };
}

export function newId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const loaded = useRef(false);
  const [sync, setSync] = useState<SyncState>({ status: 'off' });
  const itemsRef = useRef<Item[]>([]);
  const tombRef = useRef<Record<string, number>>({});
  const sinceRef = useRef(0);
  const keyRef = useRef<string | null>(null);
  const busy = useRef(false);
  const again = useRef(false);
  const fromSync = useRef(false);
  useEffect(() => { itemsRef.current = items; }, [items]);

  useEffect(() => {
    (async () => {
      const [storedItems, storedSettings] = await Promise.all([
        loadJson<Item[]>(ITEMS_KEY, []),
        loadJson<Partial<Settings>>(SETTINGS_KEY, {}),
      ]);
      const merged: Settings = { ...DEFAULT_SETTINGS, ...storedSettings };
      // Drop marketplaces that are no longer supported (e.g. after moving country).
      merged.platforms = merged.platforms.filter(isPlatformId);
      if (!merged.platforms.length) merged.platforms = DEFAULT_SETTINGS.platforms;
      // Providers: keep stored order/models, add new defaults, read keys from the Keychain.
      const byId = new Map((storedSettings.providers ?? []).map((p) => [p.id, p]));
      const providers = [
        ...(storedSettings.providers ?? []),
        ...DEFAULT_PROVIDERS.filter((p) => !byId.has(p.id)),
      ];
      merged.providers = await Promise.all(
        providers.map(async (p) => ({ ...p, apiKey: (await secure.get(keyName(p.id))) ?? '' })),
      );
      setItems(storedItems.map(sanitizeItem));
      itemsRef.current = storedItems.map(sanitizeItem);
      setAppBaseUrl(merged.cloudUrl);
      setSettings(merged);
      tombRef.current = await loadJson<Record<string, number>>(TOMB_KEY, {});
      sinceRef.current = await loadJson<number>(SINCE_KEY, 0);
      loaded.current = true;
      setReady(true);
    })();
  }, []);

  // Automatic cloud backup: a random key is created on first launch, no account needed.
  // Starts as soon as the app knows where the cloud is (built in, web origin, or Settings).
  useEffect(() => {
    if (!ready) return;
    setAppBaseUrl(settings.cloudUrl);
    if (!appBaseUrl() || keyRef.current) return;
    (async () => {
      let key = await secure.get(SYNC_KEY);
      if (!key) {
        key = newSyncKey();
        await secure.set(SYNC_KEY, key);
      }
      keyRef.current = key;
      setSync({ status: 'idle', key: formatKey(key) });
      runSync();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, settings.cloudUrl]);

  const syncDeps = useCallback((): SyncDeps | null => {
    if (!keyRef.current) return null;
    return {
      key: keyRef.current,
      photoToData: Platform.OS === 'web' ? undefined : async (uri) => {
        const [b64] = await toBase64([uri], 1000, 0.7);
        return b64 ? `data:image/jpeg;base64,${b64}` : null;
      },
    };
  }, []);

  const runSync = useCallback(async () => {
    const deps = syncDeps();
    if (!deps) return;
    if (busy.current) { again.current = true; return; }
    busy.current = true;
    setSync((s) => ({ ...s, status: 'syncing' }));
    try {
      const snapshot = new Set(itemsRef.current.map((i) => i.id));
      const out = await syncNow(itemsRef.current, tombRef.current, sinceRef.current, deps);
      if (out.changed) {
        // Keep edits made while the sync was running.
        fromSync.current = true;
        setItems((prev) => {
          const map = new Map(out.items.map((i) => [i.id, i]));
          for (const p of prev) {
            const o = map.get(p.id);
            if ((o && p.updatedAt > o.updatedAt) || (!o && !snapshot.has(p.id))) map.set(p.id, p);
          }
          return [...map.values()].sort((a, b) => b.createdAt - a.createdAt);
        });
      }
      for (const id of out.syncedDeletes) delete tombRef.current[id];
      saveJson(TOMB_KEY, tombRef.current);
      sinceRef.current = out.since;
      saveJson(SINCE_KEY, out.since);
      setSync((s) => ({ ...s, status: 'idle', last: Date.now(), error: undefined }));
    } catch (e) {
      setSync((s) => ({ ...s, status: 'error', error: e instanceof Error ? e.message : String(e) }));
    } finally {
      busy.current = false;
      if (again.current) { again.current = false; setTimeout(runSync, 500); }
    }
  }, [syncDeps]);

  // Push local changes a few seconds after they happen, and pull every 2 minutes.
  useEffect(() => {
    if (!loaded.current || !keyRef.current) return;
    if (fromSync.current) { fromSync.current = false; return; }
    const t = setTimeout(runSync, 4000);
    return () => clearTimeout(t);
  }, [items, runSync]);
  useEffect(() => {
    const t = setInterval(runSync, 120_000);
    return () => clearInterval(t);
  }, [runSync]);

  const linkDevice = useCallback(async (code: string) => {
    const key = normalizeKey(code);
    if (key.length !== 24) throw new Error('Il codice ha 24 caratteri (es. ABCD-EFGH-…).');
    await secure.set(SYNC_KEY, key);
    keyRef.current = key;
    sinceRef.current = 0;
    saveJson(SINCE_KEY, 0);
    setSync({ status: 'idle', key: formatKey(key) });
    await runSync();
  }, [runSync]);

  useEffect(() => {
    if (loaded.current) saveJson(ITEMS_KEY, items);
  }, [items]);

  useEffect(() => {
    if (!loaded.current) return;
    // Never write API keys into the plain data store.
    saveJson(SETTINGS_KEY, { ...settings, providers: settings.providers.map((p) => ({ ...p, apiKey: '' })) });
    for (const p of settings.providers) secure.set(keyName(p.id), p.apiKey);
    // The cloud agents need the shop settings (never the API keys).
    const deps = syncDeps();
    if (!deps) return;
    const t = setTimeout(() => {
      const { providers: _p, ...shareable } = settings;
      putMeta(deps, 'settings', shareable).catch(() => {});
    }, 3000);
    return () => clearTimeout(t);
  }, [settings, syncDeps, sync.key]);

  const getItem = useCallback((id: string) => items.find((i) => i.id === id), [items]);

  const saveItem = useCallback((item: Item) => {
    setItems((prev) => {
      const idx = prev.findIndex((i) => i.id === item.id);
      if (idx < 0) return [item, ...prev];
      const next = prev.slice();
      next[idx] = item;
      return next;
    });
  }, []);

  const deleteItem = useCallback((id: string) => {
    setItems((prev) => {
      const item = prev.find((i) => i.id === id);
      if (item) deletePhotos(item.photos);
      tombRef.current = { ...tombRef.current, [id]: Date.now() };
      saveJson(TOMB_KEY, tombRef.current);
      return prev.filter((i) => i.id !== id);
    });
  }, []);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const value = useMemo(
    () => ({ ready, items, settings, getItem, saveItem, deleteItem, updateSettings, sync, syncNow: runSync, linkDevice, syncDeps }),
    [ready, items, settings, getItem, saveItem, deleteItem, updateSettings, sync, runSync, linkDevice, syncDeps],
  );
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore outside StoreProvider');
  return ctx;
}
