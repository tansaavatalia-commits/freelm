/** Pulizia giornaliera: sessioni e token scaduti, contatori, stanze chiuse. Da pianificare con cron. */
import pg from "pg";
const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
try { await c.query("select app.cleanup()"); await c.query("vacuum (analyze)"); console.log("Manutenzione completata."); } finally { await c.end(); }
