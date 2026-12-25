import { expect, login, register, test } from "./helpers";

test("ricavi: partner affiliato, pulsante nella scheda, clic contato", async ({ page, browser }) => {
  await login(page, "admin@example.com", "prova-1234-admin", "/admin/ricavi");
  const box = page.locator("form").filter({ has: page.getByLabel("Link con il tuo codice") }).first();
  if (!(await box.isVisible())) await page.getByText("Aggiungi un partner").click();
  await box.getByLabel("Nome", { exact: true }).fill("Rete di prova");
  await box.getByLabel("Dominio (solo piattaforme)").fill("piattaforma.example");
  await box.getByLabel("Link con il tuo codice").fill("https://rete.example/c?mio=codice&u={url}");
  await box.getByRole("button", { name: "Salva" }).click();
  await expect(page.locator("main").getByText("Rete di prova").first()).toBeVisible();
  // la cache pubblica si svuota subito nel processo che salva
  const ctx = await browser.newContext(), guest = await ctx.newPage();
  await guest.goto("/anime/serie-di-prova-5");
  await expect(guest.getByText(/link affiliat/i).first()).toBeVisible();
  const link = guest.locator("a[href^='/vai/piattaforma/']").first();
  expect(await link.getAttribute("rel")).toContain("sponsored");
  const r = await guest.request.get((await link.getAttribute("href"))!, { maxRedirects: 0, headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/140 Safari/537.36" } });
  expect(r.headers().location).toBe(`https://rete.example/c?mio=codice&u=${encodeURIComponent("https://www.piattaforma.example/serie/5")}`);
  await ctx.close();
  await expect(async () => { await page.reload(); await expect(page.getByText("Clic affiliati, 30 giorni").locator("..")).toContainText(/[1-9]/, { timeout: 500 }); }).toPass();
});

test("catalogo: nuovo titolo, visibile solo se pubblicato", async ({ page, browser }) => {
  await login(page, "admin@example.com", "prova-1234-admin", "/admin/catalogo/nuovo");
  const title = `Titolo redazione ${Date.now()}`;
  await page.getByLabel("Titolo", { exact: true }).fill(title);
  await page.getByLabel("Anno").fill("2026");
  await page.getByLabel("Pubblicato").uncheck();
  await page.locator("main").getByRole("button", { name: "Salva" }).first().click();
  await page.waitForURL(/\/admin\/catalogo\/\d+/);
  const hidden = await (await browser.newContext()).newPage();
  await hidden.goto(`/catalogo?q=${encodeURIComponent(title)}`);
  await expect(hidden.locator("main a[href^='/anime/']")).toHaveCount(0);
  await page.getByLabel("Pubblicato").check();
  await page.locator("main").getByRole("button", { name: "Salva" }).first().click();
  await expect(page.getByText("Scheda salvata.")).toBeVisible();
  await page.goto(`/catalogo?q=${encodeURIComponent(title)}`);
  await expect(page.locator("main").getByRole("link", { name: new RegExp(title) }).first()).toBeVisible();
  await page.goto("/admin/registro");
  await expect(page.locator("main")).toContainText("capo");
});

test("moderazione: segnalazione, rimozione, scomparsa dal sito", async ({ page, browser }) => {
  const text = `Commento da rimuovere ${Date.now()}`, slug = "/anime/serie-di-prova-7";
  await register(page, slug);
  await page.locator("main textarea").last().fill(text);
  await page.locator("form").filter({ has: page.locator("textarea") }).last().getByRole("button").first().click();
  await expect(page.getByText(text)).toBeVisible();
  const ctx = await browser.newContext(), other = await ctx.newPage();
  await register(other, slug);
  await other.locator("li,article").filter({ hasText: text }).last().locator("summary", { hasText: "Segnala" }).click();
  const dialog = other.locator("li,article").filter({ hasText: text }).last();
  await dialog.getByLabel("Motivo").selectOption("SPAM");
  await dialog.getByRole("button", { name: "Invia segnalazione" }).click();
  await expect(other.getByText(/Grazie|ricevut/i).first()).toBeVisible();
  await ctx.close();
  await page.context().clearCookies();
  await login(page, "admin@example.com", "prova-1234-admin", "/admin/moderazione");
  const quote = page.locator("main blockquote", { hasText: text });
  page.once("dialog", (d) => void d.accept());
  await quote.locator("..").getByRole("button", { name: "Rimuovi" }).click();
  await expect(quote).toHaveCount(0);
  await expect(page.locator("main tr", { hasText: text }).getByRole("button", { name: "Ripristina" })).toBeVisible();
  await page.goto(slug);
  await expect(page.getByText(text)).toHaveCount(0);
});

test("sponsor: compare in home etichettato, il clic è contato, chi ha Premium non lo vede; un negozio può chiedere uno spazio", async ({ page, browser }) => {
  const title = `Fumetteria di prova ${Date.now()}`;
  await login(page, "admin@example.com", "prova-1234-admin", "/admin/ricavi");
  const box = page.locator("form").filter({ has: page.getByLabel("Spazio") }).first();
  await expect(page.getByText("Aggiungi uno sponsor")).toBeVisible();
  if (!(await box.isVisible())) await page.getByText("Aggiungi uno sponsor").click();
  await box.getByLabel("Nome", { exact: true }).fill("Fumetteria");
  await box.getByLabel("Titolo", { exact: true }).fill(title);
  await box.getByLabel("Indirizzo").fill("https://sponsor.example/offerta");
  await box.getByLabel("Testo").fill("Dieci per cento di sconto ai lettori.");
  await box.getByRole("button").last().click();
  await expect(page.locator("main tr", { hasText: title })).toBeVisible();
  const guest = await (await browser.newContext()).newPage();
  await guest.goto("/");
  const card = guest.locator("a[href^='/vai/sponsor/']", { hasText: title });
  await expect(card).toBeVisible();
  await expect(guest.getByText(/sponsor|pubblicità/i).first()).toBeVisible();
  expect(await card.getAttribute("rel")).toContain("sponsored");
  const r = await guest.request.get((await card.getAttribute("href"))!, { maxRedirects: 0 });
  expect(r.headers().location).toBe("https://sponsor.example/offerta");
  const vip = await (await browser.newContext()).newPage();
  await login(vip, "premium@example.com", "prova-1234-admin", "/");
  await expect(vip.locator("main").getByRole("heading").first()).toBeVisible();
  await expect(vip.locator("a[href^='/vai/sponsor/']")).toHaveCount(0);
  // Vendita degli spazi: prezzi pubblici, richiesta di un negozio e link di sostegno.
  await page.goto("/admin/ricavi");
  await page.getByLabel("Homepage, euro al mese").fill("120");
  await page.getByLabel("Link per il sostegno").fill("https://sostegno.example/animeverse");
  await page.getByRole("button", { name: "Salva prezzi e link" }).click();
  await expect(page.getByText("Salvato.")).toBeVisible();
  const shop = `Fumetteria ${Date.now()}`;
  await guest.goto("/pubblicita");
  await expect(guest.getByText("120 € al mese")).toBeVisible();
  await expect(guest.getByText("Prezzo su richiesta")).toBeVisible();
  await expect(guest.getByRole("link", { name: "Sostieni il progetto" })).toHaveAttribute("href", "https://sostegno.example/animeverse");
  await guest.getByLabel("Nome dell'attività").fill(shop);
  await guest.getByLabel("Email").fill("negozio@example.com");
  await guest.getByRole("button", { name: "Invia richiesta" }).click();
  await expect(guest.getByText("Richiesta ricevuta.")).toBeVisible();
  await page.goto("/admin/ricavi");
  const row = page.getByRole("listitem").filter({ hasText: shop });
  await row.getByRole("button", { name: "Segna come risposta" }).click();
  await expect(row.getByText("Risposto", { exact: true })).toBeVisible();
});

test("parametri anomali nell'indirizzo non rompono le pagine", async ({ page }) => {
  await login(page, "admin@example.com", "prova-1234-admin", "/admin");
  for (const u of ["/libreria?vista=constructor", "/admin/catalogo?filtro=constructor", "/admin/catalogo?q=%27%3Bdrop--&pagina=-4", "/catalogo?ordina=constructor&formato=__proto__&stato=toString&anno=abc&pagina=99999", "/catalogo?q=%25%27%22%3Cscript%3E", "/community?vista=constructor", "/calendario?settimana=zzz"])
    expect((await page.goto(u))!.status(), u).toBe(200);
});
