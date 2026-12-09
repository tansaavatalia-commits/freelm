import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { DEFAULT_PROVIDERS } from './ai';
import { isPlatformId, PLATFORM_IDS } from './platforms';
import { deletePhotos } from './photos';
import { loadJson, saveJson, secure } from './storage';
import type { Item, Settings } from './types';

const ITEMS_KEY = 'rivendo.items.v1';
const SETTINGS_KEY = 'rivendo.settings.v1';
const keyName = (id: string) => `rivendo_key_${id}`;

export const DEFAULT_SETTINGS: Settings = {
  providers: DEFAULT_PROVIDERS,
  platforms: PLATFORM_IDS,
  feeMarkup: true,
  autoPublish: true,
  listingLanguage: 'es',
  vintedCountry: 'es',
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
      setSettings(merged);
      loaded.current = true;
      setReady(true);
    })();
  }, []);

  useEffect(() => {
    if (loaded.current) saveJson(ITEMS_KEY, items);
  }, [items]);

  useEffect(() => {
    if (!loaded.current) return;
    // Never write API keys into the plain data store.
    saveJson(SETTINGS_KEY, { ...settings, providers: settings.providers.map((p) => ({ ...p, apiKey: '' })) });
    for (const p of settings.providers) secure.set(keyName(p.id), p.apiKey);
  }, [settings]);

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
      return prev.filter((i) => i.id !== id);
    });
  }, []);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const value = useMemo(
    () => ({ ready, items, settings, getItem, saveItem, deleteItem, updateSettings }),
    [ready, items, settings, getItem, saveItem, deleteItem, updateSettings],
  );
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore outside StoreProvider');
  return ctx;
}
