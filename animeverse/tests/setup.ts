import pg from "pg";
import type { TestProject } from "vitest/node";
import { migrate } from "../scripts/migrate";

/** Ricrea da zero il database di test. Si rifiuta di toccare un database il cui nome non finisce in _test. */
export default async function setup(project: TestProject) {
  const url = String(project.config.env.TEST_DATABASE_URL ?? ""), filter = process.argv.slice(2).join(" ");
  if (/tests\/unit/.test(filter)) return;
  if (!/\/[^/?]+_test(\?|$)/.test(url)) throw new Error("Serve TEST_DATABASE_URL (oppure DATABASE_URL in .env): il nome del database deve finire in _test.");
  const c = new pg.Client({ connectionString: url });
  await c.connect().catch((e) => { throw new Error(`Database di test non raggiungibile (${e.message}). Crealo con: createdb animeverse_test`); });
  await c.query("drop schema if exists en cascade; drop schema if exists app cascade; drop schema public cascade; create schema public");
  await c.end();
  await migrate(url, () => {});
}
