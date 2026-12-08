import type { PlatformId } from './types';

export interface PlatformInfo {
  id: PlatformId;
  name: string;
  color: string;
  /** Page where a new listing is created (opened inside the in-app browser). */
  sellUrl: string;
  /** Home page used to log in once. */
  loginUrl: string;
  titleMax: number;
  descriptionMax: number;
  /** Does the platform's audience respond to hashtags in the description? */
  hashtags: boolean;
  /**
   * Seller-side fee estimate, used to suggest a slightly higher price where the
   * seller pays commissions (verified 2026-12, heuristic — check your account).
   */
  sellerFeePct: number;
  sellerFeeFixed: number;
  /** Tone hint for the AI. */
  style: string;
}

export const PLATFORMS: Record<PlatformId, PlatformInfo> = {
  vinted: {
    id: 'vinted',
    name: 'Vinted',
    color: '#09B1BA',
    sellUrl: 'https://www.vinted.it/items/new',
    loginUrl: 'https://www.vinted.it/member/signup/select_type',
    titleMax: 60,
    descriptionMax: 2000,
    hashtags: true,
    sellerFeePct: 0,
    sellerFeeFixed: 0,
    style:
      'informale e amichevole, frasi brevi, emoji con moderazione, hashtag finali pertinenti',
  },
  ebay: {
    id: 'ebay',
    name: 'eBay',
    color: '#E53238',
    sellUrl: 'https://www.ebay.it/sl/prelist/suggest',
    loginUrl: 'https://signin.ebay.it/',
    titleMax: 80,
    descriptionMax: 4000,
    hashtags: false,
    sellerFeePct: 0.08,
    sellerFeeFixed: 0.35,
    style:
      'professionale e completo, titolo ricco di parole chiave (marca, modello, taglia, colore), elenco puntato di caratteristiche, niente hashtag',
  },
  subito: {
    id: 'subito',
    name: 'Subito',
    color: '#F9423A',
    sellUrl: 'https://www.subito.it/inserisci-annuncio',
    loginUrl: 'https://areariservata.subito.it/login_form',
    titleMax: 50,
    descriptionMax: 2000,
    hashtags: false,
    sellerFeePct: 0,
    sellerFeeFixed: 0,
    style: 'chiaro e diretto, dettagli pratici (stato, misure, ritiro/spedizione), niente hashtag',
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
    sellerFeePct: 0.033,
    sellerFeeFixed: 0.2,
    style:
      'giovane e trendy, menziona lo stile (vintage, y2k, streetwear) se pertinente, massimo 5 hashtag',
  },
  wallapop: {
    id: 'wallapop',
    name: 'Wallapop',
    color: '#13C1AC',
    sellUrl: 'https://it.wallapop.com/app/catalog/upload',
    loginUrl: 'https://it.wallapop.com/',
    titleMax: 50,
    descriptionMax: 640,
    hashtags: false,
    sellerFeePct: 0,
    sellerFeeFixed: 0,
    style: 'breve e concreto, poche righe',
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
  },
};

export const PLATFORM_IDS = Object.keys(PLATFORMS) as PlatformId[];
