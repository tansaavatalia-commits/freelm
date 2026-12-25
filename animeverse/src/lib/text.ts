export const slugify = (s: string) =>
  s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "");

/** Taglia a fine frase entro `max` caratteri. */
export function clip(s: string, max: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max), dot = cut.lastIndexOf(". ");
  return dot > max * 0.5 ? cut.slice(0, dot + 1) : cut.slice(0, cut.lastIndexOf(" ")) + "…";
}
export const norm = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const seasonOf = (month: number) => (["WINTER", "SPRING", "SUMMER", "FALL"] as const)[Math.floor((month - 1) / 3)]!;
/** Solo percorsi interni: niente "//sito", "/\\sito" o tabulazioni che il browser scarta. */
export const localPath = (v?: string | null) => (v && /^\/(?![/\\])[^\u0000-\u001f\\]*$/.test(v) ? v : "/");
