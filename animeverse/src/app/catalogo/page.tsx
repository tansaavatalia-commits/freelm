import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import type { Lang } from "@/i18n/core";
import Link from "next/link";
import { getViewer } from "@/server/auth";
import { facets, filterSchema, searchCatalog, type Filters } from "@/server/catalog";
import { memo } from "@/server/memo";
import { AnimeCard, Empty, Field, GRID, PageHead, Pager, Select } from "@/components/ui";
import { FilterForm } from "@/components/filters";
import { Icon } from "@/components/icons";
import { names, FORMAT, SEASON, SORT, STATUS, langName, plural } from "@/lib/labels";

type P = PageProps<"/catalogo">;
const query = (f: Partial<Filters>) => {
  const p = Object.entries(f).flatMap(([k, v]) => v === undefined || v === false || (Array.isArray(v) && !v.length) || (k === "pagina" && v === 1) ? [] : [`${k}=${v === true ? 1 : encodeURIComponent(String(v)).replaceAll("%2C", ",")}`]);
  return `/catalogo${p.length ? `?${p.join("&")}` : ""}`;
};
const getFacets = (lang: Lang) => memo(`facets:${lang}`, 600, () => facets(null));
export async function generateMetadata({ searchParams }: P): Promise<Metadata> { const tr = await getTr();
  const f = filterSchema.parse(await searchParams), names = (await getFacets(tr.lang)).genres.filter((g) => f.genere.includes(g.slug)).map((g) => g.name);
  const simple = !f.q && !f.escludi.length && f.genere.length <= 1 && !f.studio && !f.tutti;
  const what = [f.formato ? tr(FORMAT[f.formato]) : tr("Anime"), names.join(", ").toLowerCase(), f.stagione && tr(SEASON[f.stagione]).toLowerCase(), f.anno].filter(Boolean).join(" ");
  return { title: f.q ? tr("Risultati per “{0}”", f.q) : what === "Anime" ? tr("Catalogo anime") : what, description: tr("Sfoglia {0} per genere, studio, stagione, formato e lingua.", what.toLowerCase()), alternates: { canonical: query({ formato: f.formato, genere: f.genere, anno: f.anno, stagione: f.stagione, pagina: f.pagina }) }, robots: simple ? undefined : { index: false, follow: true } };
}
export default async function Catalog({ searchParams }: P) { const tr = await getTr();
  const f = filterSchema.parse(await searchParams), [r, fc] = await Promise.all([getViewer().then((v) => searchCatalog(v, { ...f, guardabili: !f.tutti && !f.q })), getFacets(tr.lang)]);
  const name = (s: string) => fc.genres.find((g) => g.slug === s)?.name ?? s;
  const chips: [string, Partial<Filters>][] = [
    ...(f.q ? [[`“${f.q}”`, { q: undefined }] as [string, Partial<Filters>]] : []), ...f.genere.map((g): [string, Partial<Filters>] => [name(g), { genere: f.genere.filter((x) => x !== g) }]),
    ...f.escludi.map((g): [string, Partial<Filters>] => [`No ${name(g).toLowerCase()}`, { escludi: f.escludi.filter((x) => x !== g) }]),
    ...([["studio", f.studio], ["anno", f.anno], ["dal", f.dal && tr("Dal {0}", f.dal)], ["al", f.al && tr("Fino al {0}", f.al)], ["stagione", f.stagione && tr(SEASON[f.stagione])], ["stato", f.stato && tr(STATUS[f.stato])], ["formato", f.formato && tr(FORMAT[f.formato])], ["lingua", f.lingua && langName(f.lingua, tr.lang)], ["episodi_min", f.episodi_min && tr("Almeno {0} ep.", f.episodi_min)], ["episodi_max", f.episodi_max && tr("Al massimo {0} ep.", f.episodi_max)], ["tutti", f.tutti && tr("Anche non guardabili")]] as [string, string | number | undefined | false][]).filter(([, v]) => v).map(([k, v]): [string, Partial<Filters>] => [String(v), { [k]: undefined }]),
  ];
  const year = new Date().getFullYear() + 1, years = Array.from({ length: year - 1962 }, (_, i) => String(year - i));
  return (
    <>
      <PageHead title={f.q ? tr("Risultati per “{0}”", f.q) : tr("Catalogo")} />
      <div className="wrap grid items-start gap-8 lg:grid-cols-[17rem_1fr]">
        <aside className="lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto lg:pr-2 [scrollbar-width:thin]">
          <input type="checkbox" id="mostra-filtri" className="peer sr-only lg:hidden" />
          <label htmlFor="mostra-filtri" className="btn btn-line w-full cursor-pointer peer-focus-visible:outline-2 peer-focus-visible:outline-mint lg:!hidden"><Icon name="filter" size={18} />{tr("Filtri")}{chips.length > 0 && ` (${chips.length})`}</label>
          <div className="hidden pt-4 peer-checked:block lg:block lg:pt-0">
          <FilterForm key={query(f)}>
              <div className="space-y-4">
                <Field label={tr("Titolo")} name="q" type="search" defaultValue={f.q} placeholder={tr("Anche in giapponese")} />
                <Select label={tr("Ordina per")} name="ordina" options={names(tr, SORT)} defaultValue={f.ordina ?? ""} empty={f.q ? tr("Pertinenza") : undefined} />
                <label className="flex items-center gap-2.5 font-medium"><input type="checkbox" name="tutti" value="1" defaultChecked={f.tutti} className="size-5 shrink-0 accent-koi" />{tr("Mostra anche i titoli non ancora guardabili")}</label>
                <div className="grid grid-cols-2 gap-3"><Select label={tr("Formato")} name="formato" options={names(tr, FORMAT)} empty={tr("Tutti")} defaultValue={f.formato ?? ""} /><Select label={tr("Stato")} name="stato" options={names(tr, STATUS)} empty={tr("Tutti")} defaultValue={f.stato ?? ""} /><Select label={tr("Anno")} name="anno" options={years.map((y) => [y, y])} empty={tr("Tutti")} defaultValue={f.anno ?? ""} /><Select label={tr("Stagione")} name="stagione" options={names(tr, SEASON)} empty={tr("Tutte")} defaultValue={f.stagione ?? ""} /></div>
                <Select label={tr("Lingua audio o sottotitoli")} name="lingua" options={fc.langs.map((l) => [l, langName(l, tr.lang)])} empty={tr("Tutte")} defaultValue={f.lingua ?? ""} />
                <Field label={tr("Studio")} name="studio" list="studi" defaultValue={f.studio} placeholder={tr("Es. Bones")} /><datalist id="studi">{fc.studios.map((s) => <option key={s} value={s} />)}</datalist>
                <div className="grid grid-cols-2 gap-3"><Field label={tr("Episodi, da")} name="episodi_min" type="number" min={1} defaultValue={f.episodi_min} /><Field label={tr("fino a")} name="episodi_max" type="number" min={1} defaultValue={f.episodi_max} /></div>
                {(["genere", "escludi"] as const).map((k) => <fieldset key={k}><legend className="label">{k === "genere" ? tr("Generi") : tr("Escludi")}</legend><div className={`flex flex-wrap gap-1.5 ${k === "escludi" ? "max-h-32 overflow-y-auto" : ""}`}>{fc.genres.filter((g) => f.tutti || g.ready || f[k].includes(g.slug)).map((g) => <label key={g.slug} className="cursor-pointer rounded border border-line px-2.5 py-1.5 text-sm hover:border-mist has-checked:border-mint has-checked:bg-mint has-checked:font-semibold has-checked:text-abyss has-focus-visible:outline-2 has-focus-visible:outline-mint"><input type="checkbox" name={k} value={g.slug} defaultChecked={f[k].includes(g.slug)} className="sr-only" />{g.name}</label>)}</div></fieldset>)}
                <button className="btn btn-koi w-full">{tr("Applica")}</button>
              </div>
          </FilterForm>
          </div>
        </aside>
        <div>
          <div className="mb-5 flex flex-wrap items-center gap-2"><p className="mr-2" role="status">{plural(r.total, tr("titolo"), tr("titoli"), tr.lang)}</p>
            {chips.map(([label, off]) => <Link key={label} href={query({ ...f, ...off, pagina: undefined })} className="flex items-center gap-1.5 rounded bg-tide px-2.5 py-1 text-sm hover:bg-line" aria-label={tr("Togli il filtro {0}", label)}>{label}<Icon name="close" size={13} /></Link>)}
            {chips.length > 1 && <Link href="/catalogo" className="link text-sm">{tr("Azzera tutto")}</Link>}
            <a href="/a-caso" className="btn btn-line btn-sm ml-auto"><Icon name="shuffle" size={16} />{tr("Sorprendimi")}</a></div>
          {r.items.length ? <div className={GRID}>{r.items.map((a, i) => <AnimeCard key={a.id} a={a} priority={i < 6} />)}</div>
            : <Empty title={tr("Nessun titolo con questi filtri")}>{!f.tutti && !f.q && <><Link href={query({ ...f, tutti: true, pagina: undefined })} className="link">{tr("Mostra anche i titoli non ancora guardabili")}</Link>. </>}{tr("Togli un filtro qui sopra, oppure")} <Link href="/richieste" className="link">{tr("chiedi di aggiungere il titolo")}</Link> {tr("che cerchi.")}</Empty>}
          <Pager page={r.page} pages={r.pages} href={(p) => query({ ...f, pagina: p })} />
        </div>
      </div>
    </>
  );
}
