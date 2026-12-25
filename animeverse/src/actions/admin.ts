"use server";
import { youtubeId } from "@/lib/youtube";
import { oembed, sameChannel } from "@/server/youtube";
import { redirect } from "next/navigation";
import { z } from "zod";
import { callAction, formAction } from "@/server/action";
import { mustRole } from "@/server/auth";
import { withActor, withSystem, type Role, type Tx } from "@/server/db";
import { AppError } from "@/server/errors";
import { forget } from "@/server/memo";
import { clearFeatures } from "@/server/recommend";
import { isAllowedHost, isAssetName } from "@/server/playback";
import { saveImage } from "@/server/uploads";
import { FORMAT, SEASON, STATUS, isoDay } from "@/lib/labels";
import { slugify } from "@/lib/text";

const keys = <T extends string>(o: Record<T, unknown>) => Object.keys(o) as [T, ...T[]];
const on = z.string().optional().transform((v) => v === "on");
const text = (max: number) => z.string().trim().max(max).default("");
const nul = (max: number) => text(max).transform((v) => v || null);
const num = (min: number, max: number) => z.union([z.literal("").transform(() => null), z.coerce.number().int().min(min).max(max)]).optional().transform((v) => v ?? null);
const codes = z.string().default("").transform((v) => v.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean));
const countries = codes.transform((v) => v.map((x) => x.toUpperCase())).refine((v) => v.every((x) => /^[A-Z]{2}$/.test(x)), "I Paesi vanno scritti con due lettere, per esempio IT, CH.");
const langs = codes.transform((v) => v.map((x) => x.toLowerCase())).refine((v) => v.every((x) => /^[a-z]{2,3}$/.test(x)), "Le lingue vanno scritte in codice, per esempio ja, it.");
const https = z.string().trim().regex(/^https:\/\/\S+$/, "Serve un indirizzo che inizia con https://").max(1000);
const day = z.union([z.literal("").transform(() => null), z.iso.date()]).optional().transform((v) => v ?? null);
const rowId = z.coerce.number().int().positive(), optId = z.union([z.literal("").transform(() => null), rowId]).optional().transform((v) => v ?? null);

/** Ogni scrittura dello staff: ruolo, permessi RLS, registro e cache, in una sola transazione. */
async function staff<T>(roles: Role[], action: string, target: string | ((r: T) => string), fn: (tx: Tx, me: string) => Promise<T>, details: object = {}): Promise<T> {
  const v = await mustRole(...roles);
  const out = await withActor(v, async (tx) => {
    const r = await fn(tx, v.id);
    await tx.run("insert into audit_log (actor_id,action,target,details) values ($1,$2,$3,$4)", [v.id, action, typeof target === "function" ? target(r) : target, JSON.stringify(details)]);
    return r;
  });
  forget(); clearFeatures();
  return out;
}
const must = (n: number) => { if (!n) throw new AppError("Elemento non trovato.", 404); };

