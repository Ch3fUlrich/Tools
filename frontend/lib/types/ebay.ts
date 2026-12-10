export type ListingStatus = 'pending' | 'listed' | 'failed';

export type ListingFormat = 'Auction' | 'FixedPrice';

export type EbayCondition =
  | 'NEW'
  | 'NEW_OTHER'
  | 'SELLER_REFURBISHED'
  | 'LIKE_NEW'
  | 'USED_EXCELLENT'
  | 'USED_VERY_GOOD'
  | 'USED_GOOD'
  | 'USED_ACCEPTABLE'
  | 'FOR_PARTS_OR_NOT_WORKING';

export interface EbayItem {
  sku: string;
  title: string;
  titleEn: string;
  categoryId: string;
  price: number;
  startPrice?: number | null;
  listingFormat: ListingFormat;
  quantity: number;
  condition: EbayCondition | string;
  conditionDescription: string;
  brand: string;
  model: string;
  aspects: Record<string, string[]>;
  description: string;
  images: string[];
  imageUrls: string[];
  shippingService?: string | null;
  shippingCost?: number | null;
  verified?: boolean;
  listingStatus: ListingStatus;
  ebayItemId: string;
  ebayOfferId: string;
  statusMessage: string;
  reportedAt?: string | null;
}

export interface UpsertEbayItemPayload {
  sku: string;
  title: string;
  titleEn?: string;
  categoryId: string;
  price: number;
  startPrice?: number | null;
  listingFormat: ListingFormat;
  quantity: number;
  condition: string;
  conditionDescription?: string;
  brand?: string;
  model?: string;
  aspects: Record<string, string[]>;
  description: string;
  images: string[];
  imageUrls: string[];
  shippingService?: string | null;
  shippingCost?: number | null;
  verified?: boolean;
}

export interface ValidationIssue {
  level: 'ERROR' | 'WARNING';
  sku: string;
  message: string;
}

export interface CategoryRules {
  categoryId: string;
  conditionIds: string[];
  conditionRequired: boolean;
  requiredAspects: string[];
  singleValueAspects: string[];
  multiValueAspects: string[];
  selectionOnlyValues: Record<string, string[]>;
}

export interface CategorySuggestion {
  categoryId: string;
  categoryName: string;
  path: string;
}

export interface MarketOffer {
  title: string;
  price: number;
  currency: string;
  condition: string;
  url: string;
}

export interface PriceSummary {
  query: string;
  total: number;
  sampleSize: number;
  currency: string;
  lowest: number | null;
  median: number | null;
  highest: number | null;
  suggestedAuctionStart: number | null;
  offers: MarketOffer[];
}

export interface TempImage {
  id: string;
  token: string;
  filename: string;
  width: number;
  height: number;
  bytes: number;
  publicUrl: string;
  expiresAt: string;
}

export interface DetectedArticleDraft {
  sku: string;
  title: string;
  titleEn: string;
  brand: string;
  model: string;
  condition: string;
  conditionDescription: string;
  description: string;
  categoryId?: string;
  categoryName?: string;
  categoryQuery: string;
  priceQuery: string;
  estimatedPrice: number;
  suggestedStartPrice?: number | null;
  aspects: Record<string, string[]>;
  sourceImageIndex: number;
  cropBox?: [number, number, number, number] | null;
  rotationDegrees?: number;
}

export interface EbaySellerSettings {
  environment: 'PRODUCTION' | 'SANDBOX' | string;
  marketplaceId: string;
  itemLocation: string;
  postalCode: string;
  dispatchDays: number;
  shippingService: string;
  shippingCost: number;
  returnsOption: string;
  auctionDays: number;
  merchantLocationKey: string;
  fulfillmentPolicyId: string;
  paymentPolicyId: string;
  returnPolicyId: string;
  ebayRedirectUri: string;
  llmBaseUrl: string;
  llmModel: string;
  driveFolderHint: string;
  imageHostProvider?: 'local' | 'imgbb' | 'drive' | string;
  imageHostPublicUrl?: string;
  hasImageHostApiKey?: boolean;
  hasEbayCredentials: boolean;
  hasUserEbayCredentials: boolean;
  hasEbayRefreshToken: boolean;
  hasLlmApiKey: boolean;
  canPublish: boolean;
}

export interface UpdateEbaySettingsPayload {
  environment?: string;
  marketplaceId?: string;
  itemLocation?: string;
  postalCode?: string;
  dispatchDays?: number;
  shippingService?: string;
  shippingCost?: number;
  returnsOption?: string;
  auctionDays?: number;
  merchantLocationKey?: string;
  fulfillmentPolicyId?: string;
  paymentPolicyId?: string;
  returnPolicyId?: string;
  ebayRedirectUri?: string;
  llmBaseUrl?: string;
  llmModel?: string;
  driveFolderHint?: string;
  imageHostProvider?: string;
  imageHostPublicUrl?: string;
  imageHostApiKey?: string;
  ebayClientId?: string;
  ebayClientSecret?: string;
  ebayRefreshToken?: string;
  llmApiKey?: string;
  clearEbayCredentials?: boolean;
  clearLlmApiKey?: boolean;
  clearImageHostApiKey?: boolean;
}

export interface AgentToken {
  id: string;
  name: string;
  tokenPrefix: string;
  lastUsedAt?: string | null;
  expiresAt?: string | null;
  createdAt: string;
}

export interface CreatedAgentToken {
  id: string;
  name: string;
  token: string;
  tokenPrefix: string;
  expiresAt?: string | null;
}

export interface PublishOutcome {
  sku: string;
  offerId: string;
  listingId: string;
  ok: boolean;
  error: string;
}

export interface AgentGuide {
  name: string;
  version: string;
  auth: {
    type: string;
    header: string;
    obtainFrom: string;
  };
  workflow: string[];
  articleCreationRules?: Record<string, string>;
  endpoints: Record<string, string>;
}

export interface ShippingPreset {
  id: string;
  label: string;
  shortLabel: string;
  serviceCode: string;
  cost: number;
  currency: string;
  currencySymbol: string;
  maxWeightKg?: number | null;
  insured: boolean;
  isPickup: boolean;
  description: string;
}

export interface OptionChoice {
  value: string;
  label: string;
}

export interface EbayOptionsCatalogue {
  marketplaceId: string;
  currency: string;
  currencySymbol: string;
  shippingPresets: ShippingPreset[];
  listingFormats: OptionChoice[];
  conditions: OptionChoice[];
  dispatchDays: number[];
  auctionDurations: number[];
  returnsOptions: OptionChoice[];
  marketplaces: OptionChoice[];
  environments: OptionChoice[];
  photoTtlHours: number[];
  statuses: OptionChoice[];
}
