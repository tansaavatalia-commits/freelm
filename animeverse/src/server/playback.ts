import path from "node:path";
import { withSystem } from "./db";
import { env } from "./env";
import { hmac, safeEqual, signRs256 } from "./crypto";
import { youtubeId } from "@/lib/youtube";
import type { Viewer } from "./auth";

export type PlaybackEpisode = {
  id: number; anime_id: number; slug: string; anime_title: string; title_original: string | null; season: number; number: number; title: string; synopsis: string; is_premium: boolean; aired_at: Date | null;
  intro_start: number | null; intro_end: number | null; outro_start: number | null; outro_end: number | null; prev_id: number | null; next_id: number | null; genres: string[];
};
export type Playback =
  | { ok: true; kind: "hls" | "mp4"; url: string; attribution: string; partyAllowed: boolean; licenseKind: string }
  | { ok: true; kind: "youtube"; versions: YtVersion[]; attribution: string; partyAllowed: false; licenseKind: string }
  | { ok: false; reason: "NO_SOURCE" | "REGION" | "LOGIN" | "PREMIUM" | "NOT_CONFIGURED" };
/** Una versione dell'episodio su un canale ufficiale (doppiata, sottotitolata). `start` ed `end` servono nei video che contengono più episodi. */
export type YtVersion = { id: number; video: string; start: number; end: number | null; audio: string[]; subs: string[]; channel: string; channelUrl: string | null };
type Source = { id: number; audio: string[]; subs: string[]; start_sec: number | null; end_sec: number | null; name: string; proof_url: string | null; provider: string; ref: string; kind: string; attribution: string; watch_party_allowed: boolean; territories: string[]; duration_sec: number | null };

export const getPlaybackEpisode = (id: number) => withSystem((tx) => tx.one<PlaybackEpisode>(`
  with seq as (select e.id,lag(e.id) over w prev_id,lead(e.id) over w next_id from episodes e join seasons s on s.id=e.season_id
    where e.anime_id=(select anime_id from episodes where id=$1) and e.is_published and app.playable(e.id) window w as (order by s.number,e.number))
  select e.id,e.anime_id,a.slug,a.title anime_title,a.title_original,s.number season,e.number,e.title,e.synopsis,e.is_premium,e.aired_at,e.intro_start,e.intro_end,e.outro_start,e.outro_end,q.prev_id,q.next_id,
    array(select g.name from anime_genres x join genres g on g.id=x.genre_id where x.anime_id=a.id order by g.id limit 3) genres
  from episodes e join anime a on a.id=e.anime_id join seasons s on s.id=e.season_id left join seq q on q.id=e.id where e.id=$1 and e.is_published and a.is_published`, [id]));

