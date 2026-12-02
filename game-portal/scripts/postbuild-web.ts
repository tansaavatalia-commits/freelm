// Post-build del portale: header di sicurezza, una pagina HTML per ogni rotta pubblica
// (titolo, descrizione, canonical, Open Graph, dati strutturati schema.org, contenuto
// leggibile anche senza JavaScript), sitemap.xml e robots.txt.
// Uso: node scripts/postbuild-web.ts [--dist DIR] [--today YYYY-MM-DD]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { CatalogEntry } from "../shared/src/index.ts";
import { portalHeaders, siteConfig } from "./site-config.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (n: string) => {
  const i = process.argv.indexOf(n);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const dist = arg("--dist") ?? join(root, "frontend/dist");
const today = arg("--today") ?? new Date().toISOString().slice(0, 10);
const cfg = siteConfig();
const catalog = JSON.parse(readFileSync(join(root, "frontend/src/generated/catalog.json"), "utf8")) as CatalogEntry[];
const shell = readFileSync(join(dist, "index.html"), "utf8");

const CATEGORY_LABELS: Record<string, string> = {
  cards: "Card games", puzzle: "Puzzles", logic: "Logic", board: "Board games", words: "Word games",
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** JSON sicuro dentro <script>: impedisce la chiusura prematura del tag. */
const jsonLd = (o: unknown) => JSON.stringify(o).replace(/</g, "\\u003c");

interface Page { path: string; file: string; title: string; description: string; body: string; ld?: unknown; }

function render(p: Page): string {
  const url = `${cfg.siteUrl}${p.path}`;
  const head = [
    `<title>${esc(p.title)}</title>`,
    `<meta name="description" content="${esc(p.description)}" />`,
    `<link rel="canonical" href="${esc(url)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="Tabluo" />`,
    `<meta property="og:title" content="${esc(p.title)}" />`,
    `<meta property="og:description" content="${esc(p.description)}" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    `<meta name="twitter:card" content="summary" />`,
    cfg.noindex ? `<meta name="robots" content="noindex, nofollow" />` : "",
    cfg.verification.google ? `<meta name="google-site-verification" content="${esc(cfg.verification.google)}" />` : "",
    cfg.verification.bing ? `<meta name="msvalidate.01" content="${esc(cfg.verification.bing)}" />` : "",
    p.ld ? `<script type="application/ld+json">${jsonLd(p.ld)}</script>` : "",
  ].filter(Boolean).join("\n    ");
  const html = shell
    .replace(/<title>[\s\S]*?<\/title>/, "")
    .replace(/\s*<meta name="description"[^>]*>/, "")
    .replace("</head>", `    ${head}\n  </head>`)
    .replace('<div id="root"></div>', `<div id="root">${p.body}</div>`);
  if (!html.includes(p.body)) throw new Error(`segnaposto #root non trovato per ${p.path}`);
  return html;
}

const gameList = (games: CatalogEntry[]) =>
  `<ul>${games.map((g) => `<li><a href="/play/${esc(g.slug)}">${esc(g.title)}</a> — ${esc(g.description)}</li>`).join("")}</ul>`;

const pages: Page[] = [
  {
    path: "/",
    file: "index.html",
    title: "Tabluo — Classic games, calmly done",
    description: "Play classic card, puzzle and logic games free in your browser. No downloads, no sign-up, no tracking cookies.",
    body: `<main><h1>Classic games, calmly done.</h1><p>Cards, puzzles and logic games that load in a blink.</p>${gameList(catalog)}</main>`,
    ld: { "@context": "https://schema.org", "@type": "WebSite", name: "Tabluo", url: `${cfg.siteUrl}/`,
      potentialAction: { "@type": "SearchAction", target: `${cfg.siteUrl}/search?q={search_term_string}`, "query-input": "required name=search_term_string" } },
  },
  ...catalog.map((g): Page => ({
    path: `/play/${g.slug}`,
    file: `play/${g.slug}.html`,
    title: `${g.title} — play free online — Tabluo`,
    description: g.description,
    body: `<main><h1>${esc(g.title)}</h1><p>${esc(g.description)}</p><p><a href="/c/${esc(g.category)}">${esc(CATEGORY_LABELS[g.category] ?? g.category)}</a></p></main>`,
    ld: { "@context": "https://schema.org", "@type": "VideoGame", name: g.title, description: g.description,
      url: `${cfg.siteUrl}/play/${g.slug}`, genre: CATEGORY_LABELS[g.category] ?? g.category, gamePlatform: "Web browser",
      applicationCategory: "Game", operatingSystem: "Any", isAccessibleForFree: true, inLanguage: "en",
      publisher: { "@type": "Organization", name: "Tabluo" } },
  })),
  ...[...new Set(catalog.map((g) => g.category))].map((c): Page => {
    const label = CATEGORY_LABELS[c] ?? c;
    const games = catalog.filter((g) => g.category === c);
    return { path: `/c/${c}`, file: `c/${c}.html`, title: `${label} — free online — Tabluo`,
      description: `${label} you can play free in your browser on Tabluo: ${games.map((g) => g.title).join(", ")}.`,
      body: `<main><h1>${esc(label)}</h1>${gameList(games)}</main>` };
  }),
  { path: "/about", file: "about.html", title: "About — Tabluo", description: "Tabluo is an independent home for classic card, puzzle and logic games.", body: "<main><h1>About Tabluo</h1></main>" },
  { path: "/advertise", file: "advertise.html", title: "Advertise — Tabluo", description: "Clearly labelled, non-intrusive placements and sponsorships on Tabluo.", body: "<main><h1>Advertise on Tabluo</h1></main>" },
  { path: "/privacy", file: "privacy.html", title: "Privacy — Tabluo", description: "How Tabluo handles data: no tracking cookies, aggregate statistics only.", body: "<main><h1>Privacy</h1></main>" },
  { path: "/terms", file: "terms.html", title: "Terms — Tabluo", description: "Terms of use of Tabluo.", body: "<main><h1>Terms of use</h1></main>" },
];

for (const p of pages) {
  const out = join(dist, p.file);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, render(p));
}

const indexable = pages.filter((p) => !["/privacy", "/terms"].includes(p.path));
writeFileSync(
  join(dist, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${indexable
    .map((p) => `  <url><loc>${esc(cfg.siteUrl + p.path)}</loc><lastmod>${today}</lastmod></url>`)
    .join("\n")}\n</urlset>\n`,
);
writeFileSync(
  join(dist, "robots.txt"),
  cfg.noindex
    ? "User-agent: *\nDisallow: /\n"
    : `User-agent: *\nDisallow: /api/\nDisallow: /admin-api/\nDisallow: /r/\n\nSitemap: ${cfg.siteUrl}/sitemap.xml\n`,
);
writeFileSync(join(dist, "_headers"), portalHeaders(cfg));
// IndexNow (Bing, Yandex, ...): la chiave è pubblica per design e va servita come file di testo.
const indexNowKey = readFileSync(join(root, "scripts/indexnow-key.txt"), "utf8").trim();
if (!/^[a-f0-9]{32}$/.test(indexNowKey)) throw new Error("scripts/indexnow-key.txt non valido");
writeFileSync(join(dist, `${indexNowKey}.txt`), `${indexNowKey}\n`);
console.log(`SEO: ${pages.length} pagine, sitemap con ${indexable.length} URL — ${cfg.siteUrl}${cfg.noindex ? " (noindex)" : ""}`);
