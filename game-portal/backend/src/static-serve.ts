/**
 * Serve file statici incorporati nel Worker (deploy "embedded").
 * Necessario dove il caricamento separato degli asset non è possibile; la logica è pura e testata.
 */

export interface EmbeddedFile {
  /** MIME type */
  type: string;
  /** contenuto in base64 */
  body: string;
}

export interface StaticBundle {
  files: Record<string, EmbeddedFile>;
  /** header per tutti i file ("/*") e per gli asset con hash ("/assets/*") */
  headers: { all: [string, string][]; assets: [string, string][] };
  /** "spa" = rotte sconosciute senza estensione servono index.html (200); "404" = errore 404 */
  notFound: "spa" | "404";
}

function decode(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Trova il file per un percorso URL: esatto, cartella/index.html, oppure percorso + ".html". */
export function resolvePath(files: Record<string, EmbeddedFile>, pathname: string): string | null {
  let p: string;
  try {
    p = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (p.includes("..") || p.includes("\0")) return null;
  const key = p.replace(/^\/+/, "");
  if (key === "" ) return files["index.html"] ? "index.html" : null;
  if (files[key]) return key;
  const trimmed = key.replace(/\/+$/, "");
  if (files[`${trimmed}/index.html`]) return `${trimmed}/index.html`;
  if (files[`${trimmed}.html`]) return `${trimmed}.html`;
  return null;
}

export function serveStatic(bundle: StaticBundle, request: Request): Response {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  const { pathname } = new URL(request.url);
  let key = resolvePath(bundle.files, pathname);
  let status = 200;
  if (!key) {
    const looksLikeFile = /\.[a-z0-9]+$/i.test(pathname);
    if (bundle.notFound === "spa" && !looksLikeFile && bundle.files["index.html"]) key = "index.html";
    else {
      status = 404;
      key = bundle.files["404.html"] ? "404.html" : null;
    }
  }
  const headers = new Headers(bundle.headers.all);
  if (pathname.startsWith("/assets/")) for (const [k, v] of bundle.headers.assets) headers.set(k, v);
  // Le pagine si riconvalidano sempre: dopo un deploy nessuno riceve HTML vecchio che punta ad asset non più esistenti.
  else headers.set("Cache-Control", "public, max-age=0, must-revalidate");
  if (!key) return new Response("Not Found", { status: 404, headers });
  const file = bundle.files[key] as EmbeddedFile;
  headers.set("Content-Type", file.type);
  return new Response(request.method === "HEAD" ? null : decode(file.body), { status, headers });
}

/** Legge le regole di un file _headers di Cloudflare ("/*" e "/assets/*"). */
export function parseHeadersFile(text: string): StaticBundle["headers"] {
  const out: StaticBundle["headers"] = { all: [], assets: [] };
  let current: [string, string][] | null = null;
  for (const raw of text.split("\n")) {
    if (raw.trim() === "" || raw.trim().startsWith("#")) continue;
    if (!/^\s/.test(raw)) {
      current = raw.trim() === "/*" ? out.all : raw.trim() === "/assets/*" ? out.assets : null;
      continue;
    }
    const i = raw.indexOf(":");
    if (current && i > 0) current.push([raw.slice(0, i).trim(), raw.slice(i + 1).trim()]);
  }
  return out;
}
