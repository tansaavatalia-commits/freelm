import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

if (!process.env.E2E_DATABASE_URL && existsSync(".env")) process.loadEnvFile(".env");
// Database dedicato, ricreato a ogni avvio. I video di prova si generano una volta sola (serve ffmpeg).
const db = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL?.replace(/\/([^/?]+)(\?|$)/, "/$1_e2e$2") ?? "";
const PORT = 3111, url = `http://localhost:${PORT}`;
const env = { E2E_DATABASE_URL: db, DATABASE_URL: db, APP_URL: url, PORT: String(PORT), HOSTNAME: "127.0.0.1", APP_SECRET: "segreto-solo-per-i-test-automatici-0002", DATA_DIR: ".data", TRUST_PROXY: "", AI_BASE_URL: "", RESEND_API_KEY: "", STRIPE_SECRET_KEY: "" };
Object.assign(process.env, env);
const launchOptions = existsSync("/opt/pw-browsers/chromium") ? { executablePath: "/opt/pw-browsers/chromium" } : {};

export default defineConfig({
  testDir: "tests/e2e", timeout: 40_000, expect: { timeout: 8_000 }, fullyParallel: true, workers: 4, retries: 0, reporter: [["list"]],
  use: { baseURL: url, locale: "it-IT", timezoneId: "Europe/Rome", trace: "retain-on-failure", launchOptions: { ...launchOptions, args: ["--autoplay-policy=no-user-gesture-required"] } },
  webServer: { command: "npx tsx tests/e2e/prepare.ts && node scripts/start.mjs", url: `${url}/api/stato`, env, timeout: 120_000, stdout: "pipe", reuseExistingServer: false },
  projects: [
    // Prima di tutti: cerca parole italiane nelle pagine inglesi, quindi servono i soli dati iniziali.
    { name: "inglese", use: { ...devices["Desktop Chrome"] }, testMatch: /english/ },
    { name: "computer", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } }, testIgnore: /mobile|english/, dependencies: ["inglese"] },
    // Misure, tocco e user agent di iPhone 14 sul motore Chromium: Safari vero va provato su un dispositivo.
    { name: "iphone", use: { ...devices["iPhone 14"], defaultBrowserType: "chromium" }, testMatch: /mobile/, dependencies: ["inglese"] },
  ],
});
