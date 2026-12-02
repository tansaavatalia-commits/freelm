import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Un solo valore per l'origin dei giochi: lo stesso usato dalla CSP generata in build.
const GAMES_ORIGIN = process.env.GAMES_ORIGIN ?? process.env.VITE_GAMES_ORIGIN ?? "http://localhost:5174";

export default defineConfig({
  plugins: [react()],
  define: { "import.meta.env.VITE_GAMES_ORIGIN": JSON.stringify(GAMES_ORIGIN) },
  server: {
    // In sviluppo l'API (wrangler dev) gira su 8787; stesso origin per il browser grazie al proxy.
    proxy: { "/api": "http://127.0.0.1:8787", "/r": "http://127.0.0.1:8787" },
  },
  preview: { proxy: { "/api": "http://127.0.0.1:8787", "/r": "http://127.0.0.1:8787" } },
  build: { target: "es2022", sourcemap: false },
  test: { environment: "jsdom", include: ["test/**/*.test.{ts,tsx}"] },
});
