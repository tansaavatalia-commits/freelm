import { expect, login, openTest, test, time } from "./helpers";

const fits = async (page: import("@playwright/test").Page, path: string) => {
  await page.goto(path);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${path} esce dallo schermo`).toBeLessThanOrEqual(0);
  // un id ripetuto collega l'etichetta al campo sbagliato
  expect(await page.evaluate(() => { const ids = [...document.querySelectorAll("[id]")].map((e) => e.id); return ids.filter((x, i) => ids.indexOf(x) !== i); }), `${path} ha id ripetuti`).toEqual([]);
};
test("nessuna pagina pubblica esce dallo schermo", async ({ page }) => {
  for (const p of ["/", "/catalogo", "/calendario", "/community", "/ai", "/premium", "/pubblicita", "/richieste", "/anime/serie-di-prova-4", "/anime/prova-tecnica", "/accedi", "/registrati", "/recupera", "/legale/privacy", "/legale/termini", "/legale/copyright", "/legale/fonti", "/offline"]) await fits(page, p);
});
test("area personale e amministrazione", async ({ page }) => {
  await login(page, "admin@example.com", "prova-1234-admin");
  for (const p of ["/libreria", "/liste", "/notifiche", "/statistiche", "/impostazioni", "/u/capo", "/admin", "/admin/ricavi", "/admin/catalogo", "/admin/catalogo/1", "/admin/licenze", "/admin/home", "/admin/richieste", "/admin/moderazione", "/admin/copyright", "/admin/utenti", "/admin/impostazioni", "/admin/registro"]) await fits(page, p);
});
test("navigazione in basso, filtri e video col tocco", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation", { name: "Navigazione rapida" }).getByRole("link", { name: "Catalogo" }).tap();
  await expect(page).toHaveURL(/\/catalogo/);
  await openTest(page);
  await expect(page.getByTestId("player")).toHaveAttribute("data-ready", "true");
  await page.getByTestId("player").getByRole("button", { name: "Riproduci" }).first().tap();
  await expect.poll(() => time(page)).toBeGreaterThan(1);
});
