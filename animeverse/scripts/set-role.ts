/** Assegna un ruolo: `npm run user:role -- email@esempio.it admin`. Serve per creare il primo amministratore. */
import pg from "pg";
const [email, role] = process.argv.slice(2);
if (!email || !["user", "moderator", "editor", "admin"].includes(role ?? "")) { console.error("Uso: npm run user:role -- <email> <user|moderator|editor|admin>"); process.exit(1); }
const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
try {
  await c.query("begin");
  const r = await c.query("update users set role=$2 where lower(email)=lower($1) returning id", [email, role]);
  if (!r.rowCount) { console.error("Nessun account con questa email: registrati prima dal sito."); process.exitCode = 1; }
  else { await c.query("insert into audit_log (action,target,details) values ('utente.ruolo',$1,$2)", [r.rows[0].id, JSON.stringify({ ruolo: role, da: "riga di comando" })]); console.log(`Fatto: ${email} ora è ${role}.`); }
  await c.query("commit");
} finally { await c.end(); }
