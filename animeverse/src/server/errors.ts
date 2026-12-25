/** Errore con messaggio mostrabile all'utente. */
export class AppError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export const notFound = (what = "Contenuto") => new AppError(`${what} non trovato.`, 404);

/** Traduce gli errori noti di Postgres; il resto viene loggato e reso generico. */
export function publicError(e: unknown): { message: string; status: number } {
  if (e instanceof AppError) return { message: e.message, status: e.status };
  const pg = e as { code?: string; message?: string };
  if (pg.code === "P0001") return { message: cap(pg.message ?? "Operazione non valida") + ".", status: 409 };
  if (pg.code === "23505") return { message: "Esiste già.", status: 409 };
  if (pg.code === "42501") return { message: "Non hai i permessi per questa operazione.", status: 403 };
  if (pg.code === "23514" || pg.code === "22P02") return { message: "Dati non validi.", status: 400 };
  if (pg.code === "23503") return { message: "Elemento collegato mancante o ancora in uso.", status: 409 };
  console.error("[errore]", e);
  return { message: "Qualcosa è andato storto. Riprova tra poco.", status: 500 };
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
