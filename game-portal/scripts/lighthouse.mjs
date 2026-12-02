// Audit Lighthouse (Apache-2.0) delle pagine principali, profilo mobile (rete e CPU rallentate).
// Fallisce se un punteggio è sotto la soglia. Prerequisito: portale su WEB (vedi scripts/e2e.sh).
// Uso: CHROME_PATH=/percorso/chrome node scripts/lighthouse.mjs
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import * as chromeLauncher from "chrome-launcher";
import lighthouse from "lighthouse";

const WEB = process.env.WEB ?? "http://127.0.0.1:8787";
const PAGES = ["/", "/play/klondike", "/play/sudoku", "/c/logic"];
const MIN = { performance: 90, accessibility: 95, "best-practices": 90, seo: 90 };
const outDir = join(import.meta.dirname, "..", "docs", "lighthouse");
mkdirSync(outDir, { recursive: true });

const chrome = await chromeLauncher.launch({ chromeFlags: ["--headless=new", "--no-sandbox", "--disable-gpu"] });
const rows = [];
let failed = false;
try {
  for (const path of PAGES) {
    const r = await lighthouse(`${WEB}${path}`, { port: chrome.port, output: "json", logLevel: "error" }, undefined);
    const cats = r.lhr.categories;
    const scores = Object.fromEntries(Object.keys(MIN).map((k) => [k, Math.round((cats[k]?.score ?? 0) * 100)]));
    const bad = Object.entries(MIN).filter(([k, v]) => scores[k] < v).map(([k, v]) => `${k} ${scores[k]} < ${v}`);
    const lcp = r.lhr.audits["largest-contentful-paint"]?.displayValue ?? "?";
    const tbt = r.lhr.audits["total-blocking-time"]?.displayValue ?? "?";
    rows.push({ path, ...scores, lcp, tbt, bad });
    if (bad.length) failed = true;
  }
} finally {
  await chrome.kill();
}

const md = [
  `# Lighthouse — ${new Date().toISOString().slice(0, 10)} (profilo mobile)`,
  "",
  "| Pagina | Performance | Accessibilità | Best practice | SEO | LCP | TBT |",
  "|---|---:|---:|---:|---:|---:|---:|",
  ...rows.map((r) => `| ${r.path} | ${r.performance} | ${r.accessibility} | ${r["best-practices"]} | ${r.seo} | ${r.lcp} | ${r.tbt} |`),
  "",
  `Soglie: ${Object.entries(MIN).map(([k, v]) => `${k} ≥ ${v}`).join(", ")}. Misura in locale: indicativa, non sostituisce i dati reali.`,
  "",
].join("\n");
writeFileSync(join(outDir, "REPORT.md"), md);
console.log(md);
for (const r of rows) if (r.bad.length) console.error(`SOTTO SOGLIA ${r.path}: ${r.bad.join(", ")}`);
process.exit(failed ? 1 : 0);
