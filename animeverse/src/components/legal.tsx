import type { ReactNode } from "react";
import { env } from "@/server/env";
import { PageHead } from "./ui";
export const Legal = ({ title, children }: { title: string; children: ReactNode }) => <><PageHead title={title} /><div className="wrap"><div className="max-w-[68ch] text-paper/90 [&_h2]:mb-2 [&_h2]:mt-9 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-paper [&_li]:mt-1.5 [&_p]:mt-3 [&_ul]:list-disc [&_ul]:pl-5">{children}</div></div></>;
export function Owner() {
  const { LEGAL_OWNER: o, LEGAL_EMAIL: m } = env();
  return o && m ? <p>{o}. Contatto: <a className="link" href={`mailto:${m}`}>{m}</a>.</p> : <p>I dati del titolare saranno indicati qui prima dell&apos;apertura al pubblico.</p>;
}