// ── Catalogo ──
const animeSchema = z.object({
  id: optId, title: z.string().trim().min(1, "Scrivi il titolo.").max(300), titleOriginal: nul(300), titleAlt: z.string().default("").transform((v) => v.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 20)),
  description: text(8000), credit: nul(200), creditUrl: z.union([z.literal("").transform(() => null), https]), format: z.enum(keys(FORMAT)), status: z.enum(keys(STATUS)), year: num(1900, 2100),
  season: z.union([z.literal("").transform(() => null), z.enum(keys(SEASON))]), startDate: day, episodeCount: num(1, 20000), duration: num(1, 1000), age: z.union([z.literal("").transform(() => null), z.enum(["T", "6+", "10+", "14+", "16+", "18+"])]),
  director: nul(200), audio: langs, subtitles: langs, territories: countries, trailer: z.union([z.literal("").transform(() => null), https]), genres: codes, studios: z.string().default("").transform((v) => v.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 10)), published: on,
});
export const saveAnime = formAction(animeSchema, async (d) => {
  const vals = [d.title, d.titleOriginal, d.titleAlt, d.description, d.credit, d.creditUrl, d.format, d.status, d.year, d.season, d.startDate, d.episodeCount, d.duration, d.age, d.director, d.audio, d.subtitles, d.territories, d.trailer, d.published];
  const cols = ["title", "title_original", "title_alt", "description", "description_credit", "description_url", "format", "status", "year", "season", "start_date", "episode_count", "duration_min", "age_rating", "director", "audio_langs", "subtitle_langs", "territories", "trailer_url", "is_published"];
  const id = await staff(["editor"], d.id ? "anime.modifica" : "anime.crea", (r: number) => `anime ${r}`, async (tx) => {
    let id = d.id;
    if (id) must(await tx.run(`update anime set ${cols.map((c, i) => `${c}=$${i + 1}`).join(",")} where id=$${cols.length + 1}`, [...vals, id]));
    else {
      const base = slugify(d.title) || "titolo", used = new Set((await tx.many<{ slug: string }>("select slug from anime where slug like $1", [`${base}%`])).map((r) => r.slug));
      let slug = base;
      for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
      id = (await tx.one<{ id: number }>(`insert into anime (${cols.join(",")},slug) values (${cols.map((_, i) => `$${i + 1}`).join(",")},$${cols.length + 1}) returning id`, [...vals, slug]))!.id;
    }
    await tx.run("delete from anime_genres where anime_id=$1", [id]);
    await tx.run("insert into anime_genres select $1,id from genres where slug=any($2)", [id, d.genres]);
    await tx.run("delete from anime_studios where anime_id=$1", [id]);
    for (const s of d.studios) await tx.run("with s as (insert into studios (slug,name) values ($2,$3) on conflict (slug) do update set name=studios.name returning id) insert into anime_studios select $1,id from s on conflict do nothing", [id, slugify(s) || "studio", s]);
    return id;
  }, { titolo: d.title });
  if (!d.id) redirect(`/admin/catalogo/${id}`);
  return "Scheda salvata.";
});
export const deleteAnime = callAction(z.object({ id: rowId }), async (d) => {
  await staff(["admin"], "anime.elimina", `anime ${d.id}`, async (tx) => must(await tx.run("delete from anime where id=$1", [d.id])));
  redirect("/admin/catalogo");
});
export const saveImages = formAction(z.object({ id: rowId, rights: text(300), poster: z.instanceof(File).optional(), banner: z.instanceof(File).optional(), removePoster: on, removeBanner: on }), async (d) => {
  await mustRole("editor");
  if ((d.poster?.size || d.banner?.size) && d.rights.length < 5) throw new AppError("Indica chi detiene i diritti e con quale licenza usi l'immagine.");
  const [p, b] = [d.poster?.size ? await saveImage(d.poster, { width: 800, height: 1200 }) : null, d.banner?.size ? await saveImage(d.banner, { width: 1920, height: 1080 }) : null];
  await staff(["editor"], "anime.immagini", `anime ${d.id}`, async (tx) => must(await tx.run(`update anime set poster_url=case when $2 then null else coalesce($3,poster_url) end,banner_url=case when $4 then null else coalesce($5,banner_url) end,image_rights=nullif($6,'') where id=$1`, [d.id, d.removePoster, p, d.removeBanner, b, d.rights])), { diritti: d.rights });
  return "Immagini aggiornate.";
});
export const addLink = formAction(z.object({ animeId: rowId, platform: z.string().trim().min(1, "Scrivi il nome della piattaforma.").max(60), url: https }), async (d) => {
  await staff(["editor"], "link.aggiungi", `anime ${d.animeId}`, (tx) => tx.run("insert into official_links (anime_id,platform,url) values ($1,$2,$3)", [d.animeId, d.platform, d.url]), { url: d.url });
  return "Collegamento aggiunto.";
});
export const removeLink = callAction(z.object({ id: rowId }), async (d) => { await staff(["editor"], "link.elimina", `link ${d.id}`, async (tx) => must(await tx.run("delete from official_links where id=$1", [d.id]))); });

