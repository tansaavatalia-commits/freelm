// Controllo dei video ufficiali con oEmbed, il servizio pubblico di YouTube per l'incorporamento.
import { youtubeUrl } from "@/lib/youtube";

export type OEmbed = { state: "ok"; title: string; channel: string } | { state: "gone" | "blocked" | "unknown" };
/** gone = rimosso o privato, blocked = il titolare non consente l'incorporamento, unknown = YouTube non ha risposto. */
export async function oembed(id: string): Promise<OEmbed> {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(youtubeUrl(id))}`, { signal: AbortSignal.timeout(10_000) });
      if (r.ok) { const d = (await r.json()) as { title?: string; author_url?: string }; return { state: "ok", title: d.title ?? "", channel: d.author_url ?? "" }; }
      if (r.status === 401 || r.status === 403) return { state: "blocked" };
      if (r.status === 400 || r.status === 404) return { state: "gone" };
    } catch { /* rete: si riprova */ }
    await new Promise((ok) => setTimeout(ok, 500 * 2 ** i));
  }
  return { state: "unknown" };
}
export const sameChannel = (a: string, b: string) => a.toLowerCase().replace(/\/$/, "") === b.toLowerCase().replace(/\/$/, "");
