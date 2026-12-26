"use client";
import { useTr } from "#i18n";
import { createContext, startTransition, useActionState, useContext, useEffect, useRef, useTransition, useState, type ReactNode } from "react";
import { useRouter, usePathname } from "next/navigation";
import type { ActionState, CallResult } from "@/lib/action-state";

const Pending = createContext(false);
/** Form con server action: funziona anche senza JavaScript; con JS conserva i campi se c'è un errore. */
export function ActionForm({ action, children, className, resetOnOk, onOk }: { action: (s: ActionState, f: FormData) => Promise<ActionState>; children: ReactNode; className?: string; resetOnOk?: boolean; onOk?: () => void }) {
  const [state, dispatch, pending] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null), done = useRef<ActionState>(null);
  useEffect(() => {
    if (!state?.ok || done.current === state) return;
    done.current = state;
    if (resetOnOk) ref.current?.reset();
    onOk?.();
  }, [state, resetOnOk, onOk]);
  return (
    <form ref={ref} action={dispatch} className={className} onSubmit={(e) => { e.preventDefault(); if (pending) return; const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter); startTransition(() => dispatch(fd)); }}>
      <Pending value={pending}>{children}</Pending>
      <p role="status" aria-live="polite" className={`text-sm empty:hidden ${state?.error ? "text-[#ff9aa6]" : "text-mint"}`}>{pending ? "" : (state?.error ?? state?.ok ?? "")}</p>
    </form>
  );
}
export function Submit({ children, className = "btn btn-koi", ...rest }: { children: ReactNode; className?: string; name?: string; value?: string }) { const tr = useTr();
  const pending = useContext(Pending);
  return <button type="submit" disabled={pending} aria-busy={pending} className={className} {...rest}>{pending ? tr("Un attimo…") : children}</button>;
}
/** Esegue un'azione da pulsante. Senza accesso porta alla pagina di login e poi torna qui. */
export function useCall() {
  const tr = useTr(), [pending, start] = useTransition(), [error, setError] = useState<string>(), router = useRouter(), path = usePathname();
  const run = <T,>(fn: () => Promise<CallResult<T>>, ok?: (data: T) => void) => start(async () => {
    setError(undefined);
    const r = await fn();
    if (r?.error === tr("Accedi per continuare.")) router.push(`/accedi?next=${encodeURIComponent(path)}`);
    else if (r?.error !== undefined) setError(r.error);
    else ok?.(r?.data as T);
  });
  return { pending, error, run };
}
export function CallButton<I>({ action, input, children, className = "btn btn-line btn-sm", confirm: ask, ...rest }: { action: (i: I) => Promise<CallResult<unknown>>; input: I; children: ReactNode; className?: string; confirm?: string; "aria-pressed"?: boolean; "aria-label"?: string }) {
  const { pending, error, run } = useCall();
  return <><button type="button" disabled={pending} className={className} onClick={() => { if (!ask || window.confirm(ask)) run(() => action(input)); }} {...rest}>{children}</button>{error && <span role="alert" className="text-sm text-[#ff9aa6]">{error}</span>}</>;
}
export function RedirectButton<I>({ action, input, children, className = "btn btn-koi" }: { action: (i: I) => Promise<CallResult<string>>; input: I; children: ReactNode; className?: string }) {
  const { pending, error, run } = useCall();
  return <><button type="button" disabled={pending} className={className} onClick={() => run(() => action(input), (url) => window.location.assign(url))}>{children}</button>{error && <span role="alert" className="text-sm text-[#ff9aa6]">{error}</span>}</>;
}
