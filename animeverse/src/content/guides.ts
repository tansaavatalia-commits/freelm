import { PART_1 } from "./guides-1";
import { PART_2 } from "./guides-2";

export type Topic = "Where to start" | "Watch order" | "Lists" | "Classics" | "Basics";
export type Guide = { slug: string; title: string; description: string; topic: Topic; date: string; body: string };
export const TOPICS: Topic[] = ["Lists", "Where to start", "Watch order", "Classics", "Basics"];
export const GUIDES: Guide[] = [...PART_2, ...PART_1];

export type Block = { kind: "h2"; text: string } | { kind: "p"; text: string } | { kind: "ul"; items: string[] } | { kind: "ol"; items: string[] } | { kind: "watch"; slugs: string[] };
/** Righe vuote separano i blocchi. Un elenco "1." o "-" e una riga "@slug slug" sono blocchi a sé. */
export function blocks(body: string): Block[] {
  return body.trim().split(/\n\s*\n/).map((raw): Block => {
    const t = raw.trim(), lines = t.split("\n");
    if (t.startsWith("## ")) return { kind: "h2", text: t.slice(3) };
    if (t.startsWith("@")) return { kind: "watch", slugs: t.slice(1).split(/\s+/) };
    if (lines.every((l) => l.startsWith("- "))) return { kind: "ul", items: lines.map((l) => l.slice(2)) };
    if (lines.every((l) => /^\d+\. /.test(l))) return { kind: "ol", items: lines.map((l) => l.replace(/^\d+\. /, "")) };
    return { kind: "p", text: lines.join(" ") };
  });
}
/** Dove va l'annuncio: prima del blocco più vicino a metà testo che segue un paragrafo o un elenco, mai accanto alle schede da guardare. Se non c'è posto, in fondo al testo. */
export function adSpot(b: Block[]): number {
  const quiet = (x?: Block) => x !== undefined && x.kind !== "watch" && x.kind !== "h2";
  return b.map((_, i) => i).filter((i) => i > 2 && quiet(b[i - 1]) && (quiet(b[i]) || b[i]!.kind === "h2")).sort((x, y) => Math.abs(x - b.length / 2) - Math.abs(y - b.length / 2))[0] ?? b.length;
}
export type Span = { text: string; bold?: boolean; em?: boolean; href?: string };
export function spans(text: string): Span[] {
  return text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/).filter(Boolean).map((t) => {
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(t);
    return link ? { text: link[1]!, href: link[2]! } : t.startsWith("**") ? { text: t.slice(2, -2), bold: true } : t.length > 2 && t.startsWith("*") && t.endsWith("*") ? { text: t.slice(1, -1), em: true } : { text: t };
  });
}
export const words = (g: Guide) => g.body.split(/\s+/).filter((w) => /[a-z]/i.test(w) && !w.startsWith("@")).length;
export const slugsIn = (g: Guide) => [...new Set(blocks(g.body).flatMap((b) => (b.kind === "watch" ? b.slugs : [])))];
