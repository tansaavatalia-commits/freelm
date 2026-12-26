import { expect, test as base, type Page } from "@playwright/test";

/** Ogni pagina aperta nei test non deve produrre errori in console (compresi i blocchi CSP). */
export const test = base.extend<{ clean: void }>({
  clean: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on("console", (m) => { if (m.type() === "error" && !/status of (401|403|404|409|410|429|503)|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push(m.text()); });
    page.on("pageerror", (e) => errors.push(e.message));
    await use();
    expect(errors).toEqual([]);
  }, { auto: true }],
});
export { expect };

let n = 0;
export async function register(page: Page, next = "/libreria") {
  const name = `u${Date.now().toString(36)}${process.pid % 1000}${++n}`.slice(0, 20);
  await page.goto(`/registrati?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Email").fill(`${name}@example.com`);
  await page.getByLabel(/^(Nome utente|Username)$/).fill(name);
  await page.getByLabel("Password", { exact: true }).fill("prova-1234-xyz");
  for (const c of await page.locator("main input[type=checkbox]").all()) await c.check();
  await page.locator("main button[type=submit]").click();
  await page.waitForURL((u) => u.pathname + u.search === next);
  return { name, email: `${name}@example.com`, password: "prova-1234-xyz" };
}
export async function login(page: Page, email: string, password: string, next = "/") {
  await page.goto(`/accedi?next=${encodeURIComponent(next)}`);
  await page.locator("main").getByLabel("Email").fill(email);
  await page.locator("main").getByLabel("Password", { exact: true }).fill(password);
  await page.locator("main button[type=submit]").click();
  await page.waitForURL((u) => u.pathname === next);
}
export const time = (page: Page) => page.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime);
export async function openTest(page: Page, episode = 1) {
  await page.goto("/anime/prova-tecnica");
  await page.getByRole("link", { name: ["Segnale", "Frequenza", "Armonica"][episode - 1]! }).first().click();
  await page.waitForURL(/\/guarda\/\d+/);
}
