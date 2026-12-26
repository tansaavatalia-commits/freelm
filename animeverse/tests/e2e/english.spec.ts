import type { Page } from "@playwright/test";
import { expect, register, test } from "./helpers";

test.use({ locale: "en-US", timezoneId: "America/New_York" });

/** Parole italiane frequenti che in inglese non esistono: se compaiono, manca una traduzione. I titoli di prova sono in italiano. */
async function english(page: Page, path: string) {
  await page.goto(path);
  const rows = (await page.locator("body").innerText()).split("\n").filter((r) => !/Italiano|di prova|Blender|Guardalo ora|Tre corti/.test(r));
  expect(rows.filter((r) => /(?<!\p{L})(della|delle|degli|sono|questo|questa|gli|episodi|puoi|cerca|guarda|anche|perché|nessun[ao]?|ancora|titoli|accedi|con|di|il|che)(?!\p{L})/iu.test(r)), path).toEqual([]);
}

test("chi arriva dall'estero trova tutto in inglese e può passare all'italiano", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page).toHaveTitle(/watch anime online/i);
  for (const path of ["/", "/guarda", "/catalogo", "/catalogo?genere=azione&ordina=voto", "/guides", "/guides/gundam-where-to-start", "/calendario", "/community", "/ai", "/premium", "/pubblicita", "/richieste", "/accedi", "/registrati", "/recupera", "/legale/termini", "/legale/privacy", "/legale/fonti", "/legale/copyright"]) await english(page, path);
  await page.goto("/anime/serie-di-prova-5");
  await english(page, new URL(page.url()).pathname);
  await page.goto("/guarda");
  await page.locator("main a[href^='/guarda/']").first().click();
  await page.waitForURL(/\/guarda\/\d+/);
  await english(page, new URL(page.url()).pathname);
  await page.goto("/catalogo?formato=TV");
  await page.getByRole("link", { name: "Italiano" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "it");
  await expect(page).toHaveURL(/\/catalogo/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Catalogo");
  await page.getByRole("link", { name: "English" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Browse");
});

test("errori e conferme arrivano in inglese", async ({ page }) => {
  await page.goto("/accedi");
  await page.locator("main").getByLabel("Email").fill("nobody@example.com");
  await page.locator("main").getByLabel("Password", { exact: true }).fill("wrong-password-1");
  await page.locator("main button[type=submit]").click();
  await expect(page.getByText("Wrong email or password.")).toBeVisible();
  const r = await page.request.post("/api/ai", { data: { message: "" }, headers: { origin: new URL(page.url()).origin } });
  expect((await r.json()).error).toMatch(/Write what you're looking for|Invalid data/);
});

test("anche l'area personale è in inglese", async ({ page }) => {
  await register(page);
  await page.goto("/anime/serie-di-prova-5");
  await page.getByRole("button", { name: "Favourite" }).click();
  for (const path of ["/", "/libreria?vista=preferiti", "/libreria?vista=liste", "/libreria?vista=cronologia", "/statistiche", "/impostazioni", "/notifiche", "/community/nuova", "/anime/serie-di-prova-5"]) await english(page, path);
  await page.goto("/libreria?vista=preferiti");
  await expect(page.locator("main").getByRole("link", { name: /Serie di prova 5/ }).first()).toBeVisible();
});
