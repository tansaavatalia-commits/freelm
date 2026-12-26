import { cache, use } from "react";
import { cookies, headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { makeTr, type Lang } from "./core";
import client from "./en-client.json";
import server from "./en.json";

const all = { ...client, ...server };
const TR = { en: makeTr("en", all), it: makeTr("it", all) };
export const LANG_COOKIE = "lang";

/** Scelta esplicita, poi lingua del browser. Senza indicazioni (motori di ricerca compresi) il sito è in inglese. La redazione lavora in italiano. */
export const getLang = cache(async (): Promise<Lang> => {
  const h = await headers();
  if (/^\/admin(\/|$)/.test(h.get("x-path") ?? "")) return "it";
  const own = (await cookies()).get(LANG_COOKIE)?.value;
  return own === "it" || own === "en" ? own : /^\s*it\b/i.test(h.get("accept-language") ?? "") ? "it" : "en";
});
/** Fuori da una richiesta (script, importazioni) vale l'italiano, cioè i dati così come sono salvati. */
export const langOrRaw = async (): Promise<Lang> => { try { return await getLang(); } catch (e) { unstable_rethrow(e); return "it"; } };
export const getTr = cache(async () => TR[await langOrRaw()]);
/** Per i componenti non asincroni. Nei componenti client "#i18n" porta alla versione con contesto. */
export const useTr = () => use(getTr());
