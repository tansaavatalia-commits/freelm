// npm run db:import -- [--only=wikidata|english|schedule|episodes|popularity|plots] [--limit=3500] [--episodes=120]
import { parseArgs } from "node:util";
import { fillPlots, importWikidata, refreshPopularity } from "@/server/importers/wikidata";
import { importEpisodes, importSchedule } from "@/server/importers/tvmaze";
import { importEnglish } from "@/server/importers/english";
import { pool } from "@/server/db";

const { values: o } = parseArgs({ options: { only: { type: "string" }, limit: { type: "string", default: "3500" }, episodes: { type: "string", default: "120" } } });
const on = (k: string) => !o.only || o.only === k;
if (on("wikidata")) await importWikidata({ limit: Number(o.limit) });
if (on("wikidata") || o.only === "plots") await fillPlots();
if (on("schedule")) await importSchedule();
if (on("episodes")) await importEpisodes({ limit: Number(o.episodes) });
if (on("english") || on("wikidata")) await importEnglish();
if (o.only === "popularity") await refreshPopularity();
await pool().end();
