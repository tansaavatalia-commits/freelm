import { NextResponse, type NextRequest } from "next/server";

const media = ["https://*.mux.com", "https://*.cloudflarestream.com", ...(process.env.MEDIA_HOSTS ?? "").split(",").map((h) => h.trim()).filter(Boolean).map((h) => `https://${h}`)].join(" ");
const images = (process.env.IMAGE_HOSTS ?? "").split(",").map((h) => h.trim()).filter(Boolean).map((h) => `https://${h}`).join(" ");
const ads = process.env.ADSENSE_CLIENT ? " https:" : ""; // gli annunci arrivano da molti domini di Google e degli inserzionisti
const dev = process.env.NODE_ENV === "development";

/** CSP con nonce per richiesta: solo gli script emessi da noi vengono eseguiti. */
export function proxy(req: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = [
    "default-src 'self'", `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev || ads ? " 'unsafe-eval'" : ""}`, "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${images}${ads}`, "font-src 'self'", `connect-src 'self' ${media}${ads}${dev ? " ws:" : ""}`, `media-src 'self' blob: data: ${media}`, "worker-src 'self' blob:",
    `frame-src https://www.youtube-nocookie.com${ads}`, "object-src 'none'", "base-uri 'self'", "form-action 'self' https://checkout.stripe.com https://billing.stripe.com", "frame-ancestors 'none'",
    ...(process.env.APP_URL?.startsWith("https") ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce); headers.set("content-security-policy", csp); headers.set("x-path", req.nextUrl.pathname);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("content-security-policy", csp);
  res.headers.set("x-content-type-options", "nosniff");
  res.headers.set("referrer-policy", "strict-origin-when-cross-origin");
  res.headers.set("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=()");
  if (process.env.APP_URL?.startsWith("https")) res.headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");
  return res;
}
export const config = { matcher: [{ source: "/((?!_next/static|_next/image|art/|media/|uploads/|icons/|sw.js|favicon.ico).*)", missing: [{ type: "header", key: "next-router-prefetch" }] }] };
