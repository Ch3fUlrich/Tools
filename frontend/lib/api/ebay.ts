/* global FormData */
import type {
  AgentGuide,
  AgentToken,
  CategoryRules,
  CategorySuggestion,
  CreatedAgentToken,
  DetectedArticleDraft,
  EbayItem,
  EbayOptionsCatalogue,
  EbaySellerSettings,
  PriceSummary,
  PublishOutcome,
  TempImage,
  UpdateEbaySettingsPayload,
  UpsertEbayItemPayload,
  ValidationIssue,
} from '@/lib/types/ebay';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || '';
const BASE = '/api/tools/ebay';

async function ebayFetch<T>(
  path: string,
  options: RequestInit = {},
  errorPrefix: string
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    credentials: 'include',
  });

  if (!response.ok) {
    if (response.status === 401) {
      try {
        window.dispatchEvent(new CustomEvent('auth:session-expired'));
      } catch {
        // ignore in non-browser tests
      }
    }
    let detail = '';
    try {
      const text = await response.text();
      try {
        const parsed = JSON.parse(text);
        detail = parsed?.error || text;
      } catch {
        detail = text;
      }
    } catch {
      // ignore
    }
    throw new Error(
      detail ? `${errorPrefix} (${response.status}): ${detail}` : `${errorPrefix} (${response.status})`
    );
  }

  const contentType = response.headers?.get?.('content-type') || '';
  if (contentType.includes('text/csv')) {
    return (await response.text()) as unknown as T;
  }
  return (await response.json()) as T;
}

export async function listEbayItems(): Promise<{
  items: EbayItem[];
  issues: ValidationIssue[];
  rules: Record<string, CategoryRules>;
}> {
  return ebayFetch(`${BASE}/items`, {}, 'Failed to load eBay items');
}

export async function createEbayItem(
  payload: UpsertEbayItemPayload
): Promise<{ item: EbayItem }> {
  return ebayFetch(
    `${BASE}/items`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    'Failed to create item'
  );
}

export async function updateEbayItem(
  sku: string,
  payload: UpsertEbayItemPayload
): Promise<{ item: EbayItem }> {
  return ebayFetch(
    `${BASE}/items/${encodeURIComponent(sku)}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    'Failed to update item'
  );
}

export async function deleteEbayItem(sku: string): Promise<{ deleted: boolean }> {
  return ebayFetch(
    `${BASE}/items/${encodeURIComponent(sku)}`,
    { method: 'DELETE' },
    'Failed to delete item'
  );
}

export async function importEbayJsonCatalog(
  catalogJson: string,
  driveImagesJson?: string
): Promise<{ imported: number; missingImages: string[] }> {
  return ebayFetch(
    `${BASE}/items/import-json`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ catalogJson, driveImagesJson }),
    },
    'Failed to import JSON catalog'
  );
}

export async function validateEbayItems(
  skus: string[] = [],
  refreshRules = false
): Promise<{
  issues: ValidationIssue[];
  errorCount: number;
  warningCount: number;
  valid: boolean;
}> {
  return ebayFetch(
    `${BASE}/validate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ skus, refreshRules }),
    },
    'Validation failed'
  );
}

export async function exportEbayCsv(opts: {
  action?: 'Add' | 'Revise';
  includeListed?: boolean;
  force?: boolean;
  skus?: string[];
}): Promise<string> {
  return ebayFetch<string>(
    `${BASE}/export-csv`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts),
    },
    'Failed to export CSV'
  );
}

export async function importEbayResults(csvContent: string): Promise<{
  parsed: number;
  updated: number;
}> {
  return ebayFetch(
    `${BASE}/import-results`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csvContent }),
    },
    'Failed to import Seller Hub report'
  );
}

export async function publishEbayItems(
  skus: string[] = [],
  force = false
): Promise<{ outcomes: PublishOutcome[] }> {
  return ebayFetch(
    `${BASE}/publish`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ skus, force }),
    },
    'Publish failed'
  );
}

export async function searchEbayCategories(
  query: string
): Promise<{ suggestions: CategorySuggestion[] }> {
  return ebayFetch(
    `${BASE}/categories/search?q=${encodeURIComponent(query)}`,
    {},
    'Category search failed'
  );
}

export async function getEbayCategoryRules(
  categoryId: string,
  refresh = false
): Promise<{ rules: CategoryRules; cached: boolean }> {
  return ebayFetch(
    `${BASE}/categories/${encodeURIComponent(categoryId)}/rules?refresh=${refresh}`,
    {},
    'Failed to fetch category rules'
  );
}

