"use client";
import { useTr } from "#i18n";
import { useEffect, useState } from "react";

type InstallEvent = Event & { prompt: () => Promise<void> };
/** Registra il service worker e propone l'installazione solo quando il browser la consente. */
export function Pwa() { const tr = useTr();
  const [ev, setEv] = useState<InstallEvent | null>(null);
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => {});
    const on = (e: Event) => { e.preventDefault(); try { if (localStorage.getItem("av:installa") === "no") return; } catch { /* storage bloccato */ } setEv(e as InstallEvent); };
    window.addEventListener("beforeinstallprompt", on);
    return () => window.removeEventListener("beforeinstallprompt", on);
  }, []);
  if (!ev) return null;
  const close = () => { try { localStorage.setItem("av:installa", "no"); } catch { /* storage bloccato */ } setEv(null); };
  return <div role="region" aria-label={tr("Installa l'app")} className="fixed inset-x-4 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-md items-center gap-3 rounded-lg border border-line bg-deep p-3 shadow-2xl lg:bottom-6 lg:left-auto lg:right-6"><p className="flex-1 text-sm">{tr("Aggiungi ANIMENITROX alla schermata Home.")}</p><button type="button" className="btn btn-koi btn-sm" onClick={() => { void ev.prompt(); setEv(null); }}>{tr("Installa")}</button><button type="button" className="btn btn-sm btn-ghost" onClick={close}>{tr("No")}</button></div>;
}
