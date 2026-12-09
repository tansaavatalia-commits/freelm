import type { ListingLang, PlatformId, VintedCountry } from './types';

export interface PlatformInfo {
  id: PlatformId;
  name: string;
  color: string;
  /** Page where a new listing is created (opened inside the in-app browser). */
  sellUrl: string;
  /** Page used to log in once. */
  loginUrl: string;
  titleMax: number;
  descriptionMax: number;
  /** Does the platform's audience respond to hashtags in the description? */
  hashtags: boolean;
  /**
   * Seller-side fee estimate, used to suggest a slightly higher price where the
   * seller pays commissions. Heuristics for the Spanish sites (verified 2026-12) —
   * check your own account, they change.
   */
  sellerFeePct: number;
  sellerFeeFixed: number;
  /** Tone hint for the AI. */
  style: string;
  /** What sells there, shown in Settings. */
  bestFor: string;
}

/** Marketplaces usable from Spain. */
export const PLATFORMS: Record<PlatformId, PlatformInfo> = {
  wallapop: {
    id: 'wallapop',
    name: 'Wallapop',
    color: '#13C1AC',
    sellUrl: 'https://es.wallapop.com/app/catalog/upload',
    loginUrl: 'https://es.wallapop.com/login',
    titleMax: 50,
    descriptionMax: 640,
    hashtags: false,
    // The buyer pays the protection/shipping fee; selling is free for the seller.
    sellerFeePct: 0,
    sellerFeeFixed: 0,
    style: 'breve e concreto, poche righe, dettagli pratici (stato, misure, envío o recogida en mano)',
    bestFor: 'Di tutto: la più usata in Spagna',
  },
  vinted: {
    id: 'vinted',
    name: 'Vinted',
    color: '#09B1BA',
    sellUrl: 'https://www.vinted.es/items/new',
    loginUrl: 'https://www.vinted.es/member/signup/select_type',
    titleMax: 60,
    descriptionMax: 2000,
    hashtags: true,
    // The buyer pays the "protección al comprador" fee.
    sellerFeePct: 0,
    sellerFeeFixed: 0,
    style: 'informale e amichevole, frasi brevi, emoji con moderazione, hashtag finali pertinenti',
    bestFor: 'Abbigliamento, scarpe, accessori, giochi',
  },
  milanuncios: {
    id: 'milanuncios',
    name: 'Milanuncios',
    color: '#FF6000',
    sellUrl: 'https://www.milanuncios.com/publicar-anuncios-gratis/',
    loginUrl: 'https://www.milanuncios.com/mis-anuncios/',
    titleMax: 70,
    descriptionMax: 3000,
    hashtags: false,
    sellerFeePct: 0,
    sellerFeeFixed: 0,
    style: 'chiaro e completo, titolo con parole chiave (marca, modello, taglia), dettagli pratici, niente hashtag',
    bestFor: 'Elettronica, casa, sport, motori, oggetti grandi',
  },
  facebook: {
    id: 'facebook',
    name: 'Facebook Marketplace',
    color: '#1877F2',
    sellUrl: 'https://www.facebook.com/marketplace/create/item',
    loginUrl: 'https://www.facebook.com/login',
    titleMax: 100,
    descriptionMax: 2000,
    hashtags: false,
    sellerFeePct: 0,
    sellerFeeFixed: 0,
    style: 'colloquiale e locale, invita a scrivere in privato',
    bestFor: 'Vendite locali, mobili, oggetti per la casa',
  },
  depop: {
    id: 'depop',
    name: 'Depop',
    color: '#FF2300',
    sellUrl: 'https://www.depop.com/products/create/',
    loginUrl: 'https://www.depop.com/login/',
    titleMax: 0,
    descriptionMax: 1000,
    hashtags: true,
    // Payment processing on the seller.
    sellerFeePct: 0.033,
    sellerFeeFixed: 0.2,
    style: 'giovane e trendy, menziona lo stile (vintage, y2k, streetwear) se pertinente, massimo 5 hashtag',
    bestFor: 'Moda vintage, streetwear, pezzi particolari',
  },
  todocoleccion: {
    id: 'todocoleccion',
    name: 'Todocoleccion',
    color: '#B8860B',
    sellUrl: 'https://www.todocoleccion.net/vender',
    loginUrl: 'https://www.todocoleccion.net/acceder',
    titleMax: 90,
    descriptionMax: 3000,
    hashtags: false,
    // Commission on the final price, charged to the seller.
    sellerFeePct: 0.08,
    sellerFeeFixed: 0,
    style: 'preciso e da collezionista: epoca, edizione, marca, stato di conservazione, misure; niente hashtag',
    bestFor: 'Collezionismo, antiquariato, libri, vinili, giocattoli d\'epoca',
  },
};

export const PLATFORM_IDS = Object.keys(PLATFORMS) as PlatformId[];

export function isPlatformId(id: string): id is PlatformId {
  return id in PLATFORMS;
}

/** Vinted country sites: an account only works on its own country's site. */
export const VINTED_COUNTRIES: Record<VintedCountry, { label: string; host: string; lang: ListingLang }> = {
  es: { label: 'Spagna', host: 'www.vinted.es', lang: 'es' },
  hr: { label: 'Croazia', host: 'www.vinted.hr', lang: 'hr' },
  it: { label: 'Italia', host: 'www.vinted.it', lang: 'it' },
};

/** URLs and site language for a platform, honouring the user's Vinted country. */
export function platformSite(
  platform: PlatformId,
  settings: { vintedCountry?: VintedCountry } = {},
): { sellUrl: string; loginUrl: string; homeUrl: string; siteLang: ListingLang } {
  const info = PLATFORMS[platform];
  let { sellUrl, loginUrl } = info;
  let siteLang: ListingLang = 'es';
  if (platform === 'vinted' && settings.vintedCountry && settings.vintedCountry !== 'es') {
    const c = VINTED_COUNTRIES[settings.vintedCountry];
    sellUrl = sellUrl.replace('www.vinted.es', c.host);
    loginUrl = loginUrl.replace('www.vinted.es', c.host);
    siteLang = c.lang;
  }
  return { sellUrl, loginUrl, homeUrl: `https://${new URL(sellUrl).host}/`, siteLang };
}
