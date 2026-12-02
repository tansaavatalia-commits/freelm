// Post-build dei giochi: header di sicurezza con gli origin reali del portale.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gamesHeaders, siteConfig } from "./site-config.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cfg = siteConfig();
writeFileSync(join(root, "games/dist/_headers"), gamesHeaders(cfg));
console.log(`Giochi: header generati (frame-ancestors: ${cfg.portalOrigins.join(" ")})`);
