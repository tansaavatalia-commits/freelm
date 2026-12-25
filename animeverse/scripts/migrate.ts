import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

export async function migrate(url: string, log = console.log) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query("select pg_advisory_lock(727272)");
    await c.query("create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())");
    const done = new Set((await c.query("select name from schema_migrations")).rows.map((r) => r.name));
    const dir = path.join(import.meta.dirname, "../db/migrations");
    for (const f of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
      if (done.has(f)) continue;
      await c.query("begin");
      try {
        await c.query(await readFile(path.join(dir, f), "utf8"));
        await c.query("insert into schema_migrations (name) values ($1)", [f]);
        await c.query("commit");
        log(`✓ ${f}`);
      } catch (e) { await c.query("rollback"); throw new Error(`${f}: ${(e as Error).message}`); }
    }
  } finally { await c.end(); }
}
if (process.argv[1] === import.meta.filename) {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL mancante");
  await migrate(process.env.DATABASE_URL);
  console.log("Database aggiornato.");
}
