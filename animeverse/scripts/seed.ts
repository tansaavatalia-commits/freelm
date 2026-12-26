// Dati di partenza: licenze, contenuti dimostrativi (metadati). Idempotente. I video si creano con `npm run media:demo`.
import { withSystem, pool, type Tx } from "@/server/db";
import { GENRES } from "@/server/importers/genres";

export const OPEN = [
  { n: 1, title: "Elephants Dream", asset: "elephants-dream", year: 2006, credit: "© 2006 Blender Foundation / Netherlands Media Art Institute / www.elephantsdream.org — CC BY 2.5", proof: "https://orange.blender.org/", text: "Emo e Proog attraversano una macchina immensa e capricciosa, che ciascuno dei due vede a modo suo." },
  { n: 2, title: "Big Buck Bunny", asset: "big-buck-bunny", year: 2008, credit: "© 2008 Blender Foundation / www.bigbuckbunny.org — CC BY 3.0", proof: "https://peach.blender.org/about/", text: "Un coniglio gigante e pacifico decide che i tre roditori del bosco hanno passato il segno." },
  { n: 3, title: "Sintel (trailer)", asset: "sintel-trailer", year: 2010, credit: "© Blender Foundation / durian.blender.org — CC BY 3.0", proof: "https://durian.blender.org/sharing/", text: "Una ragazza cerca il cucciolo di drago che ha curato e perso. Il trailer del terzo open movie Blender." },
];
const genre = async (tx: Tx, id: number, slugs: string[]) => { for (const g of slugs) await tx.run("with g as (insert into genres (slug,name) values ($2,$3) on conflict (slug) do update set name=excluded.name returning id) insert into anime_genres select $1,id from g on conflict do nothing", [id, g, GENRES[g]]); };
const upsert = async (tx: Tx, a: { slug: string; title: string; original: string; text: string; year: number; eps: number; director: string | null; audio: string[]; subs: string[]; minutes: number }) =>
  (await tx.one<{ id: number }>(`insert into anime (slug,title,title_original,description,format,status,year,start_date,episode_count,director,audio_langs,subtitle_langs,duration_min,age_rating,metadata_source)
    values ($1,$2,$3,$4,'SPECIAL','FINISHED',$5::int,make_date($5::int,1,1),$6,$7,$8,$9,$10,'T','editoriale') on conflict (slug) do update set title=excluded.title,description=excluded.description returning id`,
    [a.slug, a.title, a.original, a.text, a.year, a.eps, a.director, a.audio, a.subs, a.minutes]))!.id;
const license = async (tx: Tx, name: string, kind: string, holder: string, proof: string | null, attribution: string) =>
  (await tx.one<{ id: number }>("select id from licenses where name=$1", [name]))?.id ?? (await tx.one<{ id: number }>("insert into licenses (name,kind,holder,proof_url,attribution,watch_party_allowed) values ($1,$2,$3,$4,$5,true) returning id", [name, kind, holder, proof, attribution]))!.id;
const season = async (tx: Tx, id: number) => (await tx.one<{ id: number }>("insert into seasons (anime_id,number) values ($1,1) on conflict (anime_id,number) do update set number=1 returning id", [id]))!.id;

export async function seed() {
  await withSystem(async (tx) => {
    const a = await upsert(tx, { slug: "cinema-aperto-blender", title: "Cinema aperto: i film Blender", original: "Blender Open Movies", year: 2006, eps: 3, director: null, audio: ["en"], subs: [], minutes: 10,
      text: "Tre corti d'animazione nati come progetti aperti della Blender Foundation e pubblicati con licenza Creative Commons. Non sono anime: li proponiamo perché chiunque può vederli, condividerli e studiarli legalmente, e perché mostrano il lettore video di ANIMENITROX al lavoro." });
    await genre(tx, a, ["fantasy", "avventura", "commedia"]);
    const s = await season(tx, a);
    for (const e of OPEN) {
      await license(tx, `${e.title} (CC BY)`, "OPEN", "Blender Foundation", e.proof, e.credit);
      await tx.run("insert into episodes (anime_id,season_id,number,title,synopsis,aired_at) values ($1,$2,$3,$4,$5,make_date($6::int,6,1)) on conflict (season_id,number) do nothing", [a, s, e.n, e.title, e.text, e.year]);
    }
    const p = await upsert(tx, { slug: "prova-tecnica", title: "Prova tecnica ANIMENITROX", original: "技術テスト", year: 2026, eps: 3, director: "ANIMENITROX", audio: ["ja", "it"], subs: ["it", "en"], minutes: 2,
      text: "Segnale di prova generato da noi per verificare qualità adattiva, tracce audio, sottotitoli, salto della sigla ed episodio successivo. Il terzo episodio è riservato a Premium per provare il controllo degli accessi." });
    await genre(tx, p, ["fantascienza"]);
    await license(tx, "Contenuti originali ANIMENITROX", "OWNED", "ANIMENITROX", null, "Contenuto originale ANIMENITROX");
    const ps = await season(tx, p);
    for (const n of [1, 2, 3]) await tx.run("insert into episodes (anime_id,season_id,number,title,duration_sec,intro_start,intro_end,outro_start,outro_end,is_premium) values ($1,$2,$3,$4,90,5,20,78,90,$5) on conflict (season_id,number) do nothing", [p, ps, n, ["Segnale", "Frequenza", "Armonica"][n - 1], n === 3]);
    if (!(await tx.one("select 1 from banners"))) await tx.run("insert into banners (anime_id,kicker,tagline,position) values ($1,'Guardalo ora, gratis','Tre corti d''autore, liberi per davvero.',5)", [a]);
  });
}
if (process.argv[1] === import.meta.filename) { await seed(); console.log("Dati di partenza pronti."); await pool().end(); }
