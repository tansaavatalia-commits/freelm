// Configurazione di build: un deploy non deve poter partire con indirizzi sbagliati.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { gamesHeaders, portalHeaders, siteConfig } from "../scripts/site-config.ts";

test("sviluppo: default locali, portale autorizzato a incorporare i giochi", () => {
  const c = siteConfig({});
  assert.equal(c.siteUrl, "http://127.0.0.1:8787");
  assert.equal(c.gamesOrigin, "http://localhost:5174");
  assert.ok(c.portalOrigins.includes("http://127.0.0.1:8787"));
});

test("deploy: senza indirizzi espliciti si ferma", () => {
  assert.throws(() => siteConfig({ DEPLOY: "1" }), /SITE_URL/);
  assert.throws(() => siteConfig({ DEPLOY: "1", SITE_URL: "https://tabluo.com" }), /GAMES_ORIGIN/);
});

test("deploy: richiede https e origin separati", () => {
  assert.throws(() => siteConfig({ DEPLOY: "1", SITE_URL: "http://tabluo.com", GAMES_ORIGIN: "https://play.tabluo.com" }), /https/);
  assert.throws(() => siteConfig({ SITE_URL: "https://a.com", GAMES_ORIGIN: "https://a.com" }), /origin diversi/);
  assert.throws(() => siteConfig({ SITE_URL: "https://a.com/path" }), /solo un origin/);
});

test("deploy: in produzione solo il portale reale può incorporare i giochi", () => {
  const c = siteConfig({ DEPLOY: "1", SITE_URL: "https://tabluo.com", GAMES_ORIGIN: "https://play.tabluo.com" });
  assert.deepEqual(c.portalOrigins, ["https://tabluo.com"]);
  assert.match(gamesHeaders(c), /frame-ancestors https:\/\/tabluo\.com;/);
  const p = portalHeaders(c);
  assert.match(p, /frame-src https:\/\/play\.tabluo\.com;/);
  assert.match(p, /Strict-Transport-Security/);
  assert.doesNotMatch(p, /unsafe-inline|unsafe-eval/);
});

test("beta privata: NOINDEX aggiunge X-Robots-Tag", () => {
  assert.match(portalHeaders(siteConfig({ NOINDEX: "1" })), /X-Robots-Tag: noindex/);
});

test("codici di verifica dei motori di ricerca: accettati solo valori puliti", () => {
  const c = siteConfig({ GOOGLE_SITE_VERIFICATION: "abcDEF123_-xyz", BING_SITE_VERIFICATION: "0123456789ABCDEF" });
  assert.equal(c.verification.google, "abcDEF123_-xyz");
  assert.equal(c.verification.bing, "0123456789ABCDEF");
  assert.throws(() => siteConfig({ GOOGLE_SITE_VERIFICATION: '<meta name="google-site-verification" content="x">' }), /solo valore/);
  assert.deepEqual(siteConfig({}).verification, { google: undefined, bing: undefined });
});

test("giochi: CORS aperto per i moduli JS dei giochi in sandbox con origine null", () => {
  const h = gamesHeaders(siteConfig({}));
  assert.match(h, /Access-Control-Allow-Origin: \*/);
  assert.doesNotMatch(h, /Access-Control-Allow-Credentials/);
});
