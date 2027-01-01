import { CATEGORIES } from "@tabluo/shared";
import { findGame } from "./catalog";

/** Rotte pubbliche note; tutto il resto conta come "/(other)" (es. pagine inesistenti). */
const STATIC_ROUTES = new Set(["/", "/search", "/favorites", "/history", "/about", "/privacy", "/terms", "/advertise"]);

export function normalizePath(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 200 || !raw.startsWith("/")) return null;
  const path = raw.split(/[?#]/)[0]?.replace(/\/+$/, "") || "/";
  if (STATIC_ROUTES.has(path)) return path;
  const play = /^\/play\/([a-z0-9-]+)$/.exec(path);
  if (play?.[1] && findGame(play[1])) return path;
  const cat = /^\/c\/([a-z]+)$/.exec(path);
  if (cat?.[1] && (CATEGORIES as readonly string[]).includes(cat[1])) return path;
  return "/(other)";
}

export type Source = "search" | "social" | "direct" | "internal" | "other";

// Domini di primo livello ammessi per i motori con domini nazionali: .com, .it, .co.uk, .com.br ...
const TLD = String.raw`(?:[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2})`;
const SEARCH = new RegExp(
  String.raw`(^|\.)(google\.${TLD}|bing\.com|duckduckgo\.com|yahoo\.${TLD}|yandex\.${TLD}|ecosia\.org|baidu\.com|startpage\.com|qwant\.com|search\.brave\.com|seznam\.cz|naver\.com)$`,
);
const SOCIAL = new RegExp(
  String.raw`(^|\.)(facebook\.com|fb\.com|instagram\.com|t\.co|x\.com|twitter\.com|reddit\.com|linkedin\.com|lnkd\.in|pinterest\.${TLD}|tiktok\.com|youtube\.com|whatsapp\.com|telegram\.org|t\.me|discord\.com|threads\.net)$`,
);

/** Classifica la provenienza dal solo nome host del referrer (mai l'URL completo). */
export function classifySource(refHost: unknown, siteHost: string): Source {
  if (refHost === undefined || refHost === null || refHost === "") return "direct";
  if (typeof refHost !== "string" || refHost.length > 253 || !/^[a-z0-9.-]+$/i.test(refHost)) return "other";
  const h = refHost.toLowerCase();
  if (h === siteHost.toLowerCase()) return "internal";
  if (SEARCH.test(h)) return "search";
  if (SOCIAL.test(h)) return "social";
  return "other";
}
