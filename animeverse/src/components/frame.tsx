"use client";
import Image from "next/image";
import { useState } from "react";
import { youtubeThumb } from "@/lib/youtube";

/** Immagine ufficiale del video. Quella grande non esiste per tutti: se manca si usa la piccola, e se manca anche quella resta l'illustrazione che sta sotto. */
export function Frame({ video, big, alt, sizes, priority }: { video: string; big?: boolean; alt: string; sizes: string; priority?: boolean }) {
  const [size, setSize] = useState<"hq720" | "mq" | null>(big ? "hq720" : "mq");
  const next = () => setSize((s) => (s === "hq720" ? "mq" : null));
  // L'errore può arrivare prima che la pagina diventi interattiva: per questo si guarda anche l'immagine già caricata.
  return size && <Image key={size} ref={(el) => { if (el?.complete && el.naturalWidth === 0) next(); }} onError={next} src={youtubeThumb(video, size)} alt={alt} fill sizes={sizes} preload={priority} className="object-cover" />;
}
