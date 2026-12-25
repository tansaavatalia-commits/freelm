import { env } from "../env";
import { withActor } from "../db";

/** Client minimo per qualsiasi endpoint compatibile OpenAI. Nessun SDK: cambiare fornitore è una variabile d'ambiente. */
export class AiError extends Error {}
export const aiConfigured = () => Boolean(env().AI_BASE_URL && env().AI_MODEL.length);
export const embeddingsConfigured = () => Boolean(env().AI_BASE_URL && env().AI_EMBEDDING_MODEL);

export type AiSettings = { enabled: boolean; dailyFree: number; dailyPremium: number };
export const aiSettings = () => withActor(null, async (tx): Promise<AiSettings> => ({ enabled: true, dailyFree: 15, dailyPremium: 150, ...(await tx.one<{ value: Partial<AiSettings> }>("select value from settings where key='ai'"))?.value }));
export const aiEnabled = async () => aiConfigured() && (await aiSettings()).enabled;

async function post<T>(path: string, body: object, ms: number): Promise<T> {
  const { AI_BASE_URL, AI_API_KEY } = env();
  const r = await fetch(`${AI_BASE_URL!.replace(/\/$/, "")}${path}`, {
    method: "POST", signal: AbortSignal.timeout(ms), body: JSON.stringify(body),
    headers: { "content-type": "application/json", ...(AI_API_KEY ? { authorization: `Bearer ${AI_API_KEY}` } : {}) },
  });
  if (!r.ok) throw new AiError(`HTTP ${r.status}`);
  return (await r.json()) as T;
}
export type Msg = { role: "system" | "user" | "assistant"; content: string };
/** Prova i modelli configurati in ordine entro un tempo totale massimo. */
export async function chat(messages: Msg[], o: { maxTokens?: number; temperature?: number; deadlineMs?: number } = {}): Promise<{ text: string; model: string }> {
  if (!aiConfigured()) throw new AiError("AI non configurata");
  const end = Date.now() + (o.deadlineMs ?? 25_000), errors: string[] = [];
  for (const model of env().AI_MODEL) {
    const left = end - Date.now();
    if (left < 1500) break;
    try {
      const d = await post<{ choices?: { message?: { content?: string | null } }[]; error?: { message?: string } }>("/chat/completions",
        { model, messages, max_tokens: o.maxTokens ?? 900, temperature: o.temperature ?? 0.3 }, left);
      const text = d.choices?.[0]?.message?.content?.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
      if (text) return { text, model };
      errors.push(`${model}: ${d.error?.message ?? "risposta vuota"}`);
    } catch (e) { errors.push(`${model}: ${(e as Error).message}`); }
  }
  console.warn("[ai]", errors.join(" | "));
  throw new AiError(errors.join(" | ") || "tempo scaduto");
}
/** Estrae il primo oggetto JSON anche se il modello lo avvolge in testo o in un blocco di codice. */
export function parseJson(text: string): unknown {
  const from = text.indexOf("{");
  for (let to = text.lastIndexOf("}"); from >= 0 && to > from; to = text.lastIndexOf("}", to - 1)) {
    try { return JSON.parse(text.slice(from, to + 1)); } catch { /* prova un blocco più corto */ }
  }
  throw new AiError("JSON non valido");
}
export async function embed(input: string[]): Promise<number[][]> {
  const d = await post<{ data: { index: number; embedding: number[] }[] }>("/embeddings", { model: env().AI_EMBEDDING_MODEL, input }, 60_000);
  if (d.data?.length !== input.length) throw new AiError("numero di vettori inatteso");
  return d.data.sort((a, b) => a.index - b.index).map((x) => x.embedding);
}