/** Unico punto che decide se un video può partire: licenza valida, territorio, abbonamento. */
export async function resolvePlayback(viewer: Viewer | null, episodeId: number, country: string): Promise<Playback> {
  const r = await withSystem(async (tx) => ({
    ep: await tx.one<{ is_premium: boolean }>("select e.is_premium from episodes e join anime a on a.id=e.anime_id where e.id=$1 and e.is_published and a.is_published", [episodeId]),
    sources: await tx.many<Source>(`select s.id,s.audio,s.subs,s.start_sec,s.end_sec,l.name,l.proof_url,s.provider,s.ref,l.kind,l.attribution,l.watch_party_allowed,l.territories,e.duration_sec from video_sources s join licenses l on l.id=s.license_id join episodes e on e.id=s.episode_id
      where s.episode_id=$1 and s.is_active and l.revoked_at is null and (l.starts_at is null or l.starts_at<=now()) and (l.ends_at is null or l.ends_at>now()) order by s.priority,s.id`, [episodeId]),
  }));
  if (!r.ep || !r.sources.length) return { ok: false, reason: "NO_SOURCE" };
  const here = r.sources.filter((s) => !s.territories.length || s.territories.includes(country));
  if (!here.length) return { ok: false, reason: "REGION" };
  // I video di YouTube si guardano sempre gratis e senza account: lo impongono le sue regole.
  const yt = here.filter((s) => s.provider === "YOUTUBE" && youtubeId(s.ref));
  if (here[0]!.provider === "YOUTUBE" && yt.length) return {
    ok: true, kind: "youtube", partyAllowed: false, licenseKind: "EMBED", attribution: yt[0]!.attribution,
    versions: yt.map((s) => ({ id: s.id, video: s.ref, start: s.start_sec ?? 0, end: s.end_sec, audio: s.audio, subs: s.subs, channel: s.name.replace(/^Canale YouTube ufficiale: /, "").replace(/ \(fino .*\)$/, ""), channelUrl: s.proof_url })),
  };
  if (r.ep.is_premium && !viewer) return { ok: false, reason: "LOGIN" };
  if (r.ep.is_premium && !viewer!.isPremium && viewer!.role === "user") return { ok: false, reason: "PREMIUM" };
  for (const s of here) {
    const url = sourceUrl(s.provider, s.ref, s.duration_sec);
    if (url) return { ok: true, kind: s.provider === "MP4" ? "mp4" : "hls", url, attribution: s.attribution, partyAllowed: s.watch_party_allowed, licenseKind: s.kind };
  }
  return { ok: false, reason: "NOT_CONFIGURED" };
}
export function sourceUrl(provider: string, ref: string, duration: number | null, now = Math.floor(Date.now() / 1000)): string | null {
  const e = env(), exp = now + Math.max(4 * 3600, (duration ?? 0) * 3);
  switch (provider) {
    case "LOCAL_HLS": return isAssetName(ref) ? `/media/${mediaToken(ref, exp)}/${ref}/master.m3u8` : null;
    case "HLS": case "MP4": return isAllowedHost(ref) ? ref : null;
    case "MUX": {
      if (!e.MUX_SIGNING_KEY_ID || !e.MUX_SIGNING_PRIVATE_KEY) return null;
      return `https://stream.mux.com/${encodeURIComponent(ref)}.m3u8?token=${signRs256({ sub: ref, aud: "v", exp, kid: e.MUX_SIGNING_KEY_ID }, e.MUX_SIGNING_KEY_ID, e.MUX_SIGNING_PRIVATE_KEY)}`;
    }
    case "CLOUDFLARE": {
      if (!e.CF_STREAM_CUSTOMER_CODE || !e.CF_STREAM_KEY_ID || !e.CF_STREAM_PRIVATE_KEY) return null;
      return `https://customer-${e.CF_STREAM_CUSTOMER_CODE}.cloudflarestream.com/${signRs256({ sub: ref, kid: e.CF_STREAM_KEY_ID, exp }, e.CF_STREAM_KEY_ID, e.CF_STREAM_PRIVATE_KEY)}/manifest/video.m3u8`;
    }
    default: return null;
  }
}
export const isAllowedHost = (url: string) => URL.canParse(url) && new URL(url).protocol === "https:" && env().MEDIA_HOSTS.includes(new URL(url).host);

// ── HLS locale firmato: il token sta nel percorso, così playlist e segmenti relativi lo ereditano ──
export const isAssetName = (s: string) => /^[a-z0-9][a-z0-9-]{0,80}$/.test(s);
export const mediaToken = (asset: string, exp: number) => `${exp}.${hmac(env().APP_SECRET, `media:${asset}:${exp}`)}`;
export function checkMediaToken(token: string, asset: string, now = Date.now() / 1000): boolean {
  const [exp, sig] = token.split(".");
  return Boolean(exp && sig && Number(exp) > now && isAssetName(asset) && safeEqual(sig, hmac(env().APP_SECRET, `media:${asset}:${exp}`)));
}
const TYPES: Record<string, string> = { ".m3u8": "application/vnd.apple.mpegurl", ".ts": "video/mp2t", ".m4s": "video/iso.segment", ".mp4": "video/mp4", ".vtt": "text/vtt", ".jpg": "image/jpeg" };
export function mediaFile(asset: string, parts: string[]): { file: string; type: string } | null {
  const rel = parts.join("/"), type = TYPES[path.extname(rel)];
  if (!type || !parts.length || parts.some((p) => !/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(p) || p.includes(".."))) return null;
  return { file: path.join(path.resolve(/* turbopackIgnore: true */ env().DATA_DIR), "media", asset, ...parts), type };
}
