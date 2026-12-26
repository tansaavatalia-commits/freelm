import { headers } from "next/headers";
import { getTr } from "@/i18n/server";
import { env } from "./env";
import { withSystem } from "./db";
import { AppError, publicError } from "./errors";

export async function clientIp(): Promise<string> {
  if (!env().TRUST_PROXY) return "diretto";
  const h = await headers();
  return h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "ignoto";
}
/** Paese per il controllo licenze: solo da un proxy fidato, mai da ciò che dichiara l'utente. */
/** Lingua principale del browser, per proporre la versione giusta a chi non ha un account. */
export async function browserLang(): Promise<string> { return /^\s*([a-z]{2})\b/i.exec((await headers()).get("accept-language") ?? "")?.[1]?.toLowerCase() ?? "en"; }
export async function clientCountry(): Promise<string> {
  if (!env().TRUST_PROXY) return env().DEFAULT_COUNTRY;
  const h = await headers();
  const c = (h.get("cf-ipcountry") ?? h.get("x-vercel-ip-country") ?? "").toUpperCase();
  return /^[A-Z]{2}$/.test(c) ? c : env().DEFAULT_COUNTRY;
}
export async function rateLimit(key: string, max: number, seconds: number): Promise<void> {
  const row = await withSystem((tx) => tx.one<{ ok: boolean }>("select app.hit($1,$2,$3) as ok", [key, max, seconds]));
  if (!row?.ok) throw new AppError("Troppe richieste ravvicinate. Aspetta un momento e riprova.", 429);
}
/** Limite per indirizzo. Senza un proxy fidato l'indirizzo non è noto: resta un tetto generale più alto, così pochi utenti non bloccano tutti. */
export async function limitByIp(key: string, max: number, seconds: number): Promise<void> {
  await rateLimit(`${key}:${await clientIp()}`, env().TRUST_PROXY ? max : max * 50, seconds);
}
/** CSRF per le route JSON: SameSite=Lax + verifica dell'origine. */
export function assertSameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const allowed = [new URL(env().APP_URL).host, req.headers.get("host")];
  if (!origin || !URL.canParse(origin) || !allowed.includes(new URL(origin).host)) throw new AppError("Origine non consentita.", 403);
}
export const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "private, no-store" } });
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try { return await fn(); } catch (e) { const p = publicError(e); return json({ error: (await getTr())(p.message) }, p.status); }
}
/** Conteggi aggregati per giorno: nessun IP, cookie o id utente. */
export const track = (metric: string, key = "") =>
  withSystem((tx) => tx.run("select app.track($1,$2)", [metric, key])).catch((e) => console.error("[analytics]", e.message));
