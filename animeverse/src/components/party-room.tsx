"use client";
import { useTr } from "#i18n";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { PartyState } from "@/server/party";
import { endParty, leaveParty } from "@/actions/party";
import { Player, type PlayerProps } from "./player";
import { CallButton } from "./form";

type Sync = { playing: boolean; position: number; at: number; version: number };
const toSync = (s: PartyState): Sync => ({ playing: s.isPlaying, position: s.position, at: Date.now(), version: s.version });
export function PartyRoom({ initial, me, link, player }: { initial: PartyState; me: string; link: string; player: PlayerProps }) { const tr = useTr();
  const [state, setState] = useState(initial), [sync, setSync] = useState<Sync | null>(null), [text, setText] = useState(""), [note, setNote] = useState(""), [live, setLive] = useState(false);
  const last = useRef(initial.messages.at(-1)?.id ?? 0), busy = useRef(false), again = useRef(false), box = useRef<HTMLUListElement>(null), url = `/api/party/${initial.id}`, host = initial.hostId === me;
  const pull = useCallback(async () => {
    if (busy.current) { again.current = true; return; }
    busy.current = true;
    try {
      do {
        again.current = false;
        const r = await fetch(`${url}?after=${last.current}`);
        if (!r.ok) { if (r.status === 404 || r.status === 401) setState((s) => ({ ...s, ended: true })); return; }
        const s = (await r.json()) as PartyState;
        last.current = s.messages.at(-1)?.id ?? last.current;
        setState((o) => ({ ...s, messages: [...o.messages, ...s.messages.filter((m) => !o.messages.some((x) => x.id === m.id))].slice(-200) }));
        setSync((o) => (o && o.version === s.version ? o : toSync(s)));
      } while (again.current);
    } catch { /* rete assente: riprova al prossimo giro */ } finally { busy.current = false; }
  }, [url]);
  useEffect(() => {
    const es = new EventSource(`${url}/stream`);
    es.onopen = () => setLive(true); es.onmessage = () => void pull(); es.onerror = () => setLive(false);
    const t = setInterval(() => void pull(), 15_000); // rete di sicurezza e presenza
    return () => { es.close(); clearInterval(t); };
  }, [url, pull]);
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [state.messages.length]);
  const post = useCallback(async (b: object) => { const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).catch(() => null); const e = r?.ok ? "" : ((await r?.json().catch(() => null))?.error ?? tr("Connessione assente.")); setNote(e); return !e; }, [url]);
  const onControl = useCallback((isPlaying: boolean, position: number) => void post({ type: "control", isPlaying, position }), [post]);
  const send = async (e: FormEvent) => { e.preventDefault(); const b = text.trim(); if (!b) return; setText(""); if (!(await post({ type: "message", body: b }))) setText(b); };
  const online = state.members.filter((m) => m.online);
  if (state.ended) return <div className="wrap py-20 text-center"><h1 className="display text-3xl">{tr("La stanza è chiusa")}</h1><p className="mt-3"><a className="link" href={`/guarda/${player.episodeId}`}>{tr("Continua a guardare da solo")}</a></p></div>;
  return (
    <div className="mx-auto grid w-full max-w-[100rem] items-start gap-5 lg:grid-cols-[1fr_22rem] lg:px-8 lg:pt-6">
      <div className="min-w-0"><Player {...player} party={{ host, sync, onControl }} />
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 lg:px-0"><div><h1 className="text-xl font-semibold">{player.title}</h1><p className="text-mist">{player.subtitle}</p></div><div className="flex flex-wrap items-center gap-2"><button type="button" className="btn btn-koi btn-sm" onClick={async () => { try { if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ title: tr("Guardiamolo insieme"), url: link }); else { await navigator.clipboard.writeText(link); setNote(tr("Link copiato.")); } } catch { setNote(link); } }}>{tr("Invita")}</button><span className="text-sm text-mist">{tr("Codice")} {state.code}</span>
          {host ? <CallButton action={endParty} input={{ id: state.id }} confirm={tr("Chiudere la stanza per tutti?")}>{tr("Chiudi la stanza")}</CallButton> : <CallButton action={leaveParty} input={{ id: state.id }}>{tr("Esci")}</CallButton>}</div></div>
        <p className="px-4 pt-2 text-sm text-mist lg:px-0">{host ? tr("Comandi tu: pausa e posizione valgono per tutti.") : tr("Comanda chi ospita: il video si allinea da solo.")}{!live && tr(" Riconnessione in corso…")}</p></div>
      <aside aria-label={tr("Chat della stanza")} className="mx-4 flex h-[28rem] flex-col rounded-lg bg-deep lg:mx-0 lg:h-[min(44rem,calc(100dvh-8rem))]">
        <p className="border-b border-line px-4 py-3 text-sm"><span className="font-semibold">{online.length === 1 ? tr("Sei solo, per ora") : `${online.length} presenti`}</span> <span className="text-mist">{online.map((m) => m.name).join(", ")}</span></p>
        <ul ref={box} aria-live="polite" className="flex-1 space-y-2.5 overflow-y-auto p-4">{state.messages.map((m) => <li key={m.id} className="[overflow-wrap:anywhere]"><span className="font-semibold" style={{ color: `oklch(.82 .1 ${state.members.find((x) => x.id === m.userId)?.hue ?? 200})` }}>{m.name}</span> {m.body}</li>)}{!state.messages.length && <li className="text-mist">{tr("Nessun messaggio.")}</li>}</ul>
        <p role="status" className="px-4 text-sm text-mist empty:hidden">{note}</p>
        <form onSubmit={(e) => void send(e)} className="flex gap-2 p-3"><input aria-label={tr("Messaggio")} className="field" value={text} maxLength={500} onChange={(e) => setText(e.target.value)} placeholder={tr("Scrivi in chat")} autoComplete="off" /><button className="btn btn-koi">{tr("Invia")}</button></form>
      </aside>
    </div>
  );
}