export async function priceCheckEbay(payload: {
  query: string;
  categoryId?: string;
  condition?: string;
  limit?: number;
}): Promise<PriceSummary> {
  return ebayFetch(
    `${BASE}/price-check`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    'Price check failed'
  );
}

export async function listTempEbayImages(): Promise<{ images: TempImage[] }> {
  return ebayFetch(`${BASE}/images`, {}, 'Failed to load temporary images');
}

export async function uploadTempEbayImage(
  file: File,
  ttlHours = 168
): Promise<TempImage> {
  const form = new FormData();
  form.append('file', file);
  form.append('ttlHours', String(ttlHours));
  return ebayFetch(
    `${BASE}/images`,
    {
      method: 'POST',
      body: form,
    },
    'Image upload failed'
  );
}

export async function cropTempEbayImage(
  id: string,
  box: { left: number; top: number; right: number; bottom: number }
): Promise<TempImage> {
  return ebayFetch(
    `${BASE}/images/${encodeURIComponent(id)}/crop`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(box),
    },
    'Image crop failed'
  );
}

export async function rotateTempEbayImage(
  idOrToken: string,
  degrees: number,
  ttlHours?: number
): Promise<TempImage> {
  return ebayFetch(
    `${BASE}/images/${encodeURIComponent(idOrToken)}/rotate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ degrees, ...(ttlHours != null ? { ttlHours } : {}) }),
    },
    'Image rotation failed'
  );
}

export async function splitTempEbayImage(
  id: string,
  columns: number,
  rows: number
): Promise<{ images: TempImage[] }> {
  return ebayFetch(
    `${BASE}/images/${encodeURIComponent(id)}/split`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ columns, rows }),
    },
    'Image split failed'
  );
}

export async function deleteTempEbayImage(id: string): Promise<{ deleted: boolean }> {
  return ebayFetch(
    `${BASE}/images/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    'Failed to delete image'
  );
}

export async function checkEbayImageUrls(urls: string[]): Promise<{
  results: Array<{ url: string; ok: boolean; detail: string }>;
}> {
  return ebayFetch(
    `${BASE}/images/check`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urls }),
    },
    'Image check failed'
  );
}

export async function analyzeEbayPhotos(payload: {
  tempImageIds: string[];
  imageUrls?: string[];
  hint?: string;
  language?: string;
}): Promise<{ articles: DetectedArticleDraft[] }> {
  return ebayFetch(
    `${BASE}/analyze`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    'AI photo analysis failed'
  );
}

export async function getEbaySettings(): Promise<EbaySellerSettings> {
  return ebayFetch(`${BASE}/settings`, {}, 'Failed to load eBay settings');
}

export async function updateEbaySettings(
  payload: UpdateEbaySettingsPayload
): Promise<EbaySellerSettings> {
  return ebayFetch(
    `${BASE}/settings`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    'Failed to update eBay settings'
  );
}

export async function getEbayAuthUrl(): Promise<{ url: string }> {
  return ebayFetch(`${BASE}/auth/url`, {}, 'Failed to get eBay consent URL');
}

export async function exchangeEbayAuthCode(code: string): Promise<{ connected: boolean }> {
  return ebayFetch(
    `${BASE}/auth/exchange`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    },
    'Failed to exchange eBay code'
  );
}

export async function discoverEbayPolicies(): Promise<{
  fulfillmentPolicyId: string;
  paymentPolicyId: string;
  returnPolicyId: string;
  merchantLocationKey: string;
}> {
  return ebayFetch(
    `${BASE}/policies/discover`,
    { method: 'POST' },
    'Failed to discover eBay business policies'
  );
}

export async function listEbayAgentTokens(): Promise<{ tokens: AgentToken[] }> {
  return ebayFetch(`${BASE}/tokens`, {}, 'Failed to list agent tokens');
}

export async function createEbayAgentToken(
  name: string,
  expiresInDays = 90
): Promise<CreatedAgentToken> {
  return ebayFetch(
    `${BASE}/tokens`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, expiresInDays }),
    },
    'Failed to create agent token'
  );
}

export async function deleteEbayAgentToken(id: string): Promise<{ deleted: boolean }> {
  return ebayFetch(
    `${BASE}/tokens/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    'Failed to revoke agent token'
  );
}

export async function getEbayAgentGuide(): Promise<AgentGuide> {
  return ebayFetch(`${BASE}/agent-guide`, {}, 'Failed to fetch agent guide');
}

export async function getEbayOptions(marketplace?: string): Promise<EbayOptionsCatalogue> {
  const qs = marketplace ? `?marketplace=${encodeURIComponent(marketplace)}` : '';
  return ebayFetch(`${BASE}/options${qs}`, {}, 'Failed to load eBay options');
}
