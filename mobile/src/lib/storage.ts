/**
 * Local-only persistence: everything stays on the phone (no server, no account).
 * Data → SQLite key-value store; API keys → iOS Keychain via SecureStore.
 */
import { Platform } from 'react-native';

interface KV {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

const webKV: KV = {
  async get(key) {
    return globalThis.localStorage?.getItem(key) ?? null;
  },
  async set(key, value) {
    try {
      globalThis.localStorage?.setItem(key, value);
    } catch {
      // Safari gives each site ~5 MB: tell the user instead of silently losing data.
      if (!quotaWarned) {
        quotaWarned = true;
        globalThis.alert?.('Memoria del browser piena: elimina qualche articolo venduto o usa l\'app in Expo Go.');
      }
    }
  },
};
let quotaWarned = false;

function nativeKV(): KV {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Storage = require('expo-sqlite/kv-store').default;
  return {
    get: (key) => Storage.getItemAsync(key),
    set: (key, value) => Storage.setItemAsync(key, value),
  };
}

function nativeSecure(): KV {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const SecureStore = require('expo-secure-store');
  return {
    get: (key) => SecureStore.getItemAsync(key),
    set: (key, value) => SecureStore.setItemAsync(key, value),
  };
}

export const kv: KV = Platform.OS === 'web' ? webKV : nativeKV();
export const secure: KV = Platform.OS === 'web' ? webKV : nativeSecure();

export async function loadJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await kv.get(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function saveJson(key: string, value: unknown): Promise<void> {
  return kv.set(key, JSON.stringify(value));
}
