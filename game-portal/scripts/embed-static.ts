// Incorpora una cartella di build in un modulo TypeScript servito dal Worker (deploy "embedded").
// Uso: node scripts/embed-static.ts --dist DIR --out FILE --not-found spa|404
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative } from "node:path";

const arg = (n: string) => {
  const i = process.argv.indexOf(n);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const dist = arg("--dist");
const out = arg("--out");
const notFound = arg("--not-found") ?? "spa";
if (!dist || !out || !["spa", "404"].includes(notFound)) {
  console.error("Uso: node scripts/embed-static.ts --dist DIR --out FILE --not-found spa|404");
  process.exit(2);
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml; charset=utf-8",
  ".woff2": "font/woff2",
};

const files: Record<string, { type: string; body: string }> = {};
let headersText = "";
let bytes = 0;
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) { walk(full); continue; }
    const rel = relative(dist, full).split("\\").join("/");
    if (rel === "_headers") { headersText = readFileSync(full, "utf8"); continue; }
    if (rel === "_redirects" || rel.endsWith(".map")) continue;
    const type = TYPES[extname(name).toLowerCase()];
    if (!type) throw new Error(`tipo di file non previsto: ${rel}`);
    const buf = readFileSync(full);
    bytes += buf.length;
    files[rel] = { type, body: buf.toString("base64") };
  }
};
walk(dist);
if (!headersText) throw new Error(`manca ${dist}/_headers: esegui prima la build`);

const src = `// GENERATO da scripts/embed-static.ts — non modificare.
import { parseHeadersFile, type StaticBundle } from "../static-serve";
export const BUNDLE: StaticBundle = {
  files: ${JSON.stringify(files)},
  headers: parseHeadersFile(${JSON.stringify(headersText)}),
  notFound: ${JSON.stringify(notFound)},
};
`;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, src);
console.log(`Incorporati ${Object.keys(files).length} file (${(bytes / 1024).toFixed(1)} KiB) in ${out}`);
