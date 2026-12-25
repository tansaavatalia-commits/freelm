import { withActor } from "./db";
import { memo } from "./memo";
import type { Viewer } from "./auth";

export type Partner = { id: number; name: string; kind: "STREAMING" | "SHOP"; label: string; host: string; url_template: string; position: number; is_active: boolean };
export type Sponsor = { id: number; name: string; title: string; body: string; url: string; image_url: string | null; placement: "HOME" | "ANIME" };

export type AdRequest = { id: number; business: string; email: string; website: string | null; placement: "HOME" | "ANIME" | "BOTH"; message: string; status: "OPEN" | "DONE"; created_at: Date };
/** Prezzi mensili degli spazi in euro (null: su richiesta) e pagina per il sostegno volontario. Li scrive l'amministratore. */
export type Offer = { home: number | null; anime: number | null; support: string | null };
export const offer = () => memo("offer", 60, () => withActor(null, async (tx): Promise<Offer> => ({ home: null, anime: null, support: null, ...(await tx.one<{ value: Partial<Offer> }>("select value from settings where key='ricavi'"))?.value })));
export const requestAd = (d: Pick<AdRequest, "business" | "email" | "website" | "placement" | "message">) => withActor(null, (tx) =>
  tx.run("insert into ad_requests (business,email,website,placement,message) values ($1,$2,$3,$4,$5)", [d.business, d.email, d.website, d.placement, d.message]));

export const fill = (template: string, key: "url" | "title", value: string) => template.replaceAll(`{${key}}`, encodeURIComponent(value));
const onHost = (url: string, host: string) => { const h = new URL(url).hostname; return h === host || h.endsWith(`.${host}`); };
/** Il programma affiliato della piattaforma, se ne abbiamo uno attivo. */
export const partnerFor = (url: string, partners: Partner[]) => partners.find((p) => p.kind === "STREAMING" && onHost(url, p.host));

const active = () => memo("partners", 60, () => withActor(null, (tx) => tx.many<Partner>("select * from partners where is_active order by position,id")));
/** Mette davanti le piattaforme con un programma attivo e raccoglie i negozi. */
export async function offersFor(links: { url: string }[]) {
  const all = await active();
  links.sort((a, b) => Number(!!partnerFor(b.url, all)) - Number(!!partnerFor(a.url, all)));
  return { shops: all.filter((p) => p.kind === "SHOP"), affiliated: new Set(links.filter((l) => partnerFor(l.url, all)).map((l) => l.url)) };
}
/** Uno sponsor a caso fra quelli attivi. Chi ha Premium non ne vede. */
export async function sponsorFor(v: Viewer | null, placement: Sponsor["placement"]): Promise<Sponsor | null> {
  if (v?.isPremium) return null;
  const all = await memo("sponsors", 60, () => withActor(null, (tx) => tx.many<Sponsor>("select id,name,title,body,url,image_url,placement from sponsors where is_active and coalesce(starts_at,'-infinity')<=now() and coalesce(ends_at,'infinity')>now()")));
  const here = all.filter((s) => s.placement === placement);
  return here[Math.floor(Math.random() * here.length)] ?? null;
}
/** Destinazione di un clic in uscita: sempre letta dal database, mai dalla richiesta (niente open redirect). */
export async function destination(kind: string, id: number, slug: string): Promise<{ url: string; metric: string; key: string } | null> {
  return withActor(null, async (tx) => {
    if (kind === "piattaforma") {
      const l = await tx.one<{ url: string; platform: string }>("select l.url,l.platform from official_links l join anime a on a.id=l.anime_id where l.id=$1", [id]);
      if (!l) return null;
      const p = partnerFor(l.url, await active());
      return { url: p ? fill(p.url_template, "url", l.url) : l.url, metric: p ? "affiliate_click" : "platform_click", key: p?.name ?? l.platform };
    }
    if (kind === "negozio") {
      const p = await tx.one<Partner>("select * from partners where id=$1 and kind='SHOP' and is_active", [id]);
      const a = p && (await tx.one<{ title: string }>("select title from anime where slug=$1", [slug]));
      return p && a ? { url: fill(p.url_template, "title", a.title), metric: "affiliate_click", key: p.name } : null;
    }
    if (kind === "sponsor") {
      const s = await tx.one<{ url: string; name: string }>("select url,name from sponsors where id=$1", [id]);
      return s ? { url: s.url, metric: "sponsor_click", key: `${id} ${s.name}` } : null;
    }
    return null;
  });
}
