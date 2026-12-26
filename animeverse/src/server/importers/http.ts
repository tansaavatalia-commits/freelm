const UA = "AnimenitroxCatalogImporter/0.1";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function getJson<T>(url: string, init: RequestInit = {}, tries = 4): Promise<T | null> {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { ...init, headers: { "user-agent": UA, accept: "application/json", ...init.headers }, signal: AbortSignal.timeout(60_000) });
      if (r.status === 404) return null;
      if (r.ok) return (await r.json()) as T;
      if (i >= tries || (r.status < 500 && r.status !== 429)) throw new Error(`HTTP ${r.status} da ${new URL(url).host}`);
      await wait(Math.min(Number(r.headers.get("retry-after")) || 2 ** i, 60) * 1000);
    } catch (e) {
      if (i >= tries || (e as Error).message.startsWith("HTTP")) throw e;
      await wait(2 ** i * 1000);
    }
  }
}
/** Esegue `fn` su tutti gli elementi rispettando un ritmo massimo di avvio. */
export async function paced<T>(items: T[], perSecond: number, fn: (x: T) => Promise<void>) {
  const running: Promise<void>[] = [];
  for (const x of items) { running.push(fn(x)); await wait(1000 / perSecond); }
  await Promise.all(running);
}
export const chunk = <T>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
