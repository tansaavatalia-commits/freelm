"use client";
import { createContext, use, useMemo, type ReactNode } from "react";
import { makeTr, type Lang } from "./core";
import en from "./en-client.json";

const Ctx = createContext(makeTr("en", en));
export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  return <Ctx value={useMemo(() => makeTr(lang, en), [lang])}>{children}</Ctx>;
}
export const useTr = () => use(Ctx);
