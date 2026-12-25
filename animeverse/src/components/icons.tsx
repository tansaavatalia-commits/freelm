const P = {
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm5 12 4.5 4.5", home: "M4 11 12 4l8 7v9h-5v-6H9v6H4z", grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z", calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  chat: "M4 5h16v11H9l-5 4z", user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-8 8c1-4 4-5.500 8-5.500s7 1.500 8 5.500", bell: "M6 16V11a6 6 0 0 1 12 0v5l1.500 2h-15zM10 21h4", play: "M7 4.500v15l12-7.500z", pause: "M7 5h3.500v14H7zM13.500 5H17v14h-3.500z",
  plus: "M12 5v14M5 12h14", check: "M5 12.500 10 17l9-10", heart: "M12 20S4 15 4 9.200A4.200 4.200 0 0 1 12 7.500a4.200 4.200 0 0 1 8 1.700C20 15 12 20 12 20Z", star: "m12 4 2.500 5.200 5.700.700-4.200 3.900 1.100 5.700L12 16.700 6.900 19.500 8 13.800 3.800 9.900l5.700-.700z",
  left: "m14.500 5-7 7 7 7", right: "m9.500 5 7 7-7 7", down: "m5 9 7 7 7-7", close: "M6 6l12 12M18 6 6 18", lock: "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3", list: "M4 6h16M4 12h16M4 18h10", spark: "M12 3c.800 5.200 3.800 8.200 9 9-5.200.800-8.200 3.800-9 9-.800-5.200-3.800-8.200-9-9 5.200-.800 8.200-3.800 9-9Z",
  flag: "M6 21V4h11l-2 4 2 4H6", next: "M6 5v14l9-7zM17.500 5v14", prev: "M18 5v14l-9-7zM6.500 5v14", full: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5", pip: "M3 5h18v14H3zM12 12h7v5h-7z", volume: "M4 9.500v5h3.500L12 19V5L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11", mute: "M4 9.500v5h3.500L12 19V5L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5",
  gear: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm0-6v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.200 2.200M16.200 16.200l2.200 2.200M18.400 5.600l-2.200 2.200M7.800 16.200l-2.200 2.200", cc: "M3 5h18v14H3zM10.500 10.500a2 2 0 1 0 0 3M17 10.500a2 2 0 1 0 0 3", group: "M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7Zm-6 8c.700-3.500 3-5 6-5s5.300 1.500 6 5M16 4.500a3.500 3.500 0 0 1 0 6.500M17.500 14.300c1.900.600 3 2.200 3.500 4.700", filter: "M4 6h16M7 12h10M10 18h4", back: "M4 5v6h6M4.500 11a8 8 0 1 1-.300 4", shuffle: "M4 7h3c5 0 5 10 10 10h3M4 17h3c1.700 0 2.800-1.100 3.700-2.600M13.300 9.600C14.200 8.100 15.300 7 17 7h3M17.500 4.500 20 7l-2.500 2.500M17.500 14.500 20 17l-2.500 2.500",
} as const;
export type IconName = keyof typeof P;
const SOLID = new Set<IconName>(["play", "pause", "spark", "next", "prev"]);
export function Icon({ name, size = 20, fill, className = "" }: { name: IconName; size?: number; fill?: boolean; className?: string }) {
  const solid = fill ?? SOLID.has(name);
  return <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill={solid ? "currentColor" : "none"} stroke="currentColor" strokeWidth={solid ? 1 : 1.8} strokeLinejoin="round" strokeLinecap="round" className={`shrink-0 ${className}`}><path d={P[name]} /></svg>;
}
/** Marchio: la luna sull'acqua. */
export const Mark = ({ size = 26 }: { size?: number }) => (
  <svg aria-hidden width={size} height={size} viewBox="0 0 32 32"><circle cx="16" cy="13" r="10" fill="#ff5a6e" /><path d="M1 19q3.750-4 7.500 0t7.500 0 7.500 0 7.500 0v3q-3.750 4-7.500 0t-7.500 0-7.500 0T1 22z" fill="#f4efe3" /><path d="M5 27q2.750-2.500 5.500 0t5.500 0 5.500 0 5.500 0" fill="none" stroke="#7be0c8" strokeWidth="2" strokeLinecap="round" /></svg>
);
