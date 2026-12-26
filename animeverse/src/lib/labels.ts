export const FORMAT = { TV: "Serie TV", MOVIE: "Film", OVA: "OVA", ONA: "ONA", SPECIAL: "Special" } as const;
export const STATUS = { AIRING: "In corso", FINISHED: "Concluso", UPCOMING: "In arrivo", HIATUS: "In pausa", CANCELLED: "Cancellato", UNKNOWN: "Stato non disponibile" } as const;
export const SEASON = { WINTER: "Inverno", SPRING: "Primavera", SUMMER: "Estate", FALL: "Autunno" } as const;
export const LIST = { WATCHING: "In visione", PLANNED: "Da vedere", COMPLETED: "Completato", PAUSED: "In pausa", DROPPED: "Abbandonato" } as const;
export const SORT = { popolari: "Più popolari", valutazione: "Meglio valutati", aggiornati: "Aggiornati di recente", recenti: "Più recenti", titolo: "Titolo A–Z" } as const;
export const LANG: Record<string, string> = { ja: "Giapponese", it: "Italiano", en: "Inglese", es: "Spagnolo", fr: "Francese", de: "Tedesco", pt: "Portoghese", ar: "Arabo", ru: "Russo", zh: "Cinese", und: "Originale" };
export const REASON = { SPAM: "Spam o pubblicità", ABUSE: "Insulti o molestie", SPOILER: "Spoiler non segnalato", ILLEGAL: "Contenuto illegale", OTHER: "Altro" } as const;
export const ROLE = { user: "Utente", moderator: "Moderazione", editor: "Redazione", admin: "Amministrazione" } as const;
export type Format = keyof typeof FORMAT; export type Status = keyof typeof STATUS; export type Season = keyof typeof SEASON; export type ListStatus = keyof typeof LIST; export type Sort = keyof typeof SORT;
export const langName = (c: string) => LANG[c] ?? c.toUpperCase();

const TZ = "Europe/Rome";
const D = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("it-IT", { timeZone: TZ, ...o });
const day = D({ day: "numeric", month: "long", year: "numeric" }), short = D({ day: "numeric", month: "short" }), hour = D({ hour: "2-digit", minute: "2-digit" }), wk = D({ weekday: "long", day: "numeric", month: "long" });
export const fmtDate = (d: Date | string) => day.format(new Date(d));
export const fmtShort = (d: Date | string) => short.format(new Date(d));
export const fmtTime = (d: Date | string) => hour.format(new Date(d));
export const fmtWeekday = (d: Date | string) => wk.format(new Date(d));
export const isoDay = (d: Date | string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(d));
export function ago(d: Date | string): string {
  const s = (Date.now() - new Date(d).getTime()) / 1000, r = new Intl.RelativeTimeFormat("it", { numeric: "auto" });
  if (s < 60) return "adesso";
  if (s < 3600) return r.format(-Math.floor(s / 60), "minute");
  if (s < 86400) return r.format(-Math.floor(s / 3600), "hour");
  return s < 86400 * 14 ? r.format(-Math.floor(s / 86400), "day") : fmtShort(d);
}
export const clock = (t: number) => {
  const s = Math.max(0, Math.floor(t)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return (h ? `${h}:${String(m).padStart(2, "0")}` : m) + ":" + String(s % 60).padStart(2, "0");
};
export const plural = (n: number, one: string, many: string) => `${n.toLocaleString("it-IT")} ${n === 1 ? one : many}`;
export const REQUEST = { OPEN: "In valutazione", PLANNED: "In programma", DONE: "Completata", REJECTED: "Non accolta" } as const;
