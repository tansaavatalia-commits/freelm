"use client";
import { useTr } from "#i18n";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import type { Tr } from "@/i18n/core";
import type { YtVersion } from "@/server/playback";
import { clock, langName } from "@/lib/labels";
import { youtubeUrl } from "@/lib/youtube";
import { Icon } from "./icons";

// Player ufficiale di YouTube: niente sopra il video, niente download, pubblicità di YouTube intatta. I nostri comandi stanno sotto.
type Yt = { getCurrentTime(): number; getDuration(): number; getPlayerState(): number; pauseVideo(): void; destroy(): void; seekTo(t: number, ahead: boolean): void };
type YtApi = { Player: new (el: HTMLElement, o: object) => Yt };
declare global { interface Window { YT?: YtApi; onYouTubeIframeAPIReady?: () => void } }
let api: Promise<YtApi> | null = null;
const loadApi = () => (api ??= new Promise<YtApi>((ok, ko) => {
  if (window.YT?.Player) return ok(window.YT);
  const fail = () => { api = null; ko(new Error("rete")); }, t = setTimeout(fail, 15_000);
  window.onYouTubeIframeAPIReady = () => { clearTimeout(t); ok(window.YT!); };
  const s = document.createElement("script"); s.src = "https://www.youtube.com/iframe_api"; s.async = true; s.onerror = () => { clearTimeout(t); s.remove(); fail(); };
  document.head.append(s);
}));
const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* navigazione privata */ } } };
const PLAYING = 1, ENDED = 0;
const WHY: Record<number, string> = { 100: "Il titolare ha tolto questo video da YouTube.", 101: "Questo video non è disponibile nel tuo Paese, oppure il titolare ha scelto di mostrarlo solo su YouTube.", 5: "Il player di YouTube si è fermato. Riprova: di solito basta.", 0: "YouTube non risponde. Controlla la connessione, o se un'estensione del browser lo blocca." };

export const versionName = (tr: Tr, v: YtVersion, subs: string = tr.lang) => {
  if (v.audio[0] !== "ja") return tr("Doppiato in {0}", langName(v.audio[0] ?? "und", tr.lang).toLowerCase());
  const s = v.subs.includes(subs) ? subs : v.subs.includes(tr.lang) ? tr.lang : v.subs[0];
  return !s ? tr("Giapponese") : s === "it" ? tr("Sottotitoli in italiano") : tr("Giapponese, sottotitoli in {0}", langName(s, tr.lang).toLowerCase());
};
/** La versione più adatta: prima l'audio scelto, poi i sottotitoli, poi quella capita da più persone (giapponese con sottotitoli in inglese), poi l'ordine della redazione. */
export const pickVersion = (vs: YtVersion[], audio: string, subs: string) => {
  const score = (v: YtVersion) => (audio !== "ja" && v.audio[0] === audio ? 4 : 0) + (subs !== "off" && v.subs.includes(subs) ? 2 : 0) + (v.audio[0] === "ja" && v.subs.includes("en") ? 1 : 0) + (v.audio[0] === subs ? 1.5 : v.audio[0] === "en" ? 0.5 : 0);
  return vs.reduce((best, v, i) => (score(v) > score(vs[best]!) ? i : best), 0);
};
const versionKey = (v: YtVersion) => `${v.audio[0] ?? "ja"}|${v.subs[0] ?? ""}`;
/** Sottotitoli da accendere nel player: quelli preferiti, altrimenti inglese se l'audio è giapponese. */
export const captions = (v: YtVersion, subs: string) => subs === "off" || v.audio[0] === subs ? null : v.subs.includes(subs) ? subs : v.audio[0] === "ja" && v.subs.includes("en") ? "en" : null;
type Props = { episodeId: number; versions: YtVersion[]; title: string; subtitle: string; art: string; startAt: number; signedIn: boolean; lang: string; prefs: { audio: string; subtitles: string; autoplay: boolean }; prevHref: string | null; nextHref: string | null };

