/** Dai generi liberi di Wikidata/TVmaze (etichette inglesi) ai generi del nostro catalogo. */
export const GENRES: Record<string, string> = {
  azione: "Azione", avventura: "Avventura", commedia: "Commedia", dramma: "Drammatico", fantasy: "Fantasy", fantascienza: "Fantascienza",
  romance: "Sentimentale", mistero: "Mistero", horror: "Horror", thriller: "Thriller", psicologico: "Psicologico", soprannaturale: "Soprannaturale",
  scolastico: "Scolastico", "slice-of-life": "Slice of life", mecha: "Mecha", isekai: "Isekai", sport: "Sport", musica: "Musica",
  storico: "Storico", "maho-shojo": "Mahō shōjo", "dark-fantasy": "Dark fantasy", "post-apocalittico": "Post-apocalittico", cyberpunk: "Cyberpunk",
  vampiri: "Vampiri", "viaggi-nel-tempo": "Viaggi nel tempo", formazione: "Formazione", harem: "Harem", ecchi: "Ecchi", "boys-love": "Boys' love", yuri: "Yuri",
  famiglia: "Per famiglie", militare: "Militare",
};
const RULES: [RegExp, string[]][] = [
  [/dark fantasy/, ["dark-fantasy", "fantasy"]], [/fantasy|fantastique/, ["fantasy"]], [/romantic comedy/, ["romance", "commedia"]], [/comedy.?drama/, ["commedia", "dramma"]],
  [/comedy|parody/, ["commedia"]], [/romance|love triangle/, ["romance"]], [/science|space opera|sci-fi/, ["fantascienza"]], [/mecha/, ["mecha", "fantascienza"]],
  [/action|martial arts/, ["azione"]], [/adventure/, ["avventura"]], [/drama|tragedy/, ["dramma"]], [/school/, ["scolastico"]], [/slice of life|iyashikei|cute girls/, ["slice-of-life"]],
  [/magical girl/, ["maho-shojo", "fantasy"]], [/harem/, ["harem"]], [/ecchi/, ["ecchi"]], [/isekai/, ["isekai", "fantasy"]], [/supernatural/, ["soprannaturale"]],
  [/mystery|crime|detective/, ["mistero"]], [/horror/, ["horror"]], [/thriller|suspense/, ["thriller"]], [/psychological/, ["psicologico"]], [/histor|jidaigeki|samurai/, ["storico"]],
  [/yuri/, ["yuri"]], [/yaoi|boys' love/, ["boys-love"]], [/coming-of-age/, ["formazione"]], [/apocalyp/, ["post-apocalittico"]], [/spokon|sport/, ["sport"]],
  [/vampire/, ["vampiri", "soprannaturale"]], [/cyberpunk/, ["cyberpunk", "fantascienza"]], [/time.travel/, ["viaggi-nel-tempo"]], [/famil|children/, ["famiglia"]],
  [/militar|war/, ["militare"]], [/music|idol|band/, ["musica"]],
];
export function mapGenres(labels: string[]): string[] {
  const out = new Set<string>();
  for (const l of labels.map((x) => x.toLowerCase())) for (const [re, slugs] of RULES) if (re.test(l)) slugs.forEach((s) => out.add(s));
  return [...out];
}
export const isAdult = (labels: string[]) => labels.some((l) => /hentai|pornograph|erotic/i.test(l));
