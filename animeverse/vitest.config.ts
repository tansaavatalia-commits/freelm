import path from "node:path";
import { existsSync } from "node:fs";
import { defineConfig } from "vitest/config";

if (!process.env.TEST_DATABASE_URL && existsSync(".env")) process.loadEnvFile(".env");
// I test non toccano mai il database di lavoro: stesso server, database con suffisso _test.
const url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL?.replace(/\/([^/?]+)(\?|$)/, "/$1_test$2") ?? "";

export default defineConfig({
  resolve: { alias: { "@": path.resolve("src"), "next/headers": "next/headers.js", "next/navigation": "next/navigation.js", "next/cache": "next/cache.js" } },
  test: {
    include: ["tests/{unit,integration}/**/*.test.ts"], globalSetup: "tests/setup.ts", testTimeout: 15_000, hookTimeout: 30_000,
    env: {
      DATABASE_URL: url, TEST_DATABASE_URL: url, APP_URL: "http://localhost:3000", APP_SECRET: "segreto-solo-per-i-test-automatici-0001", DATA_DIR: ".data", MEDIA_HOSTS: "media.example.com",
      TRUST_PROXY: "", AI_BASE_URL: "", AI_API_KEY: "", RESEND_API_KEY: "",
      STRIPE_SECRET_KEY: "sk_test_finta", STRIPE_WEBHOOK_SECRET: "whsec_finta", STRIPE_PRICE_PREMIUM: "price_finto", STRIPE_ALLOW_LIVE: "",
    },
  },
});