// ── Episodi e sorgenti ──
export const addEpisode = formAction(z.object({ animeId: rowId, season: z.coerce.number().int().min(0).max(99), number: z.coerce.number().int().min(0).max(9999), title: text(300) }), async (d) => {
  const id = await staff(["editor"], "episodio.crea", (r: number) => `episodio ${r}`, async (tx) => {
    const s = await tx.one<{ id: number }>("insert into seasons (anime_id,number) values ($1,$2) on conflict (anime_id,number) do update set number=excluded.number returning id", [d.animeId, d.season]);
    return (await tx.one<{ id: number }>("insert into episodes (anime_id,season_id,number,title) values ($1,$2,$3,$4) returning id", [d.animeId, s!.id, d.number, d.title]))!.id;
  });
  redirect(`/admin/episodi/${id}`);
});
const sec = num(0, 86400);
export const saveEpisode = formAction(z.object({ id: rowId, title: text(300), synopsis: text(3000), number: z.coerce.number().int().min(0).max(9999), minutes: num(1, 1000), airedAt: day, introStart: sec, introEnd: sec, outroStart: sec, outroEnd: sec, premium: on, published: on })
  .refine((d) => (d.introStart === null) === (d.introEnd === null) && (d.introStart === null || d.introEnd! > d.introStart), "La sigla iniziale deve finire dopo l'inizio.")
  .refine((d) => (d.outroStart === null) === (d.outroEnd === null) && (d.outroStart === null || d.outroEnd! > d.outroStart), "La sigla finale deve finire dopo l'inizio."), async (d) => {
  await staff(["editor"], "episodio.modifica", `episodio ${d.id}`, async (tx) => {
    const e = await tx.one<{ aired_at: Date | null }>("select aired_at from episodes where id=$1", [d.id]);
    if (!e) must(0);
    const aired = d.airedAt && e!.aired_at && isoDay(e!.aired_at) === d.airedAt ? e!.aired_at : d.airedAt; // non perde l'orario se la data non cambia
    await tx.run("update episodes set title=$2,synopsis=$3,number=$4,duration_sec=coalesce($5::int*60,duration_sec),aired_at=$6,intro_start=$7,intro_end=$8,outro_start=$9,outro_end=$10,is_premium=$11,is_published=$12 where id=$1", [d.id, d.title, d.synopsis, d.number, d.minutes, aired, d.introStart, d.introEnd, d.outroStart, d.outroEnd, d.premium, d.published]);
  });
  return "Episodio salvato.";
});
export const deleteEpisode = callAction(z.object({ id: rowId, animeId: rowId }), async (d) => {
  await staff(["editor"], "episodio.elimina", `episodio ${d.id}`, async (tx) => must(await tx.run("delete from episodes where id=$1", [d.id])));
  redirect(`/admin/catalogo/${d.animeId}`);
});
/** Solo video del canale registrato nella licenza: così nessuno può aggiungere caricamenti abusivi, nemmeno per sbaglio. */
async function officialVideo(ref: string, licenseId: number) {
  const id = youtubeId(ref), lic = await withSystem((tx) => tx.one<{ proof_url: string | null }>("select proof_url from licenses where id=$1 and kind='EMBED'", [licenseId]));
  if (!id) throw new AppError("Incolla il link del video, per esempio https://www.youtube.com/watch?v=…");
  if (!lic?.proof_url) throw new AppError("Per un video di YouTube scegli il canale ufficiale fra le licenze.");
  const r = await oembed(id);
  if (r.state === "unknown") throw new AppError("YouTube non risponde. Riprova fra poco.", 503);
  if (r.state !== "ok") throw new AppError(r.state === "gone" ? "Il video non esiste più o è privato." : "Il titolare non consente di mostrare questo video su altri siti.");
  if (!sameChannel(r.channel, lic.proof_url)) throw new AppError("Il video non appartiene al canale ufficiale scelto.");
  return id;
}
export const addSource = formAction(z.object({ episodeId: rowId, licenseId: z.coerce.number("Scegli una licenza.").int().positive("Scegli una licenza."), provider: z.enum(["YOUTUBE", "LOCAL_HLS", "HLS", "MP4", "MUX", "CLOUDFLARE"]), ref: z.string().trim().min(1, "Indica il video.").max(1000), priority: num(0, 100), audio: z.string().regex(/^([a-z]{2,3})?$/).default(""), subs: text(60).transform((s) => s.toLowerCase().split(/[\s,]+/).filter((x) => /^[a-z]{2,3}$/.test(x))) }), async (d) => {
  if (d.provider === "YOUTUBE") d.ref = await officialVideo(d.ref, d.licenseId);
  if (["HLS", "MP4"].includes(d.provider) && !isAllowedHost(d.ref)) throw new AppError("L'indirizzo deve essere https e su un host presente in MEDIA_HOSTS.");
  if (d.provider === "LOCAL_HLS" && !isAssetName(d.ref)) throw new AppError("Per l'HLS locale serve il nome della cartella: lettere minuscole, numeri e trattini.");
  if (["MUX", "CLOUDFLARE"].includes(d.provider) && !/^[A-Za-z0-9]{8,128}$/.test(d.ref)) throw new AppError("Inserisci l'ID del video, non un indirizzo.");
  await staff(["editor"], "sorgente.aggiungi", `episodio ${d.episodeId}`, (tx) => tx.run("insert into video_sources (episode_id,license_id,provider,ref,priority,audio,subs) values ($1,$2,$3,$4,$5,$6,$7)", [d.episodeId, d.licenseId, d.provider, d.ref, d.provider === "YOUTUBE" ? 1000 + (d.priority ?? 0) : d.priority ?? 0, d.audio ? [d.audio] : [], d.subs]), { provider: d.provider, licenza: d.licenseId });
  return "Sorgente aggiunta.";
});
export const setSource = callAction(z.object({ id: rowId, active: z.boolean() }), async (d) => { await staff(["editor"], d.active ? "sorgente.attiva" : "sorgente.disattiva", `sorgente ${d.id}`, async (tx) => must(await tx.run("update video_sources set is_active=$2 where id=$1", [d.id, d.active]))); });
export const saveLicense = formAction(z.object({ id: optId, name: z.string().trim().min(3, "Dai un nome alla licenza.").max(200), kind: z.enum(["OWNED", "LICENSED", "OPEN", "EMBED"]), holder: z.string().trim().min(2, "Indica il titolare dei diritti.").max(200), proof: z.union([z.literal("").transform(() => null), https]), attribution: text(500), territories: countries, starts: day, ends: day, party: on })
  .refine((d) => d.kind === "OWNED" || d.proof, "Serve il link al contratto, alla licenza o al canale ufficiale.")
  .refine((d) => d.kind !== "EMBED" || (/^https:\/\/www\.youtube\.com\/@[\w.-]+$/.test(d.proof ?? "") && !d.party), "Per un canale ufficiale indica https://www.youtube.com/@nome e lascia spenta la visione di gruppo."), async (d) => {
  const vals = [d.name, d.kind, d.holder, d.proof, d.attribution, d.territories, d.starts, d.ends, d.party];
  await staff(["admin"], d.id ? "licenza.modifica" : "licenza.crea", d.name, async (tx) => d.id
    ? must(await tx.run("update licenses set name=$1,kind=$2,holder=$3,proof_url=$4,attribution=$5,territories=$6,starts_at=$7,ends_at=$8,watch_party_allowed=$9 where id=$10", [...vals, d.id]))
    : void (await tx.run("insert into licenses (name,kind,holder,proof_url,attribution,territories,starts_at,ends_at,watch_party_allowed) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)", vals)));
  return "Licenza salvata.";
});
export const revokeLicense = callAction(z.object({ id: rowId, revoked: z.boolean() }), async (d) => { await staff(["admin"], d.revoked ? "licenza.revoca" : "licenza.ripristina", `licenza ${d.id}`, async (tx) => must(await tx.run("update licenses set revoked_at=case when $2 then now() end where id=$1", [d.id, d.revoked]))); });

