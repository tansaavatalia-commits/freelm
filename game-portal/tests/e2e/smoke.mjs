// Test end-to-end in un browser reale (Chromium via Playwright preinstallato).
// Prerequisiti: API su :8787 (wrangler dev --local), giochi su :5174, portale su :4173.
// Uso: ADMIN_TOKEN=... node tests/e2e/smoke.mjs
import { createRequire } from "node:module";
import { strict as assert } from "node:assert";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const AXE_PATH = require.resolve("axe-core/axe.min.js");

/** Esegue axe-core (WCAG 2.2 A/AA) in una pagina o frame; restituisce le violazioni gravi/critiche. */
async function axeViolations(target) {
  await target.addScriptTag({ path: AXE_PATH });
  const res = await target.evaluate(async () =>
    // @ts-expect-error axe è iniettato a runtime da addScriptTag
    window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } }),
  );
  return res.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.length} elementi — ${v.nodes[0]?.target?.join(" ")}`);
}
const WEB = process.env.WEB ?? "http://127.0.0.1:8787";
const API = process.env.API ?? "http://127.0.0.1:8787";
const TOKEN = process.env.ADMIN_TOKEN ?? "";
const GAMES_ORIGIN = process.env.GAMES_ORIGIN ?? "http://localhost:5174";
// READONLY=1: solo controlli che non scrivono dati né richiedono l'admin (uso sul sito pubblico).
const READONLY = process.env.READONLY === "1";
if (!READONLY) assert.ok(TOKEN.length >= 32, "ADMIN_TOKEN mancante");

const results = [];
async function step(name, fn, { writes = false } = {}) {
  if (writes && READONLY) {
    results.push(["SKIP", `${name} (READONLY)`]);
    return;
  }
  try {
    await fn();
    results.push(["PASS", name]);
  } catch (e) {
    results.push(["FAIL", name, e.message.split("\n").slice(0, 30).join("\n")]);
  }
}
const adminFetch = (path, init = {}) =>
  fetch(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json", ...init.headers } });
const sessions = async (slug) => {
  const day = new Date().toISOString().slice(0, 10);
  const { rows } = await (await adminFetch(`/admin-api/stats/daily?from=${day}&to=${day}`)).json();
  return rows.filter((r) => r.slug === slug).reduce((n, r) => n + r.sessions, 0);
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });

await step("home: mostra i 6 giochi", async () => {
  await page.goto(WEB);
  await page.getByRole("heading", { level: 1 }).waitFor();
  const cards = await page.locator(".card").count();
  assert.equal(cards, 6);
});

await step("pagina gioco: il gioco invia 'ready' e il portale lo accetta", async () => {
  await page.goto(`${WEB}/play/mines`);
  const iframe = page.locator('iframe[title="Mines game"]');
  await iframe.waitFor();
  assert.equal(await iframe.getAttribute("sandbox"), "allow-scripts allow-same-origin");
  await page.locator(".player-overlay").waitFor({ state: "detached", timeout: 10000 });
});

await step("il gioco funziona dentro l'iframe", async () => {
  const frame = page.frameLocator('iframe[title="Mines game"]');
  await frame.locator("#board button").nth(40).click();
  const opened = await frame.locator("#board button.open").count();
  assert.ok(opened > 1, `celle aperte: ${opened}`);
});

await step("isolamento: il gioco non può leggere DOM o cookie del portale", async () => {
  const f = page.frames().find((x) => x.url().startsWith(GAMES_ORIGIN));
  assert.ok(f, "frame del gioco non trovato");
  const blocked = await f.evaluate(() => {
    try { void window.parent.document.cookie; return false; } catch { return true; }
  });
  assert.equal(blocked, true);
  const nav = await f.evaluate(() => {
    try { window.top.location.href = "https://example.com"; return "navigated"; } catch { return "blocked"; }
  });
  assert.equal(nav, "blocked");
  // Il browser registra in console il blocco della navigazione: è l'esito atteso di questo test.
  await page.waitForTimeout(200);
  for (let i = errors.length - 1; i >= 0; i--) if (errors[i].includes("Unsafe attempt to initiate navigation")) errors.splice(i, 1);
  assert.equal(page.url().startsWith(WEB), true, "il portale non deve essere stato navigato via");
});

await step("evento 'complete' dal gioco registrato in D1 (aggregato)", async () => {
  const before = await sessions("mines");
  const f = page.frames().find((x) => x.url().startsWith(GAMES_ORIGIN));
  await f.evaluate(() => window.parent.postMessage({ protocol: "tabluo/1", type: "complete", won: true, seconds: 42 }, "*"));
  let after = before;
  for (let i = 0; i < 20 && after === before; i++) { await page.waitForTimeout(150); after = await sessions("mines"); }
  assert.equal(after, before + 1);
}, { writes: true });

await step("messaggi falsificati dalla pagina stessa vengono ignorati", async () => {
  const before = await sessions("mines");
  await page.evaluate(() => window.postMessage({ protocol: "tabluo/1", type: "complete", won: true, seconds: 1 }, "*"));
  await page.waitForTimeout(800);
  assert.equal(await sessions("mines"), before);
}, { writes: true });

await step("kill switch: gioco sospeso non viene caricato", async () => {
  const r = await adminFetch("/admin-api/games/sudoku/suspend", { method: "POST", body: JSON.stringify({ reason: "E2E test" }) });
  assert.equal(r.status, 200);
  await page.goto(`${WEB}/play/sudoku`);
  await page.getByRole("alert").waitFor();
  assert.equal(await page.locator("iframe").count(), 0);
  const back = await adminFetch("/admin-api/games/sudoku/restore", { method: "POST" });
  assert.equal(back.status, 200);
  await page.reload();
  await page.locator('iframe[title="Sudoku game"]').waitFor();
}, { writes: true });

await step("sudoku e nonogram si caricano e rispondono", async () => {
  for (const slug of ["sudoku", "nonogram"]) {
    await page.goto(`${WEB}/play/${slug}`);
    await page.locator(".player-overlay").waitFor({ state: "detached", timeout: 10000 });
  }
  const frame = page.frameLocator('iframe[title="Nonogram game"]');
  await frame.locator("#board td button").first().click();
  assert.equal(await frame.locator("#board td button.fill").count(), 1);
});

await step("klondike: pesca dal mazzo, seleziona e annulla", async () => {
  await page.goto(`${WEB}/play/klondike`);
  await page.locator(".player-overlay").waitFor({ state: "detached", timeout: 10000 });
  const f = page.frameLocator('iframe[title="Klondike Solitaire game"]');
  await f.locator("#stock").click();
  assert.equal(await f.locator("#waste .card").count(), 1);
  assert.equal(await f.locator("#moves").textContent(), "1 moves");
  await f.locator("#undo").click();
  assert.equal(await f.locator("#waste .card").count(), 0);
  await f.locator("#tableau .col").nth(6).locator(".card:not(.down)").click();
  assert.equal(await f.locator(".card.sel").count(), 1);
});

await step("freecell: seleziona una carta e la sposta in una cella libera", async () => {
  await page.goto(`${WEB}/play/freecell`);
  await page.locator(".player-overlay").waitFor({ state: "detached", timeout: 10000 });
  const f = page.frameLocator('iframe[title="FreeCell game"]');
  const last = f.locator("#tableau .col").first().locator(".card").last();
  await last.click();
  assert.equal(await f.locator(".card.sel").count(), 1);
  await f.locator(".cell").first().click();
  // La carta è finita nella cella (o, se era un Asso/Due, in fondazione con la mossa automatica).
  const placed = (await f.locator(".cell .card").count()) + (await f.locator(".foundation .card").count());
  assert.ok(placed >= 1, "nessuna carta spostata");
  const moves = Number.parseInt((await f.locator("#moves").textContent()) ?? "0", 10);
  assert.ok(moves >= 1, `mosse: ${moves}`);
});

await step("spider: distribuisce dal mazzo e seleziona una carta", async () => {
  await page.goto(`${WEB}/play/spider`);
  await page.locator(".player-overlay").waitFor({ state: "detached", timeout: 10000 });
  const f = page.frameLocator('iframe[title="Spider Solitaire game"]');
  assert.equal(await f.locator("#deals").textContent(), "5");
  await f.locator("#deal").click();
  assert.equal(await f.locator("#deals").textContent(), "4");
  await f.locator("#tableau .col").first().locator(".card:not(.down)").last().click();
  assert.equal(await f.locator(".card.sel").count(), 1);
});

await step("visite: conteggio aggregato per pagina e provenienza", async () => {
  const day = new Date().toISOString().slice(0, 10);
  const stats = async () => (await (await adminFetch(`/admin-api/stats/pageviews?from=${day}&to=${day}`)).json()).rows;
  const before = (await stats()).filter((r) => r.path === "/play/spider" && r.source === "search").reduce((n, r) => n + r.views, 0);
  const r = await fetch(`${WEB}/api/v1/pv`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: "/play/spider?x=1", ref: "www.google.com" }) });
  assert.equal(r.status, 204);
  const after = (await stats()).filter((x) => x.path === "/play/spider" && x.source === "search").reduce((n, x) => n + x.views, 0);
  assert.equal(after, before + 1);
}, { writes: true });

await step("preferiti salvati localmente e mostrati", async () => {
  await page.goto(`${WEB}/play/nonogram`);
  await page.getByRole("button", { name: "☆ Save" }).click();
  await page.goto(`${WEB}/favorites`);
  assert.equal(await page.locator(".card").count(), 1);
});

await step("ricerca dal campo nell'header", async () => {
  await page.goto(WEB);
  await page.getByPlaceholder("Search games").fill("sudoku");
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/search\?q=sudoku/);
  await page.getByRole("status").filter({ hasText: "for “sudoku”" }).waitFor();
  assert.equal(await page.locator(".card").count(), 1);
});

await step("mobile: nessuno scroll orizzontale (home e gioco)", async () => {
  const m = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  const p = await m.newPage();
  for (const path of ["/", "/play/mines", "/play/sudoku"]) {
    await p.goto(`${WEB}${path}`);
    await p.waitForTimeout(400);
    const over = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(over <= 0, `${path}: overflow ${over}px`);
  }
  // Anche dentro l'iframe: nessun gioco deve sbordare dallo schermo del telefono.
  for (const slug of ["mines", "sudoku", "nonogram", "klondike", "freecell", "spider"]) {
    await p.goto(`${WEB}/play/${slug}`);
    await p.locator(".player-overlay").waitFor({ state: "detached", timeout: 10000 });
    const frame = p.frames().find((x) => x.url().includes(`/${slug}/`));
    assert.ok(frame, `${slug}: frame non trovato`);
    const inner = await frame.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(inner <= 0, `${slug}: il gioco sborda di ${inner}px`);
  }
  await m.close();
});

await step("accessibilità (axe-core, WCAG 2.2 AA): portale e giochi senza violazioni gravi", async () => {
  // axe-core viene iniettato come script inline, che la nostra CSP (giustamente) blocca:
  // l'analisi usa un contesto separato che ignora la CSP solo per lo strumento di test.
  const a11yCtx = await browser.newContext({ bypassCSP: true, viewport: { width: 1280, height: 900 } });
  const page = await a11yCtx.newPage();
  const found = [];
  for (const path of ["/", "/search?q=sudoku", "/favorites", "/privacy"]) {
    await page.goto(`${WEB}${path}`);
    await page.getByRole("heading", { level: 1 }).waitFor();
    found.push(...(await axeViolations(page)).map((v) => `${path}: ${v}`));
  }
  for (const slug of ["mines", "sudoku", "nonogram", "klondike", "freecell", "spider"]) {
    await page.goto(`${WEB}/play/${slug}`);
    await page.locator(".player-overlay").waitFor({ state: "detached", timeout: 10000 });
    found.push(...(await axeViolations(page)).map((v) => `/play/${slug}: ${v}`));
    const frame = page.frames().find((x) => x.url().includes(`/${slug}/`));
    found.push(...(await axeViolations(frame)).map((v) => `gioco ${slug}: ${v}`));
  }
  await a11yCtx.close();
  assert.deepEqual(found, []);
});

await step("SEO: pagine statiche con titolo, canonical e dati strutturati; sitemap e robots", async () => {
  const html = await (await fetch(`${WEB}/play/klondike`)).text();
  assert.match(html, /<title>Klondike Solitaire — play free online — Tabluo<\/title>/);
  assert.match(html, /<link rel="canonical" href="[^"]+\/play\/klondike" \/>/);
  assert.match(html, /"@type":"VideoGame"/);
  assert.match(html, /<h1>Klondike Solitaire<\/h1>/, "contenuto leggibile senza JavaScript");
  const sitemap = await (await fetch(`${WEB}/sitemap.xml`)).text();
  for (const s of ["mines", "sudoku", "nonogram", "klondike", "freecell", "spider"]) assert.ok(sitemap.includes(`/play/${s}<`), `sitemap senza ${s}`);
  const robots = await (await fetch(`${WEB}/robots.txt`)).text();
  if (robots.includes("Disallow: /\n") && !robots.includes("Disallow: /api/")) {
    // Beta non indicizzata (NOINDEX=1): blocco totale + meta robots su ogni pagina.
    assert.match(html, /<meta name="robots" content="noindex, nofollow" \/>/);
  } else {
    assert.match(robots, /Disallow: \/admin-api\//);
  }
});

await step("area di amministrazione chiusa senza credenziali", async () => {
  const r = await fetch(`${WEB}/admin-api/audit`);
  assert.ok(r.status === 401 || r.status === 503, `stato ${r.status}`);
});

await step("header di sicurezza applicati: CSP del portale e dei giochi", async () => {
  const portal = await fetch(`${WEB}/`);
  const csp = portal.headers.get("content-security-policy") ?? "";
  assert.ok(csp.includes(`frame-src ${GAMES_ORIGIN}`), `CSP: ${csp}`);
  assert.match(csp, /frame-ancestors 'none'/);
  const game = await fetch(`${GAMES_ORIGIN}/mines/index.html`);
  assert.ok((game.headers.get("content-security-policy") ?? "").includes(new URL(WEB).origin), "frame-ancestors senza il portale");
  assert.match(game.headers.get("content-security-policy") ?? "", /connect-src 'none'/);
  assert.equal(game.headers.get("access-control-allow-origin"), "*", "CORS necessario ai giochi con origine null");
});

await step("nessun errore JavaScript nella console", async () => {
  if (errors.length) console.error(errors.join("\n"));
  assert.deepEqual(errors, []);
});

await browser.close();
for (const r of results) console.log(r.join("  "));
const failed = results.filter((r) => r[0] === "FAIL").length;
const skipped = results.filter((r) => r[0] === "SKIP").length;
console.log(`\n${results.length - failed - skipped}/${results.length - skipped} passati${skipped ? ` (${skipped} saltati in READONLY)` : ""}`);
process.exit(failed ? 1 : 0);
