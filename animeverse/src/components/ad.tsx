"use client";
import Script from "next/script";
import { useEffect, useRef } from "react";
import { useTr } from "#i18n";

/** Riquadro AdSense. Lo spazio è riservato in anticipo, così la pagina non salta quando l'annuncio arriva. */
export function AdUnit({ client, slot, nonce }: { client: string; slot: string; nonce?: string }) {
  const tr = useTr(), done = useRef(false);
  useEffect(() => { if (done.current) return; done.current = true; const w = window as unknown as { adsbygoogle?: object[] }; (w.adsbygoogle ??= []).push({}); }, []);
  return <aside aria-label={tr("Pubblicità")} data-testid="annuncio" className="wrap mt-12"><p className="mb-1.5 text-xs text-mist">{tr("Pubblicità")}</p><div className="min-h-70 overflow-hidden">
    <Script id="adsense" src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${client}`} strategy="afterInteractive" crossOrigin="anonymous" nonce={nonce} />
    <ins className="adsbygoogle block" data-ad-client={client} data-ad-slot={slot} data-ad-format="auto" data-full-width-responsive="true" /></div></aside>;
}
