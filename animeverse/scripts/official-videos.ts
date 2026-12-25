// Carica gli episodi pubblicati sui canali YouTube ufficiali. `--verifica` ricontrolla che siano ancora online (da pianificare ogni giorno).
import { applyOfficial, loadManifest, verifyOfficial } from "@/server/importers/official";
import { pool } from "@/server/db";
if (!process.argv.includes("--verifica")) await applyOfficial(await loadManifest());
if (process.argv.includes("--verifica") || process.argv.includes("--controlla")) await verifyOfficial();
await pool().end();
