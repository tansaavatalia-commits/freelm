import { expect, test, type Page } from "@playwright/test";
import { login } from "./helpers";

/** YouTube simulato: registra come viene creato il player e lascia guidare tempo, stato ed errori dal test. */
const fake = `window.__yt={t:0,d:1420,s:-1,made:[],paused:0};window.YT={Player:class{constructor(el,o){const f=document.createElement("iframe");f.title="YouTube";el.replaceWith(f);this.f=f;window.__yt.made.push(JSON.parse(JSON.stringify({host:o.host,videoId:o.videoId,...o.playerVars})));window.__yt.t=o.playerVars.start||0;window.__yt.ev=(n,d)=>o.events[n]({data:d});setTimeout(()=>o.events.onReady({}),20)}getCurrentTime(){return window.__yt.t}getDuration(){return window.__yt.d}getPlayerState(){return window.__yt.s}pauseVideo(){window.__yt.paused++;window.__yt.s=2}seekTo(t){window.__yt.t=t}destroy(){this.f.remove()}}};window.onYouTubeIframeAPIReady&&window.onYouTubeIframeAPIReady();`;
const mock = async (page: Page) => {
  const outside: string[] = [];
  await page.route(/youtube|ytimg|googlevideo/, (r) => { if (new URL(r.request().url()).hostname === "localhost") return r.fulfill({ status: 404 }); outside.push(r.request().url()); return r.request().url().includes("iframe_api") ? r.fulfill({ contentType: "text/javascript", body: fake }) : r.abort(); });
  return outside;
};
type W = { __yt: { t: number; s: number; d: number; paused: number; made: Record<string, unknown>[]; ev: (n: string, d: number) => void } };
const play = (page: Page, from: number, sec: number) => page.evaluate(([f, n]) => { const y = (window as unknown as W).__yt; y.t = f!; y.s = 1; y.ev("onStateChange", 1); let i = 0; const h = setInterval(() => { y.t += 1; if (++i >= n!) clearInterval(h); }, 1000); }, [from, sec]);
const made = (page: Page) => page.evaluate(() => (window as unknown as Partial<W>).__yt?.made.at(-1));
const open = async (page: Page) => { await page.goto("/guarda?vista=doppiati"); await page.getByRole("link", { name: "Guarda Serie ufficiale" }).click(); await page.waitForURL(/\/guarda\/\d+/); };

test("dalla home al video senza account: YouTube si contatta solo dopo il play", async ({ page }) => {
  const outside = await mock(page);
  await page.goto("/");
  const rail = page.locator("section", { has: page.getByRole("heading", { name: "In italiano: doppiati e sottotitolati" }) });
  await expect(rail.getByText("Dub ITA")).toBeVisible();
  await expect(rail.getByText("2 di 12 episodi")).toBeVisible();
  await rail.getByRole("link", { name: "Guarda Serie ufficiale" }).click();
  await page.waitForURL(/\/guarda\/\d+/);
  await expect(page.getByTestId("parziale")).toContainText("Qui ci sono 2 episodi su 12");
  expect(outside).toEqual([]);
  await page.getByRole("button", { name: /Guarda l'episodio/ }).click();
  await expect.poll(() => made(page)).toMatchObject({ host: "https://www.youtube-nocookie.com", videoId: "prova000003", start: 0, end: 1400 });
  await page.getByRole("button", { name: "Sottotitoli in italiano" }).click();
  await expect.poll(() => made(page)).toMatchObject({ videoId: "prova000001", cc_load_policy: 1, cc_lang_pref: "it" });
  await expect(page.getByRole("link", { name: "Termini di YouTube" })).toBeVisible();
});

test("il punto raggiunto resta, e a fine episodio parte il successivo dal secondo giusto", async ({ page }) => {
  test.setTimeout(60_000);
  await mock(page); await open(page);
  const first = page.url(), id = first.match(/\d+$/)![0];
  await page.getByRole("button", { name: /Guarda l'episodio/ }).click();
  await expect.poll(() => made(page)).toBeTruthy();
  await play(page, 300, 14);
  await expect.poll(() => page.evaluate((i) => Number(localStorage.getItem(`av:pos:${i}`)), id), { timeout: 20_000 }).toBeGreaterThan(305);
  await page.reload(); // il consenso è ricordato: riparte da solo dal punto salvato
  await expect.poll(async () => Number((await made(page))?.start)).toBeGreaterThan(305);
  await play(page, 1397, 6);
  await expect(page.getByText(/Il prossimo episodio parte tra/)).toBeVisible({ timeout: 10_000 });
  expect(await page.evaluate(() => (window as unknown as W).__yt.paused)).toBe(1);
  await page.waitForURL((u) => !first.endsWith(u.pathname), { timeout: 15_000 });
  await expect.poll(() => made(page)).toMatchObject({ videoId: "prova000003", start: 1400, end: 2800 });
});

test("con l'account i progressi finiscono in Continua a guardare", async ({ page }) => {
  await mock(page); await login(page, "premium@example.com", "prova-1234-admin"); await open(page);
  await page.getByRole("button", { name: /Guarda l'episodio/ }).click();
  await expect.poll(() => made(page)).toBeTruthy();
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/progressi") && r.ok(), { timeout: 20_000 });
  await play(page, 200, 14); await saved;
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Continua a guardare" })).toBeVisible();
});

test("un video bloccato spiega il motivo, propone l'altra versione e avvisa la redazione", async ({ page }) => {
  await mock(page); await open(page);
  await page.getByRole("button", { name: /Guarda l'episodio/ }).click();
  await expect.poll(() => made(page)).toBeTruthy();
  const told = page.waitForResponse((r) => r.url().endsWith("/api/video-errore"));
  await page.evaluate(() => (window as unknown as W).__yt.ev("onError", 150));
  expect((await told).ok()).toBe(true);
  const box = page.getByTestId("yt-errore");
  await expect(box).toContainText("non è disponibile nel tuo Paese");
  await expect(box.getByRole("link", { name: "Apri su YouTube" })).toHaveAttribute("href", "https://www.youtube.com/watch?v=prova000003");
  await box.getByRole("button", { name: "Sottotitoli in italiano" }).click();
  await expect(box).toBeHidden();
  await login(page, "admin@example.com", "prova-1234-admin", "/admin");
  await expect(page.getByRole("heading", { name: "Video che non partono, 14 giorni" })).toBeVisible();
});
