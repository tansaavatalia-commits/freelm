import pg from "pg";
import { langOrRaw } from "@/i18n/server";
import { env } from "./env";

pg.types.setTypeParser(20, Number);            // bigint → number (i nostri id restano < 2^53)
pg.types.setTypeParser(1700, Number);          // numeric → number
pg.types.setTypeParser(1082, (v) => v);        // date → "YYYY-MM-DD", senza sorprese di fuso

export type Role = "user" | "moderator" | "editor" | "admin";
export type Actor = { id: string; role: Role } | null;
const SYSTEM = { id: "", role: "system" } as const;

const g = globalThis as { __avPool?: pg.Pool };
export function pool(): pg.Pool {
  return (g.__avPool ??= new pg.Pool({ connectionString: env().DATABASE_URL, max: 15, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 8_000 })
    .on("error", (e) => console.error("[db] connessione inattiva persa:", e.message)));
}

export class Tx {
  constructor(private c: pg.PoolClient) {}
  async many<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    return (await this.c.query(sql, params)).rows as T[];
  }
  async one<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
    return (await this.many<T>(sql, params))[0] ?? null;
  }
  async run(sql: string, params: unknown[] = []): Promise<number> {
    return (await this.c.query(sql, params)).rowCount ?? 0;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function transaction<T>(who: { id: string; role: string } | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const id = who?.id ?? "", role = who?.role ?? "anon";
  if ((id && !UUID.test(id)) || !/^[a-z]+$/.test(role)) throw new Error("attore non valido");
  const names = (await langOrRaw()) === "en" ? "en,public" : "public"; // in inglese le stesse query leggono le viste tradotte
  const client = await pool().connect();
  let broken = false;
  try {
    // Valori validati sopra: un solo round-trip per aprire la transazione con identità e ruolo limitato.
    await client.query(`begin; set local role animeverse_app; set local app.user_id = '${id}'; set local app.role = '${role}'; set local search_path = ${names}`);
    const out = await fn(new Tx(client));
    await client.query("commit");
    return out;
  } catch (e) {
    await client.query("rollback").catch(() => { broken = true; });
    throw e;
  } finally {
    client.release(broken);
  }
}
/** Esegue `fn` con l'identità dell'utente: le policy RLS filtrano ogni query. */
export const withActor = <T>(actor: Actor, fn: (tx: Tx) => Promise<T>) => transaction(actor && { id: actor.id, role: actor.role }, fn);
/** Operazioni di sistema (login, webhook, playback). Mai con SQL costruito dall'utente. */
export const withSystem = <T>(fn: (tx: Tx) => Promise<T>) => transaction(SYSTEM, fn);