// ── Homepage ──
export const saveSection = formAction(z.object({ key: z.string().max(40), title: z.string().trim().min(1).max(80), position: z.coerce.number().int().min(0).max(999), enabled: on }), async (d) => {
  await staff(["editor"], "home.sezione", d.key, async (tx) => must(await tx.run("update home_sections set title=$2,position=$3,is_enabled=$4 where key=$1", [d.key, d.title, d.position, d.enabled])));
});
export const saveBanner = formAction(z.object({ slug: z.string().trim().min(1, "Indica il titolo.").max(200), kicker: text(60), tagline: text(240), position: num(0, 999), starts: day, ends: day }), async (d) => {
  await staff(["editor"], "home.banner", d.slug, async (tx) => { if (!(await tx.run("insert into banners (anime_id,kicker,tagline,position,starts_at,ends_at) select id,$2,$3,$4,$5,$6 from anime where slug=$1", [d.slug, d.kicker, d.tagline, d.position ?? 0, d.starts, d.ends]))) throw new AppError("Nessun titolo con questo indirizzo."); });
  return "Banner aggiunto.";
});
export const setBanner = callAction(z.object({ id: rowId, op: z.enum(["on", "off", "delete"]) }), async (d) => { await staff(["editor"], `home.banner.${d.op}`, `banner ${d.id}`, async (tx) => must(await tx.run(d.op === "delete" ? "delete from banners where id=$1" : `update banners set is_active=${d.op === "on"} where id=$1`, [d.id]))); });

