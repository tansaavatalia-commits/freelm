/** Avvisa chi segue una serie quando esce una puntata. Da pianificare ogni ora. */
import pg from "pg";
const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
try { console.log(`Avvisi inviati: ${(await c.query<{ n: number }>("select app.notify_aired() n")).rows[0]!.n}`); } finally { await c.end(); }
