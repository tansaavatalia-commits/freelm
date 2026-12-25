const store = new Map<string, { at: number; value: Promise<unknown> }>();
/** Cache breve in memoria per dati pubblici, uguali per tutti. Gli errori non restano in cache. */
export function memo<T>(key: string, seconds: number, fn: () => Promise<T>): Promise<T> {
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < seconds * 1000) return hit.value as Promise<T>;
  const value = fn();
  store.set(key, { at: Date.now(), value });
  value.catch(() => store.delete(key));
  return value;
}
export const forget = () => store.clear();
