import type { Metadata } from "next";
import Link from "next/link";
import { getViewer } from "@/server/auth";
import { facets, filterSchema, searchCatalog, type Filters } from "@/server/catalog";
import { memo } from "@/server/memo";
import { AnimeCard, Empty, Field, GRID, PageHead, Pager, Select } from "@/components/ui";
import { FilterForm } from "@/components/filters";
import { Icon } from "@/components/icons";
import { FORMAT, SEASON, SORT, STATUS, langName, plural } from "@/lib/labels";

type P = PageProps<"/catalogo">;
const query = (f: Partial<Filters>) => {
  const p = Object.entries(f).flatMap(([k, v]) => v === undefined || v === false || (Array.isArray(v) && !v.length) || (k === "pagina" && v === 1) ? [] : [`${k}=${v === true ? 1 : encodeURIComponent(String(v)).replaceAll("%2C", ",")}`]);
  return `/catalogo${p.length ? `?${p.join("&")}` : ""}`;
};
const getFacets = () => memo("facets", 600, () => facets(null));
export async function generateMetadata({ searchParams }: P): Promise<Metadata> {
  const f = filterSchema.parse(await searchParams), names = (await getFacets()).genres.filter((g) => f.genere.includes(g.slug)).map((g) => g.name);
  const simple = !f.q && !f.escludi.length && f.genere.length <= 1 && !f.studio && !f.guardabili;
  const what = [f.formato ? FORMAT[f.formato] : "Anime", names.join(", ").toLowerCase(), f.stagione && SEASON[f.stagione].toLowerCase(), f.anno].filter(Boolean).join(" ");
  return { title: f.q ? `Risultati per “${f.q}”` : what === "Anime" ? "Catalogo anime" : what, description: `Sfoglia ${what.toLowerCase()} per genere, studio, stagione, formato e lingua.`, alternates: { canonical: query({ formato: f.formato, genere: f.genere, anno: f.anno, stagione: f.stagione, pagina: f.pagina }) }, robots: simple ? undefined : { index: false, follow: true } };
}
export default async function Catalog({ searchParams }: P) {
  const f = filterSchema.parse(await searchParams), [r, fc] = await Promise.all([getViewer().then((v) => searchCatalog(v, f)), getFacets()]);
  const name = (s: string) => fc.genres.find((g) => g.slug === s)?.name ?? s;
  const chips: [string, Partial<Filters>][] = [
    ...(f.q ? [[`“${f.q}”`, { q: undefined }] as [string, Partial<Filters>]] : []), ...f.genere.map((g): [string, Partial<Filters>] => [name(g), { genere: f.genere.filter((x) => x !== g) }]),
    ...f.escludi.map((g): [string, Partial<Filters>] => [`No ${name(g).toLowerCase()}`, { escludi: f.escludi.filter((x) => x !== g) }]),
    ...([["studio", f.studio], ["anno", f.anno], ["dal", f.dal && `Dal ${f.dal}`], ["al", f.al && `Fino al ${f.al}`], ["stagione", f.stagione && SEASON[f.stagione]], ["stato", f.stato && STATUS[f.stato]], ["formato", f.formato && FORMAT[f.formato]], ["lingua", f.lingua && langName(f.lingua)], ["episodi_min", f.episodi_min && `Almeno ${f.episodi_min} ep.`], ["episodi_max", f.episodi_max && `Al massimo ${f.episodi_max} ep.`], ["guardabili", f.guardabili && "Guardabili qui"]] as [string, string | number | undefined | false][]).filter(([, v]) => v).map(([k, v]): [string, Partial<Filters>] => [String(v), { [k]: undefined }]),
  ];
  const year = new Date().getFullYear() + 1, years = Array.from({ length: year - 1962 }, (_, i) => String(year - i));
  return (
    <>
      <PageHead title={f.q ? `Risultati per “${f.q}”` : "Catalogo"} />
      <div className="wrap grid items-start gap-8 lg:grid-cols-[17rem_1fr]">
        <aside className="lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto lg:pr-2 [scrollbar-width:thin]">
          <input type="checkbox" id="mostra-filtri" className="peer sr-only lg:hidden" />
          <label htmlFor="mostra-filtri" className="btn btn-line w-full cursor-pointer peer-focus-visible:outline-2 peer-focus-visible:outline-mint lg:!hidden"><Icon name="filter" size={18} />Filtri{chips.length > 0 && ` (${chips.length})`}</label>
          <div className="hidden pt-4 peer-checked:block lg:block lg:pt-0">
          <FilterForm key={query(f)}>
              <div className="space-y-4">
                <Field label="Titolo" name="q" type="search" defaultValue={f.q} placeholder="Anche in giapponese" />
                <Select label="Ordina per" name="ordina" options={SORT} defaultValue={f.ordina ?? ""} empty={f.q ? "Pertinenza" : undefined} />
                <label className="flex items-center gap-2.5 font-medium"><input type="checkbox" name="guardabili" value="1" defaultChecked={f.guardabili} className="size-5 accent-koi" />Guardabili su ANIMENITROX</label>
                <div className="grid grid-cols-2 gap-3"><Select label="Formato" name="formato" options={FORMAT} empty="Tutti" defaultValue={f.formato ?? ""} /><Select label="Stato" name="stato" options={STATUS} empty="Tutti" defaultValue={f.stato ?? ""} /><Select label="Anno" name="anno" options={years.map((y) => [y, y])} empty="Tutti" defaultValue={f.anno ?? ""} /><Select label="Stagione" name="stagione" options={SEASON} empty="Tutte" defaultValue={f.stagione ?? ""} /></div>
                <Select label="Lingua audio o sottotitoli" name="lingua" options={fc.langs.map((l) => [l, langName(l)])} empty="Tutte" defaultValue={f.lingua ?? ""} />
                <Field label="Studio" name="studio" list="studi" defaultValue={f.studio} placeholder="Es. Bones" /><datalist id="studi">{fc.studios.map((s) => <option key={s} value={s} />)}</datalist>
                <div className="grid grid-cols-2 gap-3"><Field label="Episodi, da" name="episodi_min" type="number" min={1} defaultValue={f.episodi_min} /><Field label="a" name="episodi_max" type="number" min={1} defaultValue={f.episodi_max} /></div>
                {(["genere", "escludi"] as const).map((k) => <fieldset key={k}><legend className="label">{k === "genere" ? "Generi" : "Escludi"}</legend><div className={`flex flex-wrap gap-1.5 ${k === "escludi" ? "max-h-32 overflow-y-auto" : ""}`}>{fc.genres.map((g) => <label key={g.slug} className="cursor-pointer rounded border border-line px-2.5 py-1.5 text-sm hover:border-mist has-checked:border-mint has-checked:bg-mint has-checked:font-semibold has-checked:text-abyss has-focus-visible:outline-2 has-focus-visible:outline-mint"><input type="checkbox" name={k} value={g.slug} defaultChecked={f[k].includes(g.slug)} className="sr-only" />{g.name}</label>)}</div></fieldset>)}
                <button className="btn btn-koi w-full">Applica</button>
              </div>
          </FilterForm>
          </div>
        </aside>
        <div>
          <div className="mb-5 flex flex-wrap items-center gap-2"><p className="mr-2" role="status">{plural(r.total, "titolo", "titoli")}</p>
            {chips.map(([label, off]) => <Link key={label} href={query({ ...f, ...off, pagina: undefined })} className="flex items-center gap-1.5 rounded bg-tide px-2.5 py-1 text-sm hover:bg-line" aria-label={`Togli il filtro ${label}`}>{label}<Icon name="close" size={13} /></Link>)}
            {chips.length > 1 && <Link href="/catalogo" className="link text-sm">Azzera tutto</Link>}
            <a href="/a-caso" className="btn btn-line btn-sm ml-auto"><Icon name="shuffle" size={16} />Sorprendimi</a></div>
          {r.items.length ? <div className={GRID}>{r.items.map((a, i) => <AnimeCard key={a.id} a={a} priority={i < 6} />)}</div>
            : <Empty title="Nessun titolo con questi filtri">Togli un filtro qui sopra, oppure <Link href="/richieste" className="link">chiedi di aggiungere il titolo</Link> che cerchi.</Empty>}
          <Pager page={r.page} pages={r.pages} href={(p) => query({ ...f, pagina: p })} />
        </div>
      </div>
    </>
  );
}
