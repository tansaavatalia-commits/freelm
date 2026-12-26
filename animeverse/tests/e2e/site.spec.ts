import { expect, register, login, test } from "./helpers";

test("home con dati del database, in primo piano e sezioni", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  for (const h of ["Usciti in Giappone in questi giorni", "I titoli del momento", "I più popolari di sempre", "Dalla community"]) await expect(page.getByRole("heading", { name: h })).toBeVisible();
  await expect(page.getByRole("link", { name: /Serie ufficiale/ }).first()).toBeVisible();
});

test("ricerca con suggerimenti, filtri e scheda", async ({ page }) => {
  await page.goto("/catalogo");
  await page.getByRole("combobox", { name: "Cerca un anime" }).fill("solo lev");
  await page.getByRole("option", { name: /Solo Leveling di prova/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Solo Leveling di prova" })).toBeVisible();
  // Di base solo ciò che si può guardare; il resto si aggiunge con una casella e si trova sempre cercando il nome.
  await page.goto("/catalogo");
  const cards = page.locator("main a[href^='/anime/']");
  await expect(cards.filter({ hasText: "Serie ufficiale" }).first()).toBeVisible();
  await expect(cards.filter({ hasText: "Serie di prova" })).toHaveCount(0);
  await page.getByLabel("Mostra anche i titoli non ancora guardabili").check();
  await expect(page).toHaveURL(/tutti=1/);
  await expect(cards.filter({ hasText: "Serie di prova" }).first()).toBeVisible();
  await page.goto("/catalogo?q=serie di prova 7");
  await expect(cards.filter({ hasText: "Serie di prova 7" }).first()).toBeVisible();
  await page.goto("/catalogo?tutti=1");
  await page.getByLabel("Formato").selectOption("MOVIE");
  await expect(page).toHaveURL(/formato=MOVIE/);
  await expect(page.getByText("6 titoli")).toBeVisible();
  await page.getByLabel("Stato").selectOption("AIRING");
  await expect(page.getByText("1 titolo")).toBeVisible();
});

test("ricerca conversazionale senza AI", async ({ page }) => {
  await page.goto("/ai");
  await page.getByLabel("La tua richiesta").fill("Voglio un anime simile a Solo Leveling, con combattimenti e almeno 24 episodi");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/Partendo da Solo Leveling di prova/)).toBeVisible();
  await expect(page.locator("main section a[href^='/anime/']").first()).toBeVisible();
});

test("registrazione, libreria, voto, recensione, uscita e rientro", async ({ page }) => {
  const u = await register(page, "/anime/serie-di-prova-2");
  await page.getByLabel("Stato nella tua libreria").selectOption("PLANNED");
  await expect(page.getByLabel("Stato nella tua libreria")).toBeEnabled();
  await page.getByRole("button", { name: "Preferiti" }).click();
  await expect(page.getByRole("button", { name: "Preferito" })).toBeEnabled();
  await page.getByRole("button", { name: "Vota 8" }).click();
  await expect(page.getByText("Il tuo voto: 8 su 10")).toBeVisible();
  await page.goto("/libreria?vista=da-vedere");
  await expect(page.locator("main").getByRole("link", { name: /Serie di prova 2/ }).first()).toBeVisible();
  await page.context().clearCookies();
  await page.goto("/libreria");
  await expect(page).toHaveURL(/\/accedi\?next=/);
  await page.locator("main").getByLabel("Email").fill(u.email);
  await page.locator("main").getByLabel("Password", { exact: true }).fill("sbagliata-123");
  await page.locator("main button[type=submit]").click();
  await expect(page.getByText("Email o password non corretti.")).toBeVisible();
  await login(page, u.email, u.password, "/libreria");
});

test("commento e discussione", async ({ page }) => {
  await register(page, "/community/nuova");
  await page.getByLabel("Titolo", { exact: true }).fill("Il finale è giusto?");
  await page.locator("main textarea").first().fill("Secondo me sì, ma vorrei sentire altri pareri. <b>niente html</b>");
  await page.locator("main button[type=submit]").first().click();
  await page.waitForURL(/\/community\/\d+/);
  await expect(page.getByText("<b>niente html</b>")).toBeVisible();
  await page.locator("main textarea").first().fill("Rispondo da solo.");
  await page.getByRole("button", { name: /Pubblica|Commenta|Invia/ }).first().click();
  await expect(page.locator("main article, main li").getByText("Rispondo da solo.")).toBeVisible();
});

test("pagine private e amministrazione chiuse agli estranei", async ({ page }) => {
  for (const p of ["/libreria", "/notifiche", "/statistiche", "/impostazioni", "/admin", "/admin/ricavi"]) { await page.goto(p); await expect(page, p).toHaveURL(/\/accedi/); }
  await register(page, "/libreria");
  const r = await page.goto("/admin");
  expect(r!.status() === 404 || !page.url().includes("/admin")).toBe(true);
});

test("intestazioni di sicurezza e origine delle API", async ({ page, request }) => {
  const h = (await page.goto("/"))!.headers();
  expect(h["content-security-policy"]).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic';.*frame-ancestors 'none'/);
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-powered-by"]).toBeUndefined();
  expect((await request.post("/api/ai", { headers: { origin: "https://evil.example" }, data: { message: "ciao", history: [] } })).status()).toBe(403);
  expect((await request.get("/media/1.falso/prova-tecnica-1/master.m3u8")).status()).toBe(403);
  expect((await request.get("/pagina-che-non-esiste")).status()).toBe(404);
  expect((await request.post("/api/stripe", { data: "{}" })).status()).toBe(503);
});

test("SEO: titolo, dati strutturati, sitemap", async ({ page, request }) => {
  await page.goto("/anime/serie-di-prova-2");
  await expect(page).toHaveTitle(/Serie di prova 2/);
  const ld = JSON.parse((await page.locator("script[type='application/ld+json']").first().textContent())!);
  expect(ld["@type"]).toBe("TVSeries");
  expect(await page.locator("link[rel=canonical]").getAttribute("href")).toMatch(/\/anime\/serie-di-prova-2$/);
  expect(await (await request.get("/sitemap.xml")).text()).toContain("/anime/serie-di-prova-2");
  expect(await (await request.get("/robots.txt")).text()).toContain("Disallow: /admin");
});

test("PWA: manifest valido e pagina offline", async ({ page, context, request }) => {
  const m = await (await request.get("/manifest.webmanifest")).json();
  expect(m).toMatchObject({ display: "standalone", start_url: expect.stringMatching(/^\//) });
  for (const i of m.icons) expect((await request.get(i.src)).ok(), i.src).toBe(true);
  await page.goto("/");
  await page.evaluate(async () => { await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener("controllerchange", r, { once: true })); });
  await context.setOffline(true);
  await page.goto("/catalogo").catch(() => {});
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/offline|connessione/i);
  await context.setOffline(false);
});