// ── Ricavi ──
export const savePartner = formAction(z.object({ id: optId, name: z.string().trim().min(1, "Scrivi il nome.").max(60), kind: z.enum(["STREAMING", "SHOP"]), label: text(80), host: text(100).transform((h) => h.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "")), template: https, position: num(0, 999), active: on })
  .refine((d) => d.kind === "SHOP" ? d.template.includes("{title}") : d.template.includes("{url}"), "Il link deve contenere {title} per i negozi o {url} per le piattaforme.").refine((d) => d.kind === "SHOP" || /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d.host), "Indica il dominio della piattaforma, per esempio crunchyroll.com."), async (d) => {
  const vals = [d.name, d.kind, d.label, d.kind === "SHOP" ? "" : d.host, d.template, d.position ?? 0, d.active];
  await staff(["admin"], "partner.salva", d.name, async (tx) => d.id ? must(await tx.run("update partners set name=$1,kind=$2,label=$3,host=$4,url_template=$5,position=$6,is_active=$7 where id=$8", [...vals, d.id])) : void (await tx.run("insert into partners (name,kind,label,host,url_template,position,is_active) values ($1,$2,$3,$4,$5,$6,$7)", vals)));
  return "Partner salvato.";
});
export const deletePartner = callAction(z.object({ id: rowId }), async (d) => { await staff(["admin"], "partner.elimina", `partner ${d.id}`, async (tx) => must(await tx.run("delete from partners where id=$1", [d.id]))); });
export const saveSponsor = formAction(z.object({ name: z.string().trim().min(1, "Scrivi il nome dello sponsor.").max(80), title: z.string().trim().min(1, "Scrivi il titolo.").max(90), body: text(200), url: https, placement: z.enum(["HOME", "ANIME"]), starts: day, ends: day, image: z.instanceof(File).optional() }), async (d) => {
  await mustRole("admin");
  const img = d.image?.size ? await saveImage(d.image, { width: 960, height: 540 }) : null;
  await staff(["admin"], "sponsor.crea", d.name, (tx) => tx.run("insert into sponsors (name,title,body,url,placement,starts_at,ends_at,image_url,is_active) values ($1,$2,$3,$4,$5,$6,$7,$8,true)", [d.name, d.title, d.body, d.url, d.placement, d.starts, d.ends, img]));
  return "Sponsor pubblicato.";
});
export const setSponsor = callAction(z.object({ id: rowId, op: z.enum(["on", "off", "delete"]) }), async (d) => { await staff(["admin"], `sponsor.${d.op}`, `sponsor ${d.id}`, async (tx) => must(await tx.run(d.op === "delete" ? "delete from sponsors where id=$1" : `update sponsors set is_active=${d.op === "on"} where id=$1`, [d.id]))); });
export const saveOffer = formAction(z.object({ home: num(1, 100000), anime: num(1, 100000), support: z.union([z.literal("").transform(() => null), https]) }), async (d) => {
  await staff(["admin"], "ricavi.offerta", "ricavi", (tx) => tx.run("insert into settings (key,value) values ('ricavi',$1) on conflict (key) do update set value=excluded.value,updated_at=now()", [JSON.stringify(d)]));
  return "Salvato.";
});
export const setAdRequest = callAction(z.object({ id: rowId, op: z.enum(["done", "delete"]) }), async (d) => { await staff(["admin"], `pubblicita.${d.op}`, `richiesta ${d.id}`, async (tx) => must(await tx.run(d.op === "delete" ? "delete from ad_requests where id=$1" : "update ad_requests set status='DONE' where id=$1", [d.id]))); });

