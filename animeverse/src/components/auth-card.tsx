import { useTr } from "#i18n";
import type { ReactNode } from "react";
/** Pagine di accesso: illustrazione a sinistra, form a destra. */
export const AuthCard = ({ title, children, foot }: { title: string; children: ReactNode; foot?: ReactNode }) => { const tr = useTr(); return (
  <div className="wrap grid min-h-[calc(100dvh-10rem)] items-center gap-12 py-10 lg:grid-cols-2">
    <div className="relative hidden h-full max-h-[44rem] min-h-[34rem] overflow-hidden rounded-lg lg:block">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/art/accesso-animeverse/poster.svg?g=Avventura" alt="" className="size-full object-cover" />
      <span aria-hidden lang="ja" className="tategaki absolute right-10 top-10 text-7xl leading-none text-paper">{tr("今夜何見る")}</span>
    </div>
    <div className="mx-auto w-full max-w-md"><h1 className="display mb-6 text-3xl">{title}</h1>{children}{foot && <div className="mt-6 text-mist">{foot}</div>}</div>
  </div>
); };
