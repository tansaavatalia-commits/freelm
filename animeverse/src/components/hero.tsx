"use client";
import { useTr } from "#i18n";
import Image from "next/image";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { youtubeThumb } from "@/lib/youtube";

/** Vetrina: le schede arrivano già renderizzate dal server; qui solo il cambio, con pausa e rispetto di "riduci movimento". */
export function HeroStage({ slides }: { slides: { key: string; title: string; art: string; video: string | null; node: ReactNode }[] }) { const tr = useTr();
  const [at, setAt] = useState(0), hold = useRef(false);
  useEffect(() => {
    if (slides.length < 2 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => { if (!hold.current && !document.hidden) setAt((i) => (i + 1) % slides.length); }, 9000);
    return () => clearInterval(t);
  }, [slides.length]);
  const set = (v: boolean) => () => { hold.current = v; };
  return (
    <section aria-roledescription={tr("vetrina")} aria-label={tr("In primo piano")} className="relative h-[min(82svh,46rem)] min-h-[36rem] overflow-hidden" onMouseEnter={set(true)} onMouseLeave={set(false)} onFocus={set(true)} onBlur={set(false)}>
      {slides.map((s, i) => <div key={s.key} aria-hidden={i !== at} inert={i !== at} className={`absolute inset-0 transition-opacity duration-700 ${i === at ? "opacity-100" : "opacity-0"}`}>{s.node}</div>)}
      {slides.length > 1 && <div className="wrap absolute inset-x-0 bottom-6 z-10 flex justify-start gap-2 lg:justify-end">{slides.map((s, i) => (
        <button key={s.key} type="button" onClick={() => setAt(i)} aria-label={tr("Mostra {0}", s.title)} aria-current={i === at} className="group h-9 w-9 overflow-hidden rounded border-2 border-transparent opacity-60 transition hover:opacity-100 aria-[current=true]:border-paper aria-[current=true]:opacity-100 lg:h-16 lg:w-28">
          {s.video ? <Image src={youtubeThumb(s.video)} alt="" width={128} height={72} className="size-full object-cover" /> :
          // eslint-disable-next-line @next/next/no-img-element
          <img src={s.art} alt="" className="size-full object-cover" />}</button>))}</div>}
    </section>
  );
}
