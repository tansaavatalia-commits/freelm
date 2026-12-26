/** Due lingue, un solo codice: la chiave è il testo italiano, `en*.json` contiene l'inglese. "{0}", "{1}"… sono i valori inseriti. */
export type Lang = "en" | "it";
export type Tr = ((text: string, ...args: unknown[]) => string) & { lang: Lang };
type Dict = Record<string, string>;

const fill = (s: string, args: unknown[]) => (args.length ? s.replace(/\{(\d)\}/g, (_, i: string) => String(args[Number(i)] ?? "")) : s);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function makeTr(lang: Lang, dict: Dict): Tr {
  let patterns: [RegExp, string][] | null = null;
  /** Messaggi già composti (errori, avvisi salvati): si riconoscono dal modello con "{0}". */
  const composed = (s: string) => {
    patterns ??= Object.entries(dict).filter(([k]) => k.includes("{0}") && /\p{L}{3}/u.test(k)).sort(([a], [b]) => b.length - a.length).map(([k, v]) => [new RegExp(`^${esc(k).replace(/\\\{\d\\\}/g, "([\\s\\S]*?)")}$`), v]);
    for (const [re, v] of patterns) { const m = re.exec(s); if (m) return fill(v, m.slice(1).map((x) => dict[x] ?? x)); }
    return s;
  };
  const tr = (s: string, ...args: unknown[]) => (lang === "it" ? fill(s, args) : s in dict ? fill(dict[s]!, args) : args.length ? fill(s, args) : composed(s));
  return Object.assign(tr, { lang });
}
