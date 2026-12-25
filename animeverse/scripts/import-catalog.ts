// npm run db:import -- [--only=wikidata|schedule|episodes] [--limit=3500] [--episodes=120]
import { parseArgs } from "node:util";
import { importWikidata } from "@/server/importers/wikidata";
import { importEpisodes, importSchedule } from "@/server/importers/tvmaze";
import { pool } from "@/server/db";

const { values: o } = parseArgs({ options: { only: { type: "string" }, limit: { type: "string", default: "3500" }, episodes: { type: "string", default: "120" } } });
const on = (k: string) => !o.only || o.only === k;
if (on("wikidata")) await importWikidata({ limit: Number(o.limit) });
if (on("schedule")) await importSchedule();
if (on("episodes")) await importEpisodes({ limit: Number(o.episodes) });
await pool().end();
