// Segnala le URL della sitemap ai motori IndexNow (Bing, Yandex, Seznam, Naver...). Nessun account.
// Uso: SITE_URL=https://... node scripts/indexnow.ts
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const site = process.env.SITE_URL;
if (!site?.startsWith("https://")) {
  console.error("SITE_URL https mancante");
  process.exit(2);
}
const key = readFileSync(join(root, "scripts/indexnow-key.txt"), "utf8").trim();
const sitemap = await (await fetch(`${site}/sitemap.xml`)).text();
const urlList = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1] as string);
if (urlList.length === 0) throw new Error("sitemap vuota");
const keyFile = await fetch(`${site}/${key}.txt`);
if (!keyFile.ok) throw new Error(`file chiave IndexNow non raggiungibile (${keyFile.status})`);
const r = await fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "Content-Type": "application/json; charset=utf-8" },
  body: JSON.stringify({ host: new URL(site).host, key, keyLocation: `${site}/${key}.txt`, urlList }),
});
console.log(`IndexNow: ${urlList.length} URL inviate — risposta ${r.status} ${r.statusText}`);
if (![200, 202].includes(r.status)) process.exit(1);
