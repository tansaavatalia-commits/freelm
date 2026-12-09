export type PlatformId =
  | 'wallapop'
  | 'vinted'
  | 'milanuncios'
  | 'facebook'
  | 'depop'
  | 'todocoleccion';

/** Language the listings are written in (the app UI stays Italian). */
export type ListingLang = 'es' | 'ca' | 'en' | 'it' | 'hr';
/** Vinted accounts belong to one country site (vinted.es, vinted.hr, …). */
export type VintedCountry = 'es' | 'hr' | 'it';

export type Condition =
  | 'nuovo_con_cartellino'
  | 'nuovo_senza_cartellino'
  | 'ottime'
  | 'buone'
  | 'discrete';

export type ItemStatus = 'bozza' | 'in_vendita' | 'venduto';

/** State of one item on one marketplace. */
export interface PlatformListing {
  title: string;
  description: string;
  price: number;
  /** Has the user published it there? */
  published: boolean;
  publishedAt?: number;
  /** Must be removed there because the item sold elsewhere. */
  needsRemoval?: boolean;
  removedAt?: number;
}

export interface Item {
  id: string;
  createdAt: number;
  updatedAt: number;
  /** Last price drop: restarts the "stale" timer without touching createdAt. */
  repricedAt?: number;
  /** Local file URIs (app document directory). The first one is the cover. */
  photos: string[];
  title: string;
  description: string;
  category: string;
  brand: string;
  size: string;
  color: string;
  material: string;
  condition: Condition;
  keywords: string[];
  /** What the user paid for it (EUR). */
  cost: number;
  /** Suggested / chosen base price (EUR). */
  price: number;
  priceMin?: number;
  priceMax?: number;
  /** Shipping parcel size hint for Vinted-style platforms. */
  parcel: 'piccolo' | 'medio' | 'grande';
  status: ItemStatus;
  listings: Partial<Record<PlatformId, PlatformListing>>;
  soldOn?: PlatformId;
  soldPrice?: number;
  soldAt?: number;
  notes: string;
}

export interface AiProviderConfig {
  /** 'rivendo' is the built-in, key-less AI served by the app's own Worker. */
  id: 'rivendo' | 'gemini' | 'openrouter' | 'groq';
  apiKey: string;
  model: string;
  enabled: boolean;
}

export interface Settings {
  providers: AiProviderConfig[];
  /** Platforms the user sells on (shown in the publish flow). */
  platforms: PlatformId[];
  /** Mark-up applied per platform on top of the base price, to absorb fees. */
  feeMarkup: boolean;
  /** Press Publish on the sites automatically and move on to the next one. */
  autoPublish: boolean;
  listingLanguage: ListingLang;
  /** 'ask': every change needs an ok; 'smart': small reversible changes are applied directly. */
  agentAutonomy: 'ask' | 'smart';
  /** Let the agents run the daily routine in the cloud (proposals only). */
  cloudAutopilot: boolean;
  /** Address of the Rivendo web app, for native builds that were not given one at build time. */
  cloudUrl: string;
  /** Which Vinted site the user's account is on. */
  vintedCountry: VintedCountry;
  /** Free-text style hints for every description ("spedisco in 24h", ...). */
  signature: string;
  /** Days without a sale before the app proposes a price drop. */
  staleDays: number;
}