export function YouTubePlayer(p: Props) { const tr = useTr();
  const { episodeId, signedIn } = p, router = useRouter(), box = useRef<HTMLDivElement>(null), yt = useRef<Yt | null>(null);
  const [at, setAt] = useState(() => pickVersion(p.versions, p.prefs.audio, p.prefs.subtitles)), v = p.versions[at]!, cc = captions(v, p.prefs.subtitles), subs = p.prefs.subtitles;
  const [go, setGo] = useState(false), [ready, setReady] = useState(false), [error, setError] = useState<number | null>(null), [attempt, setAttempt] = useState(0);
  const [autoplay, setAutoplay] = useState(p.prefs.autoplay), [countdown, setCountdown] = useState<number | null>(null);
  const seen = useRef(0), pos = useRef({ t: p.startAt, d: 0 });

  // Il video si carica da YouTube solo dopo il consenso del primo clic; poi la scelta resta su questo dispositivo.
  useEffect(() => { const t = setTimeout(() => {
    const l = store.get("av:yt-audio"), same = l ? p.versions.findIndex((x) => versionKey(x) === l) : -1, i = same >= 0 || !l ? same : p.versions.findIndex((x) => x.audio[0] === l.split("|")[0]);
    if (i >= 0) setAt(i);
    if (store.get("av:yt") === "1") setGo(true);
  }, 0); return () => clearTimeout(t); }, [p.versions]);

  const save = useCallback(() => {
    if (seen.current < 1 || !pos.current.d) return;
    const watched = Math.min(600, Math.round(seen.current)), { t, d } = pos.current;
    seen.current = 0;
    if (!signedIn) return store.set(`av:pos:${episodeId}`, String(t > d * 0.92 ? 0 : Math.floor(t)));
    void fetch("/api/progressi", { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ episodeId, position: t, duration: d, watched }) }).catch(() => { seen.current += watched; });
  }, [episodeId, signedIn]);
  const finished = useEffectEvent(() => { save(); if (p.nextHref && autoplay && document.visibilityState === "visible") setCountdown((c) => c ?? 8); });
  const failed = useEffectEvent((code: number) => {
    const kind = code === 100 ? 100 : code >= 101 ? 101 : code === 5 ? 5 : 0;
    if (code) void fetch("/api/video-errore", { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ source: v.id, code }) }).catch(() => {});
    setReady(false); setError(kind);
  });

  const { startAt } = p;
  useEffect(() => {
    if (!go) return;
    let dead = false, player: Yt | null = null, timer: ReturnType<typeof setInterval> | undefined, last = -1, ended = false;
    const resume = pos.current.t > 5 && pos.current.d ? pos.current.t : startAt || (signedIn ? 0 : Number(store.get(`av:pos:${episodeId}`)) || 0);
    const host = document.createElement("div"); box.current!.replaceChildren(host);
    const tick = () => {
      if (!player?.getPlayerState) return;
      const len = (v.end ?? player.getDuration()) - v.start, t = Math.max(0, player.getCurrentTime() - v.start);
      if (len <= 0) return;
      pos.current = { t: Math.min(t, len), d: len };
      if (player.getPlayerState() === PLAYING) {
        if (last >= 0 && t > last && t - last < 3) seen.current += t - last;
        last = t;
        if (seen.current >= 10) save();
        if (v.end && t >= len - 0.5 && !ended) { ended = true; player.pauseVideo(); finished(); } else if (t < len - 2) ended = false;
      } else last = -1;
    };
    loadApi().then((YT) => {
      if (dead) return;
      player = yt.current = new YT.Player(host, {
        host: "https://www.youtube-nocookie.com", width: "100%", height: "100%", videoId: v.video,
        playerVars: { autoplay: 1, playsinline: 1, rel: 0, hl: p.lang, origin: location.origin, start: Math.floor(v.start + resume), ...(v.end ? { end: v.end } : {}), ...(cc ? { cc_load_policy: 1, cc_lang_pref: cc } : {}) },
        events: {
          onReady: () => { if (dead) return; setReady(true); box.current?.querySelector("iframe")?.setAttribute("title", `${p.title}, ${p.subtitle}`); },
          onStateChange: (e: { data: number }) => { if (dead) return; if (e.data === PLAYING) setCountdown(null); tick(); if (e.data === 2) save(); if (e.data === ENDED && !ended) { ended = true; finished(); } },
          onError: (e: { data: number }) => { if (!dead) failed(e.data); },
        },
      });
      timer = setInterval(tick, 1000);
    }).catch(() => { if (!dead) failed(0); });
    return () => { dead = true; clearInterval(timer); save(); try { player?.destroy(); } catch { /* già rimosso */ } yt.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- titolo e sottotitolo cambiano solo insieme all'episodio
  }, [go, v, cc, attempt, episodeId, signedIn, startAt, save]);
  useEffect(() => {
    const hide = () => { if (document.visibilityState === "hidden") save(); };
    document.addEventListener("visibilitychange", hide); window.addEventListener("pagehide", save);
    return () => { document.removeEventListener("visibilitychange", hide); window.removeEventListener("pagehide", save); };
  }, [save]);
  const { nextHref } = p;
  useEffect(() => {
    if (countdown === null || !nextHref) return;
    const t = setTimeout(() => { if (countdown <= 1) router.push(nextHref); else setCountdown(countdown - 1); }, 1000);
    return () => clearTimeout(t);
  }, [countdown, nextHref, router]);

  const start = () => { store.set("av:yt", "1"); setGo(true); };
  const choose = (i: number) => { store.set("av:yt-audio", versionKey(p.versions[i]!)); setError(null); setCountdown(null); setAt(i); };
  const out = youtubeUrl(v.video, v.start);
  return (
    <section aria-label={tr("Video: {0}, {1}", p.title, p.subtitle)} data-testid="youtube">
      <div className="relative aspect-video min-h-[200px] w-full overflow-hidden bg-black lg:rounded-lg">
        <div ref={box} className={`absolute inset-0 [&>iframe]:size-full ${error === null && go ? "" : "hidden"}`} />
        {!go && <button type="button" onClick={start} className="group absolute inset-0 grid place-items-center bg-cover bg-center" style={{ backgroundImage: `linear-gradient(rgb(6 20 26/.45),rgb(6 20 26/.75)),url("${p.art}")` }}>
          <span className="flex flex-col items-center gap-4 p-4 text-center"><span className="grid size-20 place-items-center rounded-full bg-koi text-koi-ink transition-transform group-hover:scale-105"><Icon name="play" size={38} /></span>
            <span className="text-lg font-semibold">{p.startAt > 5 ? tr("Riprendi da {0}", clock(p.startAt)) : tr("Guarda l'episodio")}</span><span className="max-w-md text-sm text-paper/90">{tr("Gratis, dal canale YouTube ufficiale")} {v.channel}{tr(". Avviandolo, YouTube riceve i dati tecnici della tua connessione.")}</span></span></button>}
        {go && !ready && error === null && <p role="status" className="absolute inset-0 -z-0 grid place-items-center text-mist">{tr("Carico il video…")}</p>}
        {error !== null && <div role="alert" data-testid="yt-errore" className="absolute inset-0 grid place-items-center overflow-y-auto p-5 text-center"><div className="max-w-lg"><h2 className="display text-xl sm:text-2xl">{tr("Questo video non parte qui")}</h2><p className="mt-2 text-paper/90">{tr(WHY[error] ?? "")}</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2.5">{p.versions.map((x, i) => i !== at && <button key={x.id} type="button" className="btn btn-koi" onClick={() => choose(i)}>{versionName(tr, x, subs)}</button>)}{error < 100 && <button type="button" className="btn btn-koi" onClick={() => { setError(null); setAttempt(attempt + 1); }}>{tr("Riprova")}</button>}<a className="btn btn-ghost" href={out} target="_blank" rel="noopener noreferrer">{tr("Apri su YouTube")}</a>{p.nextHref && <Link className="btn btn-ghost" href={p.nextHref}>{tr("Episodio successivo")}</Link>}</div></div></div>}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 pt-3 lg:px-0">
        {p.versions.length > 1 && p.versions.length < 5 && <div role="group" aria-label={tr("Versione")} className="flex flex-wrap gap-1.5">{p.versions.map((x, i) => <button key={x.id} type="button" aria-pressed={i === at} onClick={() => choose(i)} className="btn btn-line btn-sm aria-pressed:bg-paper aria-pressed:text-abyss">{versionName(tr, x, subs)}</button>)}</div>}
        {p.versions.length > 4 && <label className="flex min-w-0 items-center gap-2 text-sm font-medium">{tr("Versione")}<select className="field min-w-0" value={at} onChange={(e) => choose(Number(e.target.value))}>{p.versions.map((x, i) => <option key={x.id} value={i}>{versionName(tr, x, subs)}</option>)}</select></label>}
        {p.versions.length === 1 && <p className="text-sm font-medium text-mint">{versionName(tr, v, subs)}</p>}
        <div className="ml-auto flex items-center gap-2">
          {p.nextHref && <label className="flex min-h-9 items-center gap-2 text-sm text-mist"><input type="checkbox" className="size-4 accent-koi" checked={autoplay} onChange={(e) => { setAutoplay(e.target.checked); if (!e.target.checked) setCountdown(null); }} />{tr("Avvia il successivo")}</label>}
          {p.prevHref && <Link href={p.prevHref} className="btn btn-line btn-sm"><Icon name="prev" size={16} />{tr("Precedente")}</Link>}
          {p.nextHref && <Link href={p.nextHref} className="btn btn-line btn-sm">{tr("Successivo")}<Icon name="next" size={16} /></Link>}
        </div>
      </div>
      {countdown !== null && p.nextHref && <div role="status" className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-tide p-4 lg:mx-0"><p>{tr("Il prossimo episodio parte tra")} {countdown} {countdown === 1 ? tr("secondo") : tr("secondi")}.</p><div className="flex gap-2"><button type="button" className="btn btn-line btn-sm" onClick={() => setCountdown(null)}>{tr("Annulla")}</button><Link className="btn btn-koi btn-sm" href={p.nextHref}>{tr("Guarda ora")}</Link></div></div>}
      <p className="px-4 pt-3 text-sm text-mist lg:px-0">{tr("Video di")} {v.channelUrl ? <a className="link" href={v.channelUrl} target="_blank" rel="noopener noreferrer">{v.channel}</a> : v.channel} {tr("su YouTube, valgono i")} <a className="link" href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer">{tr("Termini di YouTube")}</a>. {v.audio.length > 1 && tr("Puoi cambiare lingua dall'ingranaggio del player. ")}{tr("Non parte?")} <a className="link" href={out} target="_blank" rel="noopener noreferrer">{tr("Aprilo su YouTube")}</a>.</p>
    </section>
  );
}
