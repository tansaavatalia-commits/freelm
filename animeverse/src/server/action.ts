import { refresh } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import { getTr } from "@/i18n/server";
import { publicError } from "./errors";
import type { ActionState, CallResult } from "@/lib/action-state";

const first = async (e: z.ZodError) => (await getTr())(e.issues[0]!.message);
const failure = async (e: unknown) => ({ error: (await getTr())(publicError(e).message) });
/** Azione per <ActionForm>: valida i campi, traduce gli errori, aggiorna la pagina. */
export const formAction = <S extends z.ZodType>(schema: S, fn: (d: z.infer<S>, fd: FormData) => Promise<string | void>) =>
  async (_prev: ActionState, fd: FormData): Promise<ActionState> => {
    const r = schema.safeParse(Object.fromEntries(fd));
    if (!r.success) return { error: await first(r.error) };
    try { const ok = await fn(r.data, fd); refresh(); return { ok: (await getTr())(ok ?? "Salvato.") }; } catch (e) { unstable_rethrow(e); return failure(e); }
  };
/** Azione chiamata con argomenti (pulsanti): stessi controlli, mai eccezioni verso il client. */
export const callAction = <S extends z.ZodType, T = void>(schema: S, fn: (d: z.infer<S>) => Promise<T>) =>
  async (input: z.input<S>): Promise<CallResult<T>> => {
    const r = schema.safeParse(input);
    if (!r.success) return { error: await first(r.error) };
    try { const data = await fn(r.data); refresh(); return { data }; } catch (e) { unstable_rethrow(e); return failure(e); }
  };
