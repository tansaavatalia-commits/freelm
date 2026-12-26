import { withActor } from "./db";
import { env } from "./env";
import { memo } from "./memo";
import type { Viewer } from "./auth";

export type Sponsor = { id: number; name: string; title: string; body: string; url: string; image_url: string | null; placement: "HOME" | "ANIME" };

export type AdRequest = { id: number; business: string; email: string; website: string | null; placement: "HOME" | "ANIME" | "BOTH"; message: string; status: "OPEN" | "DONE"; created_at: Date };
/** Prezzi mensili degli spazi in euro (null: su richiesta) e pagina per il sostegno volontario. Li scrive l'amministratore. */
export type Offer = { home: number | null; anime: number | null; support: string | null };
export const offer = () => memo("offer", 60, () => withActor(null, async (tx): Promise<Offer> => ({ home: null, anime: null, support: null, ...(await tx.one<{ value: Partial<Offer> }>("select value from settings where key='ricavi'"))?.value })));
export const requestAd = (d: Pick<AdRequest, "business" | "email" | "website" | "placement" | "message">) => withActor(null, (tx) =>
  tx.run("insert into ad_requests (business,email,website,placement,message) values ($1,$2,$3,$4,$5)", [d.business, d.email, d.website, d.placement, d.message]));

/** Dati del riquadro pubblicitario, o null se AdSense non è configurato o la persona ha Premium. */
export const adFor = (v: Viewer | null) => { const { ADSENSE_CLIENT: client, ADSENSE_SLOT: slot } = env(); return client && slot && !v?.isPremium ? { client, slot } : null; };
/** Uno sponsor a caso fra quelli attivi. Chi ha Premium non ne vede. */
export async function sponsorFor(v: Viewer | null, placement: Sponsor["placement"]): Promise<Sponsor | null> {
  if (v?.isPremium) return null;
  const all = await memo("sponsors", 60, () => withActor(null, (tx) => tx.many<Sponsor>("select id,name,title,body,url,image_url,placement from sponsors where is_active and coalesce(starts_at,'-infinity')<=now() and coalesce(ends_at,'infinity')>now()")));
  const here = all.filter((s) => s.placement === placement);
  return here[Math.floor(Math.random() * here.length)] ?? null;
}
/** Destinazione di un clic in uscita: sempre letta dal database, mai dalla richiesta (niente open redirect). */
export async function destination(kind: string, id: number): Promise<{ url: string; metric: string; key: string } | null> {
  return withActor(null, async (tx) => {
    if (kind === "piattaforma") {
      const l = await tx.one<{ url: string; platform: string }>("select l.url,l.platform from official_links l join anime a on a.id=l.anime_id where l.id=$1", [id]);
      if (!l) return null;
      return { url: l.url, metric: "platform_click", key: l.platform };
    }
    if (kind === "sponsor") {
      const s = await tx.one<{ url: string; name: string }>("select url,name from sponsors where id=$1", [id]);
      return s ? { url: s.url, metric: "sponsor_click", key: `${id} ${s.name}` } : null;
    }
    return null;
  });
}