// ── Moderazione ──
const TARGET = { REVIEW: "reviews", COMMENT: "comments", DISCUSSION: "discussions" } as const;
export const decideReport = callAction(z.object({ id: rowId, remove: z.boolean() }), async (d) => {
  await staff(["moderator"], d.remove ? "segnalazione.rimuovi" : "segnalazione.archivia", `segnalazione ${d.id}`, async (tx, me) => {
    const r = await tx.one<{ target_type: keyof typeof TARGET | "PROFILE"; target_id: string }>("select target_type,target_id from reports where id=$1 and status='OPEN'", [d.id]);
    if (!r) throw new AppError("Segnalazione già gestita.", 409);
    if (d.remove) {
      if (r.target_type === "PROFILE") await tx.run("update profiles set bio='',avatar_url=null where user_id=$1", [r.target_id]);
      else await tx.run(`update ${TARGET[r.target_type]} set status='REMOVED' where id=$1`, [r.target_id]);
    }
    await tx.run("update reports set status=$1,handled_by=$2,handled_at=now() where target_type=$3 and target_id=$4 and status='OPEN'", [d.remove ? "ACTIONED" : "DISMISSED", me, r.target_type, r.target_id]);
  });
});
export const setContent = callAction(z.object({ type: z.enum(["REVIEW", "COMMENT", "DISCUSSION"]), id: rowId, status: z.enum(["VISIBLE", "REMOVED"]) }), async (d) => { await staff(["moderator"], d.status === "VISIBLE" ? "contenuto.ripristina" : "contenuto.rimuovi", `${d.type} ${d.id}`, async (tx) => must(await tx.run(`update ${TARGET[d.type]} set status=$2 where id=$1`, [d.id, d.status]))); });
export const lockThread = callAction(z.object({ id: rowId, locked: z.boolean() }), async (d) => { await staff(["moderator"], d.locked ? "discussione.chiudi" : "discussione.riapri", `discussione ${d.id}`, async (tx) => must(await tx.run("update discussions set is_locked=$2 where id=$1", [d.id, d.locked]))); });
export const answerRequest = formAction(z.object({ id: rowId, status: z.enum(["OPEN", "PLANNED", "DONE", "REJECTED"]), reply: text(500) }), async (d) => { await staff(["editor"], "richiesta.rispondi", `richiesta ${d.id}`, async (tx) => must(await tx.run("update title_requests set status=$2,staff_reply=$3 where id=$1", [d.id, d.status, d.reply])), { stato: d.status }); });
export const decideClaim = formAction(z.object({ id: rowId, status: z.enum(["UPHELD", "REJECTED"]), resolution: z.string().trim().min(5, "Spiega la decisione.").max(1000) }), async (d) => {
  await staff(["admin"], "copyright.decidi", `reclamo ${d.id}`, async (tx, me) => must(await tx.run("update copyright_claims set status=$2,resolution=$3,handled_by=$4,handled_at=now() where id=$1", [d.id, d.status, d.resolution, me])), { esito: d.status });
  return "Decisione registrata. Se il reclamo è fondato, revoca la licenza o disattiva la sorgente.";
});

// ── Utenti e abbonamenti ──
export const setRole = formAction(z.object({ id: z.uuid(), role: z.enum(["user", "moderator", "editor", "admin"]) }), async (d) => {
  await staff(["admin"], "utente.ruolo", d.id, async (tx, me) => { if (d.id === me) throw new AppError("Non puoi cambiare il tuo stesso ruolo."); must(await tx.run("update users set role=$2 where id=$1", [d.id, d.role])); }, { ruolo: d.role });
});
export const suspend = callAction(z.object({ id: z.uuid(), days: z.number().int().min(0).max(36500) }), async (d) => {
  await staff(["admin"], d.days ? "utente.sospendi" : "utente.riattiva", d.id, async (tx, me) => { if (d.id === me) throw new AppError("Non puoi sospendere te stesso."); must(await tx.run("update users set suspended_until=case when $2>0 then now()+make_interval(days=>$2) end where id=$1", [d.id, d.days])); }, { giorni: d.days });
  if (d.days) await withSystem((tx) => tx.run("delete from sessions where user_id=$1", [d.id]));
});
export const grantPremium = callAction(z.object({ id: z.uuid(), days: z.number().int().min(0).max(3660) }), async (d) => {
  await staff(["admin"], d.days ? "premium.concedi" : "premium.togli", d.id, async (tx) => {
    if ((await tx.one<{ origin: string }>("select origin from subscriptions where user_id=$1 and origin='STRIPE' and status in ('ACTIVE','TRIALING','PAST_DUE')", [d.id]))) throw new AppError("Ha un abbonamento Stripe attivo: gestiscilo da Stripe.", 409);
    await tx.run("insert into subscriptions (user_id,status,origin,current_period_end) values ($1,$2,'MANUAL',now()+make_interval(days=>$3)) on conflict (user_id) do update set status=excluded.status,origin='MANUAL',current_period_end=excluded.current_period_end,updated_at=now()", [d.id, d.days ? "ACTIVE" : "CANCELED", d.days]);
  }, { giorni: d.days });
});
export const saveAi = formAction(z.object({ enabled: on, free: z.coerce.number().int().min(0).max(1000), premium: z.coerce.number().int().min(0).max(10000) }), async (d) => {
  await staff(["admin"], "impostazioni.ai", "ai", (tx) => tx.run("insert into settings (key,value) values ('ai',$1) on conflict (key) do update set value=excluded.value,updated_at=now()", [JSON.stringify({ enabled: d.enabled, dailyFree: d.free, dailyPremium: d.premium })]));
});
