// Indirizzi del sito usati in build (header di sicurezza, SEO).
// In sviluppo valgono i default locali; con DEPLOY=1 devono essere impostati esplicitamente,
// così un deploy non può partire con indirizzi segnaposto (giochi bloccati dalla CSP).

export interface SiteConfig {
  /** Origin pubblico del portale, es. https://tabluo.com */
  siteUrl: string;
  /** Origin pubblico dei giochi, es. https://play.tabluo.com */
  gamesOrigin: string;
  /** Origin autorizzati a incorporare i giochi (frame-ancestors). */
  portalOrigins: string[];
  /** true = pagine non indicizzabili (beta privata). */
  noindex: boolean;
  /** Codici pubblici di verifica dei motori di ricerca (meta tag), se impostati. */
  verification: { google?: string; bing?: string };
}

const VERIFICATION_RE = /^[A-Za-z0-9_-]{8,100}$/;
const verificationCode = (name: string, value: string | undefined): string | undefined => {
  if (!value) return undefined;
  if (!VERIFICATION_RE.test(value)) throw new Error(`${name} non valido: deve essere il solo valore content="..." fornito dal motore di ricerca`);
  return value;
};

const origin = (name: string, value: string): string => {
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    throw new Error(`${name} non è un URL valido: ${value}`);
  }
  if (u.pathname !== "/" || u.search || u.hash) throw new Error(`${name} deve essere solo un origin (senza percorso): ${value}`);
  return u.origin;
};

export function siteConfig(env: NodeJS.ProcessEnv = process.env): SiteConfig {
  const deploy = env.DEPLOY === "1";
  if (deploy) {
    for (const k of ["SITE_URL", "GAMES_ORIGIN"]) {
      if (!env[k]) throw new Error(`DEPLOY=1 richiede ${k}`);
    }
  }
  const siteUrl = origin("SITE_URL", env.SITE_URL ?? "http://127.0.0.1:8787");
  const gamesOrigin = origin("GAMES_ORIGIN", env.GAMES_ORIGIN ?? env.VITE_GAMES_ORIGIN ?? "http://localhost:5174");
  if (deploy && (!siteUrl.startsWith("https://") || !gamesOrigin.startsWith("https://")))
    throw new Error("In deploy SITE_URL e GAMES_ORIGIN devono usare https");
  if (siteUrl === gamesOrigin) throw new Error("Portale e giochi devono avere origin diversi (isolamento)");
  const portalOrigins = deploy ? [siteUrl] : [siteUrl, "http://localhost:8787", "http://127.0.0.1:8787", "http://localhost:5173"];
  return {
    siteUrl,
    gamesOrigin,
    portalOrigins: [...new Set(portalOrigins)],
    noindex: env.NOINDEX === "1",
    verification: {
      google: verificationCode("GOOGLE_SITE_VERIFICATION", env.GOOGLE_SITE_VERIFICATION),
      bing: verificationCode("BING_SITE_VERIFICATION", env.BING_SITE_VERIFICATION),
    },
  };
}

export function portalHeaders(c: SiteConfig): string {
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self'",
    `frame-src ${c.gamesOrigin}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
  const lines = [
    "/*",
    `  Content-Security-Policy: ${csp}`,
    "  X-Content-Type-Options: nosniff",
    "  Referrer-Policy: strict-origin-when-cross-origin",
    "  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "  Cross-Origin-Opener-Policy: same-origin",
  ];
  if (c.siteUrl.startsWith("https://")) lines.push("  Strict-Transport-Security: max-age=31536000; includeSubDomains");
  if (c.noindex) lines.push("  X-Robots-Tag: noindex, nofollow");
  lines.push("/assets/*", "  Cache-Control: public, max-age=31536000, immutable");
  return `${lines.join("\n")}\n`;
}

export function gamesHeaders(c: SiteConfig): string {
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "connect-src 'none'",
    `frame-ancestors ${c.portalOrigins.join(" ")}`,
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
  ].join("; ");
  return [
    "/*",
    `  Content-Security-Policy: ${csp}`,
    "  X-Content-Type-Options: nosniff",
    "  Referrer-Policy: no-referrer",
    "  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "  Cross-Origin-Resource-Policy: cross-origin",
    // I giochi nel sandbox più stretto (origine "null") caricano i moduli JS in modalità CORS:
    // i file sono pubblici e senza credenziali, quindi l'accesso da qualunque origine è sicuro.
    "  Access-Control-Allow-Origin: *",
    "  X-Robots-Tag: noindex",
    "/assets/*",
    "  Cache-Control: public, max-age=31536000, immutable",
    "",
  ].join("\n");
}
