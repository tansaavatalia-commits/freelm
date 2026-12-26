"use client";
import { useTr } from "#i18n";
import type Hls from "hls.js";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { clock, langName } from "@/lib/labels";
import { Icon } from "./icons";

export type PlayerProps = {
  episodeId: number; src: string; kind: "hls" | "mp4"; title: string; subtitle: string; art: string; startAt: number; signedIn: boolean;
  prefs: { audio: string; subtitles: string; autoplay: boolean; autoSkip: boolean };
  intro: [number, number] | null; outro: [number, number] | null; prevHref: string | null; nextHref: string | null;
  /** Visione di gruppo: chi ospita comanda, gli altri seguono. */
  party?: { host: boolean; sync: { playing: boolean; position: number; at: number; version: number } | null; onControl: (playing: boolean, position: number) => void };
};
type Track = { id: number; name: string; lang: string };
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
type IosVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void; audioTracks?: { length: number; [i: number]: { enabled: boolean; label: string; language: string } } };
const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* navigazione privata */ } } };

export function Player(p: PlayerProps) { const tr = useTr();
  const video = useRef<HTMLVideoElement>(null), shell = useRef<HTMLDivElement>(null), hls = useRef<Hls | null>(null), router = useRouter();
  const [ready, setReady] = useState(false), [playing, setPlaying] = useState(false), [time, setTime] = useState(p.startAt), [dur, setDur] = useState(0), [buffered, setBuffered] = useState(0), [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null), [attempt, setAttempt] = useState(0), [muted, setMuted] = useState(false), [volume, setVolume] = useState(1), [speed, setSpeed] = useState(1), [full, setFull] = useState(false), [idle, setIdle] = useState(false), [panel, setPanel] = useState(false);
  const [levels, setLevels] = useState<Track[]>([]), [level, setLevel] = useState(-1), [autoLabel, setAutoLabel] = useState(""), [audios, setAudios] = useState<Track[]>([]), [audio, setAudio] = useState(-1), [subs, setSubs] = useState<Track[]>([]), [sub, setSub] = useState(-1);
  const [autoplay, setAutoplay] = useState(p.prefs.autoplay), [countdown, setCountdown] = useState<number | null>(null), [resumed, setResumed] = useState(p.startAt > 5), [blocked, setBlocked] = useState(false);
  const locked = Boolean(p.party && !p.party.host);

  // ── Sorgente ──
  const { src, kind, startAt, episodeId, signedIn } = p, prefAudio = p.prefs.audio, prefSubs = p.prefs.subtitles;
  useEffect(() => {
    const v = video.current!;
    let dead = false, retried = false;
    const begin = startAt || (signedIn ? 0 : Number(store.get(`av:pos:${episodeId}`)) || 0);
    const pickSub = (list: Track[]) => (prefSubs === "off" ? -1 : (list.find((t) => t.lang.startsWith(prefSubs))?.id ?? -1));
    const native = () => {
      v.src = src;
      v.addEventListener("loadedmetadata", () => {
        if (begin > 5) v.currentTime = begin;
        const at = (v as IosVideo).audioTracks;
        if (at?.length) { const list = Array.from({ length: at.length }, (_, i) => ({ id: i, name: at[i]!.label, lang: at[i]!.language })); setAudios(list); const w = list.findIndex((t) => t.lang.startsWith(prefAudio)); if (w >= 0) { for (let i = 0; i < at.length; i++) at[i]!.enabled = i === w; setAudio(w); } }
        const st = [...v.textTracks].map((t, i) => ({ id: i, name: t.label || langName(t.language, tr.lang), lang: t.language })), s = pickSub(st);
        setSubs(st); [...v.textTracks].forEach((t, i) => { t.mode = i === s ? "showing" : "disabled"; }); setSub(s); setReady(true);
      }, { once: true });
    };
    if (kind === "mp4") native();
    else void import("hls.js").then(({ default: H }) => {
      if (dead) return;
      if (!H.isSupported()) { if (v.canPlayType("application/vnd.apple.mpegurl")) native(); else setError(tr("Questo browser non riproduce video HLS.")); return; }
      const h = (hls.current = new H({ startPosition: begin > 5 ? begin : -1, capLevelToPlayerSize: true, backBufferLength: 60, maxBufferLength: 30 }));
      h.on(H.Events.MANIFEST_PARSED, () => { setLevels(h.levels.map((l, id) => ({ id, name: `${l.height}p`, lang: "" })).reverse()); setReady(true); });
      h.on(H.Events.LEVEL_SWITCHED, (_, d) => setAutoLabel(`${h.levels[d.level]?.height ?? ""}p`));
      h.on(H.Events.AUDIO_TRACKS_UPDATED, () => {
        const list = h.audioTracks.map((t, id) => ({ id, name: t.name || langName(t.lang ?? "und", tr.lang), lang: t.lang ?? "" })), w = list.findIndex((t) => t.lang.startsWith(prefAudio));
        setAudios(list); if (w >= 0 && w !== h.audioTrack) h.audioTrack = w; setAudio(w >= 0 ? w : h.audioTrack);
      });
      h.on(H.Events.SUBTITLE_TRACKS_UPDATED, () => { const list = h.subtitleTracks.map((t, id) => ({ id, name: t.name || langName(t.lang ?? "und", tr.lang), lang: t.lang ?? "" })), s = pickSub(list); setSubs(list); h.subtitleDisplay = s >= 0; h.subtitleTrack = s; setSub(s); });
      h.on(H.Events.ERROR, (_, d) => {
        if (!d.fatal) return;
        if (d.type === H.ErrorTypes.MEDIA_ERROR && !retried) { retried = true; h.recoverMediaError(); return; }
        setWaiting(false);
        setError(d.response?.code === 403 ? tr("Il collegamento al video è scaduto. Ricarica la pagina per continuare.") : navigator.onLine ? tr("Il video non risponde.") : tr("Sei offline. Controlla la connessione."));
      });
      h.loadSource(src); h.attachMedia(v);
    });
    return () => { dead = true; hls.current?.destroy(); hls.current = null; v.removeAttribute("src"); v.load(); };
  }, [src, kind, startAt, episodeId, signedIn, prefAudio, prefSubs, attempt]);

  // ── Progressi: ogni 10 secondi di visione, in pausa e quando si lascia la pagina ──
  const seen = useRef(0), lastT = useRef(0);
  const save = useCallback(() => {
    const v = video.current;
    if (!v || !v.duration || seen.current < 1) return;
    const watched = Math.min(600, Math.round(seen.current));
    seen.current = 0;
    if (!signedIn) { store.set(`av:pos:${episodeId}`, String(v.currentTime > v.duration * 0.92 ? 0 : Math.floor(v.currentTime))); return; }
    void fetch("/api/progressi", { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ episodeId, position: v.currentTime, duration: v.duration, watched }) }).catch(() => { seen.current += watched; });
  }, [episodeId, signedIn]);
  useEffect(() => {
    const hide = () => { if (document.visibilityState === "hidden") save(); };
    document.addEventListener("visibilitychange", hide); window.addEventListener("pagehide", save);
    return () => { document.removeEventListener("visibilitychange", hide); window.removeEventListener("pagehide", save); save(); };
  }, [save]);

  // ── Comandi ──
  const { host, onControl } = p.party ?? { host: false, onControl: undefined };
  const tell = useCallback((isPlaying: boolean, at: number) => { if (host) onControl?.(isPlaying, at); }, [host, onControl]);
  const play = useCallback(() => { const v = video.current; void v?.play().then(() => setBlocked(false)).catch((e: Error) => { if (e.name === "NotAllowedError") setBlocked(true); }); }, []);
  const toggle = useCallback(() => { const v = video.current; if (!v || locked) return; if (v.paused) { play(); tell(true, v.currentTime); } else { v.pause(); tell(false, v.currentTime); } }, [locked, play, tell]);
  const seek = useCallback((t: number) => { const v = video.current; if (!v || locked) return; v.currentTime = Math.max(0, Math.min(v.duration || t, t)); setTime(v.currentTime); setCountdown(null); tell(!v.paused, v.currentTime); }, [locked, tell]);
  const fullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (shell.current?.requestFullscreen) void shell.current.requestFullscreen().catch(() => {});
    else (video.current as IosVideo | null)?.webkitEnterFullscreen?.();
  }, []);
  const pip = () => { if (document.pictureInPictureElement) void document.exitPictureInPicture(); else void video.current?.requestPictureInPicture?.().catch(() => {}); };
  const setVol = (n: number) => { const v = video.current!; v.volume = n; v.muted = n === 0; };
  const chooseLevel = (id: number) => { if (hls.current) hls.current.currentLevel = id; setLevel(id); };
  const chooseAudio = (id: number) => { const at = (video.current as IosVideo).audioTracks; if (hls.current) hls.current.audioTrack = id; else if (at) for (let i = 0; i < at.length; i++) at[i]!.enabled = i === id; setAudio(id); };
  const chooseSub = (id: number) => { const h = hls.current; if (h) { h.subtitleDisplay = id >= 0; h.subtitleTrack = id; } else [...video.current!.textTracks].forEach((t, i) => { t.mode = i === id ? "showing" : "disabled"; }); setSub(id); };
  const goNext = useCallback(() => { if (p.nextHref) { save(); router.push(p.nextHref); } }, [p.nextHref, router, save]);

  // ── Tastiera ──
  const [idleKey, setIdleKey] = useState(0);
  const wake = useCallback(() => { setIdle(false); setIdleKey((k) => k + 1); }, []);
  useEffect(() => { if (!playing || panel) return; const t = setTimeout(() => setIdle(true), 3000); return () => clearTimeout(t); }, [idleKey, playing, panel]);
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const t = e.target as HTMLElement, v = video.current;
    if (!v || e.ctrlKey || e.metaKey || e.altKey || t.closest("input:not([type=range]),textarea,select,[contenteditable],dialog")) return;
    const k = e.key.toLowerCase(), act: Record<string, () => void> = {
      k: toggle, f: fullscreen, m: () => { v.muted = !v.muted; }, j: () => seek(v.currentTime - 10), l: () => seek(v.currentTime + 10), arrowleft: () => seek(v.currentTime - 5), arrowright: () => seek(v.currentTime + 5),
      arrowup: () => setVol(Math.min(1, v.volume + 0.1)), arrowdown: () => setVol(Math.max(0, v.volume - 0.1)), c: () => chooseSub(sub >= 0 ? -1 : (subs.find((s) => s.lang.startsWith(prefSubs))?.id ?? subs[0]?.id ?? -1)), n: () => { if (e.shiftKey) goNext(); }, escape: () => setPanel(false), " ": toggle,
    };
    if (k === " " && t.closest("button,a,summary")) return;
    if ((k === "arrowup" || k === "arrowdown") && !shell.current?.contains(t)) return;
    if (act[k]) { e.preventDefault(); act[k]!(); wake(); }
  });
  useEffect(() => { const f = (e: KeyboardEvent) => onKey(e), g = () => setFull(Boolean(document.fullscreenElement)); document.addEventListener("keydown", f); document.addEventListener("fullscreenchange", g); return () => { document.removeEventListener("keydown", f); document.removeEventListener("fullscreenchange", g); }; }, []);

  // ── Controlli del sistema (schermata di blocco, cuffie) ──
  const media = useEffectEvent((a: "toggle" | "back" | "fwd") => { const v = video.current; if (!v) return; if (a === "toggle") toggle(); else seek(v.currentTime + (a === "back" ? -10 : 10)); });
  const { title, subtitle } = p;
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: subtitle, artist: title, album: "ANIMENITROX" });
    for (const [k, a] of [["play", "toggle"], ["pause", "toggle"], ["seekbackward", "back"], ["seekforward", "fwd"]] as const) try { navigator.mediaSession.setActionHandler(k, () => media(a)); } catch { /* azione non supportata */ }
  }, [title, subtitle]);

  // ── Visione di gruppo: allinea chi segue ──
  const sync = p.party?.sync ?? null;
  const align = useEffectEvent(() => {
    const v = video.current;
    if (!v || !sync || p.party?.host || !ready) return;
    const target = sync.position + (sync.playing ? (Date.now() - sync.at) / 1000 : 0);
    if (Math.abs(v.currentTime - target) > (sync.playing ? 1.5 : 0.3)) v.currentTime = Math.min(target, (v.duration || target + 1) - 0.2);
    if (sync.playing && v.paused && !v.ended) play(); else if (!sync.playing && !v.paused) v.pause();
  });
  useEffect(() => { align(); }, [sync?.version, ready]);
  useEffect(() => { if (!locked) return; const t = setInterval(() => align(), 4000); return () => clearInterval(t); }, [locked]);

  // ── Prossimo episodio ──
  useEffect(() => { if (countdown === null) return; if (countdown <= 0) { goNext(); return; } const t = setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000); return () => clearTimeout(t); }, [countdown, goNext]);
  const skipped = useRef(false);
  const onTime = () => {
    const v = video.current!, d = v.currentTime - lastT.current;
    if (d > 0 && d < 1.5) seen.current += d / (v.playbackRate || 1);
    lastT.current = v.currentTime; setTime(v.currentTime);
    if (v.buffered.length) setBuffered(v.buffered.end(v.buffered.length - 1));
    if (seen.current >= 10) save();
    if (p.prefs.autoSkip && !skipped.current && p.intro && !locked && v.currentTime >= p.intro[0] && v.currentTime < p.intro[1] - 1) { skipped.current = true; seek(p.intro[1]); }
  };
  const within = (r: [number, number] | null) => r !== null && time >= r[0] && time < r[1] - 0.5;
  const show = !playing || !idle || panel || countdown !== null, pct = (n: number) => `${dur ? Math.min(100, (n / dur) * 100) : 0}%`;
  const btn = "grid size-11 place-items-center rounded-full hover:bg-white/15 disabled:opacity-40";

  return (
    <div ref={shell} data-testid="player" data-ready={ready} className={`group relative isolate aspect-video w-full overflow-hidden bg-black text-white ${full ? "" : "lg:rounded-lg"} ${show ? "" : "cursor-none"}`} onPointerMove={wake} onPointerDown={wake} onFocus={wake}>
      <video ref={video} playsInline className="size-full" aria-label={`${p.title}, ${p.subtitle}`} onClick={() => { if (matchMedia("(hover: hover)").matches) toggle(); else if (show && playing) setIdle(true); }}
        onDoubleClick={fullscreen} onPlay={() => setPlaying(true)} onPause={() => { setPlaying(false); save(); }} onTimeUpdate={onTime} onDurationChange={(e) => setDur(e.currentTarget.duration || 0)} onWaiting={() => setWaiting(true)} onPlaying={() => { setWaiting(false); setError(null); }} onCanPlay={() => setWaiting(false)}
        onVolumeChange={(e) => { setMuted(e.currentTarget.muted); setVolume(e.currentTarget.volume); }} onRateChange={(e) => setSpeed(e.currentTarget.playbackRate)} onSeeking={() => { lastT.current = video.current!.currentTime; }}
        onError={() => { if (!hls.current && video.current?.getAttribute("src")) setError(tr("Il video non risponde.")); }} onEnded={() => { save(); if (autoplay && p.nextHref && !p.party) setCountdown(8); }} />
      {!playing && time < 1 && !waiting && <div aria-hidden className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-60" style={{ backgroundImage: `url("${p.art}")` }} />}
      {waiting && !error && <div className="pointer-events-none absolute inset-0 grid place-items-center"><span role="status" aria-label={tr("Caricamento")} className="size-12 animate-spin rounded-full border-4 border-white/25 border-t-white" /></div>}
      {!playing && !waiting && !error && countdown === null && <button type="button" onClick={locked ? play : toggle} aria-label={locked ? tr("Entra nella riproduzione") : tr("Riproduci")} disabled={!ready || (locked && !blocked)} className="absolute left-1/2 top-1/2 grid size-18 -translate-1/2 place-items-center rounded-full bg-koi text-koi-ink transition-transform hover:scale-105 disabled:opacity-40"><Icon name="play" size={34} /></button>}
      {error && <div role="alert" className="absolute inset-0 grid place-content-center gap-4 bg-black/80 p-6 text-center"><p>{error}</p><button type="button" className="btn btn-koi mx-auto" onClick={() => { if (error.includes("scaduto")) window.location.reload(); else { setError(null); setReady(false); setAttempt((a) => a + 1); } }}>{tr("Riprova")}</button></div>}
      {countdown !== null && p.nextHref && <div className="absolute inset-0 grid place-content-center gap-4 bg-black/80 text-center"><p className="text-lg">{tr("Prossimo episodio tra")} {countdown}</p><div className="flex justify-center gap-3"><button type="button" className="btn btn-koi" onClick={goNext}>{tr("Guarda ora")}</button><button type="button" className="btn btn-ghost" onClick={() => setCountdown(null)}>{tr("Resta qui")}</button></div></div>}

      <div className={`pointer-events-none absolute inset-0 flex flex-col justify-end transition-opacity duration-300 ${show ? "opacity-100" : "opacity-0"}`}>
        <div className="mb-3 flex justify-end gap-2 px-4 [&>*]:pointer-events-auto">
          {resumed && playing && time > 2 && time < p.startAt + 12 && !locked && <button type="button" className="btn btn-sm bg-black/70 hover:bg-black" onClick={() => { seek(0); setResumed(false); }}><Icon name="back" size={16} />{tr("Ricomincia da capo")}</button>}
          {within(p.intro) && !locked && <button type="button" className="btn btn-sm bg-paper text-abyss" onClick={() => seek(p.intro![1])}>{tr("Salta la sigla")}</button>}
          {within(p.outro) && !locked && <><button type="button" className="btn btn-sm bg-paper text-abyss" onClick={() => seek(p.outro![1])}>{tr("Salta i titoli di coda")}</button>{p.nextHref && !p.party && <button type="button" className="btn btn-sm btn-koi" onClick={goNext}>{tr("Prossimo episodio")}</button>}</>}
        </div>
        <div className="pointer-events-auto bg-gradient-to-t from-black/90 to-transparent px-2 pb-1.5 pt-6 sm:px-4">
          <div className="relative flex h-6 items-center">
            <div className="absolute inset-x-0 h-1.5 overflow-hidden rounded bg-white/25"><div className="absolute h-full bg-white/35" style={{ width: pct(buffered) }} /><div className="absolute h-full bg-koi" style={{ width: pct(time) }} />{[p.intro, p.outro].map((r, i) => r && <span key={i} className="absolute h-full bg-mint/60" style={{ left: pct(r[0]), width: pct(r[1] - r[0]) }} />)}</div>
            <input type="range" min={0} max={Math.max(1, Math.floor(dur))} step={1} value={Math.floor(time)} disabled={locked} aria-label={tr("Posizione nel video")} aria-valuetext={`${clock(time)} di ${clock(dur)}`} onChange={(e) => seek(Number(e.target.value))}
              className="relative h-6 w-full cursor-pointer appearance-none bg-transparent disabled:cursor-not-allowed [&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-paper [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-paper" />
          </div>
          <div className="flex items-center">
            <button type="button" className={btn} onClick={toggle} disabled={locked || !ready} aria-label={playing ? tr("Pausa") : tr("Riproduci")}><Icon name={playing ? "pause" : "play"} size={24} /></button>
            {p.prevHref && !p.party && <button type="button" className={`${btn} max-sm:hidden`} aria-label={tr("Episodio precedente")} onClick={() => { save(); router.push(p.prevHref!); }}><Icon name="prev" /></button>}
            {p.nextHref && !p.party && <button type="button" className={btn} aria-label={tr("Episodio successivo")} onClick={goNext}><Icon name="next" /></button>}
            <button type="button" className={btn} aria-label={muted ? tr("Attiva l'audio") : tr("Disattiva l'audio")} onClick={() => { video.current!.muted = !muted; }}><Icon name={muted ? "mute" : "volume"} /></button>
            <input type="range" min={0} max={1} step={0.05} value={muted ? 0 : volume} aria-label={tr("Volume")} onChange={(e) => setVol(Number(e.target.value))} className="hidden w-20 accent-paper md:block" />
            <span className="ml-2 whitespace-nowrap text-sm tabular-nums">{clock(time)} / {clock(dur)}</span>
            <span className="ml-auto" />
            <button type="button" className={btn} aria-label={tr("Impostazioni video")} aria-expanded={panel} onClick={() => setPanel(!panel)}><Icon name="gear" /></button>
            <button type="button" className={`${btn} max-sm:hidden`} aria-label={tr("Finestra nella finestra")} onClick={pip}><Icon name="pip" /></button>
            <button type="button" className={btn} aria-label={full ? tr("Esci da schermo intero") : tr("Schermo intero")} onClick={fullscreen}><Icon name="full" /></button>
          </div>
        </div>
      </div>
      {panel && <div role="dialog" aria-label={tr("Impostazioni video")} className="absolute bottom-16 right-2 z-10 grid max-h-[calc(100%-5rem)] w-64 gap-3 overflow-y-auto rounded-md border border-line bg-deep p-4 text-sm sm:right-4 [&_select]:field [&_select]:!min-h-9 [&_select]:!py-1 [&_select]:!text-sm">
        {levels.length > 1 && <label>{tr("Qualità")}<select value={level} onChange={(e) => chooseLevel(Number(e.target.value))}><option value={-1}>{tr("Automatica")}{level < 0 && autoLabel ? ` (${autoLabel})` : ""}</option>{levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>}
        {audios.length > 1 && <label>{tr("Audio")}<select value={audio} onChange={(e) => chooseAudio(Number(e.target.value))}>{audios.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>}
        {subs.length > 0 && <label>{tr("Sottotitoli")}<select value={sub} onChange={(e) => chooseSub(Number(e.target.value))}><option value={-1}>{tr("Disattivati")}</option>{subs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>}
        {!locked && <label>{tr("Velocità")}<select value={speed} onChange={(e) => { video.current!.playbackRate = Number(e.target.value); }}>{SPEEDS.map((s) => <option key={s} value={s}>{s === 1 ? tr("Normale") : `${String(s).replace(".", ",")}×`}</option>)}</select></label>}
        {!p.party && <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-koi" checked={autoplay} onChange={(e) => setAutoplay(e.target.checked)} />{tr("Episodio successivo automatico")}</label>}
      </div>}
    </div>
  );
}
