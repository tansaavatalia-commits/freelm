import { LANG_COOKIE } from "@/i18n/server";
import { env } from "@/server/env";
import { localPath } from "@/lib/text";

/** Salva la lingua scelta e riporta alla pagina di partenza. */
export function GET(req: Request) {
  const q = new URL(req.url).searchParams, lang = q.get("a") === "it" ? "it" : "en", secure = env().APP_URL.startsWith("https") ? "; Secure" : "";
  return new Response(null, { status: 303, headers: { location: localPath(q.get("next")), "set-cookie": `${LANG_COOKIE}=${lang}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`, "cache-control": "no-store" } });
}
