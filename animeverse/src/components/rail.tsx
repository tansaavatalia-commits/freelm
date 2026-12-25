"use client";
import { useRef, type ReactNode } from "react";
import { Icon } from "./icons";

export function RailScroller({ children, label, className = "" }: { children: ReactNode; label: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const move = (d: number) => ref.current?.scrollBy({ left: d * ref.current.clientWidth * 0.85, behavior: "smooth" });
  return (
    <div className="group/rail relative">
      <div ref={ref} role="group" aria-label={label} className={`rail ${className}`}>{children}</div>
      {([-1, 1] as const).map((d) => <button key={d} type="button" tabIndex={-1} aria-hidden onClick={() => move(d)} className={`absolute top-1/3 hidden size-11 place-items-center rounded-full bg-paper text-abyss opacity-0 transition-opacity group-hover/rail:opacity-100 [@media(hover:hover)]:lg:grid ${d < 0 ? "left-3" : "right-3"}`}><Icon name={d < 0 ? "left" : "right"} /></button>)}
    </div>
  );
}
