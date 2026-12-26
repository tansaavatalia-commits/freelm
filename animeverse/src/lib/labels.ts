import type { Lang, Tr } from "@/i18n/core";
export const FORMAT = { TV: "Serie TV", MOVIE: "Film", OVA: "OVA", ONA: "ONA", SPECIAL: "Special" } as const;
export const STATUS = { AIRING: "In corso", FINISHED: "Concluso", UPCOMING: "In arrivo", HIATUS: "In pausa", CANCELLED: "Cancellato", UNKNOWN: "Stato non disponibile" } as const;
export const SEASON = { WINTER: "Inverno", SPRING: "Primavera", SUMMER: "Estate", FALL: "Autunno" } as const;
export const LIST = { WATCHING: "In visione", PLANNED: "Da vedere", COMPLETED: "Completato", PAUSED: "In pausa", DROPPED: "Abbandonato" } as const;
export const SORT = { popolari: "Più popolari", valutazione: "Meglio valutati", aggiornati: "Aggiornati di recente", recenti: "Più recenti", titolo: "Titolo A–Z" } as const;
export const LANG: Record<string, string> = { ja: "Giapponese", it: "Italiano", en: "Inglese", es: "Spagnolo", fr: "Francese", de: "Tedesco", pt: "Portoghese", ar: "Arabo", ru: "Russo", zh: "Cinese", und: "Originale" };
export const REASON = { SPAM: "Spam o pubblicità", ABUSE: "Insulti o molestie", SPOILER: "Spoiler non segnalato", ILLEGAL: "Contenuto illegale", OTHER: "Altro" } as const;
export const ROLE = { user: "Utente", moderator: "Moderazione", editor: "Redazione", admin: "Amministrazione" } as const;
export type Format = keyof typeof FORMAT; export type Status = keyof typeof STATUS; export type Season = keyof typeof SEASON; export type ListStatus = keyof typeof LIST; export type Sort = keyof typeof SORT;
export const langName = (c: string, lang: Lang = "it") => (lang === "it" ? LANG[c] : c === "und" ? "Original" : new Intl.DisplayNames(["en"], { type: "language" }).of(c)) ?? c.toUpperCase();

/** In italiano gli orari sono quelli di Roma; in inglese UTC, l'unico uguale per tutti. */
const TZ = { it: "Europe/Rome", en: "UTC" } as const, LOC = { it: "it-IT", en: "en-GB" } as const;
const cache = new Map<string, Intl.DateTimeFormat>();
const D = (key: string, lang: Lang, o: Intl.DateTimeFormatOptions) => { const k = key + lang; let f = cache.get(k); if (!f) cache.set(k, (f = new Intl.DateTimeFormat(LOC[lang], { timeZone: TZ[lang], ...o }))); return f; };
export const fmtDate = (d: Date | string, lang: Lang = "it") => D("day", lang, { day: "numeric", month: "long", year: "numeric" }).format(new Date(d));
export const fmtShort = (d: Date | string, lang: Lang = "it") => D("short", lang, { day: "numeric", month: "short" }).format(new Date(d));
export const fmtTime = (d: Date | string, lang: Lang = "it") => D("time", lang, { hour: "2-digit", minute: "2-digit" }).format(new Date(d));
export const fmtWeekday = (d: Date | string, lang: Lang = "it") => D("week", lang, { weekday: "long", day: "numeric", month: "long" }).format(new Date(d));
export const isoDay = (d: Date | string, lang: Lang = "it") => new Intl.DateTimeFormat("en-CA", { timeZone: TZ[lang] }).format(new Date(d));
export const fmtNumber = (n: number, lang: Lang = "it") => n.toLocaleString(LOC[lang]);
export function ago(d: Date | string, lang: Lang = "it"): string {
  const s = (Date.now() - new Date(d).getTime()) / 1000, r = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  if (s < 60) return lang === "it" ? "adesso" : "just now";
  if (s < 3600) return r.format(-Math.floor(s / 60), "minute");
  if (s < 86400) return r.format(-Math.floor(s / 3600), "hour");
  return s < 86400 * 14 ? r.format(-Math.floor(s / 86400), "day") : fmtShort(d, lang);
}
export const clock = (t: number) => {
  const s = Math.max(0, Math.floor(t)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return (h ? `${h}:${String(m).padStart(2, "0")}` : m) + ":" + String(s % 60).padStart(2, "0");
};
export const plural = (n: number, one: string, many: string, lang: Lang = "it") => `${fmtNumber(n, lang)} ${n === 1 ? one : many}`;
export const REQUEST = { OPEN: "In valutazione", PLANNED: "In programma", DONE: "Completata", REJECTED: "Non accolta" } as const;
/** Voci di un menu nella lingua di chi legge. */
export const names = (tr: Tr, o: Record<string, string>) => Object.entries(o).map(([k, l]) => [k, tr(l)]);
