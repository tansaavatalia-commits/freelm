import { expect, login, openTest, register, test, time } from "./helpers";

test("riproduce il video autorizzato: play, salto, sigla, velocità, sottotitoli, tastiera", async ({ page }) => {
  await openTest(page);
  const player = page.getByTestId("player");
  await expect(player).toHaveAttribute("data-ready", "true");
  await player.getByRole("button", { name: "Riproduci" }).first().click();
  await expect.poll(() => time(page)).toBeGreaterThan(1);
  await page.keyboard.press("l");
  await expect(player.getByRole("button", { name: "Salta la sigla" })).toBeVisible();
  await player.getByRole("button", { name: "Salta la sigla" }).click();
  await expect.poll(() => time(page)).toBeGreaterThan(19.5);
  await player.getByRole("button", { name: "Impostazioni video" }).click();
  await player.getByLabel("Velocità").selectOption("1.5");
  expect(await page.locator("video").evaluate((v: HTMLVideoElement) => v.playbackRate)).toBe(1.5);
  await expect(player.getByLabel("Qualità").locator("option")).toHaveCount(4);
  await expect(player.getByLabel("Audio").locator("option")).toHaveCount(2);
  await player.getByLabel("Sottotitoli").selectOption({ label: "English" });
  await expect.poll(() => page.locator("video").evaluate((v: HTMLVideoElement) => [...v.textTracks].some((t) => t.mode === "showing" && (t.cues?.length ?? 0) > 0))).toBe(true);
  await page.keyboard.press("Escape");
  await page.keyboard.press("k");
  await expect.poll(() => page.locator("video").evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  expect(await page.locator("video").evaluate((v: HTMLVideoElement) => v.videoHeight)).toBeGreaterThan(200);
});

test("riprende da dove eri e tiene la cronologia", async ({ page }) => {
  await register(page);
  await openTest(page, 2);
  const url = page.url(), player = page.getByTestId("player");
  await player.getByRole("button", { name: "Riproduci" }).first().click();
  await expect.poll(() => time(page)).toBeGreaterThan(1.5);
  await player.getByLabel("Posizione nel video").fill("40");
  await expect.poll(() => time(page)).toBeGreaterThan(41);
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/progressi") && r.ok());
  await player.getByRole("button", { name: "Pausa" }).click();
  await saved;
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Continua a guardare" })).toBeVisible();
  await page.goto("/libreria?vista=cronologia");
  await expect(page.locator("main").getByRole("link", { name: /Frequenza|Prova tecnica/ }).first()).toBeVisible();
  await page.goto(url);
  await expect(player).toHaveAttribute("data-ready", "true");
  await player.getByRole("button", { name: "Riproduci" }).first().click();
  await expect.poll(() => time(page)).toBeGreaterThan(38);
});

test("l'episodio Premium resta chiuso a chi non è abbonato", async ({ page }) => {
  await page.goto("/anime/prova-tecnica");
  const href = await page.getByRole("link", { name: "Armonica" }).first().getAttribute("href");
  await page.goto(href!);
  await expect(page.getByTestId("player")).toHaveCount(0);
  await expect(page.locator("main").getByRole("link", { name: /Accedi/ }).first()).toBeVisible();
  await register(page, href!);
  await expect(page.getByTestId("player")).toHaveCount(0);
  await expect(page.locator("main").getByRole("link", { name: /Premium/ }).first()).toBeVisible();
  await page.context().clearCookies();
  await login(page, "admin@example.com", "prova-1234-admin", href!);
  await expect(page.getByTestId("player")).toBeVisible();
});

test("visione di gruppo: chi ospita comanda, l'ospite segue, la chat arriva", async ({ page, browser }) => {
  await register(page);
  await openTest(page);
  await page.getByRole("button", { name: "Guarda in gruppo" }).click();
  await page.waitForURL(/\/party\/[A-Z0-9]{8}/);
  const path = new URL(page.url()).pathname, ctx = await browser.newContext(), guest = await ctx.newPage();
  await register(guest, path);
  await expect(page.getByText("2 presenti")).toBeVisible();
  await expect(guest.getByTestId("player")).toHaveAttribute("data-ready", "true");
  await expect(guest.getByLabel("Posizione nel video")).toBeDisabled();
  await expect(page.getByTestId("player")).toHaveAttribute("data-ready", "true");
  await page.getByTestId("player").getByRole("button", { name: "Riproduci" }).first().click();
  await expect.poll(() => time(guest)).toBeGreaterThan(1);
  await page.getByLabel("Posizione nel video").fill("50");
  await expect.poll(() => time(guest)).toBeGreaterThan(50);
  expect(Math.abs((await time(page)) - (await time(guest)))).toBeLessThan(2.5);
  await guest.getByLabel("Messaggio").fill("Ci sono!");
  await guest.keyboard.press("Enter");
  await expect(page.getByText("Ci sono!")).toBeVisible();
  page.on("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Chiudi la stanza" }).click();
  await expect(guest.getByRole("heading", { name: "La stanza è chiusa" })).toBeVisible();
  await ctx.close();
});
