import type { EbayOptionsCatalogue } from '@/lib/types/ebay';

/**
 * Initial fallback matching the backend canonical catalogue (`GET /api/tools/ebay/options`).
 * Always superseded at runtime by the live backend response for the active marketplace.
 */
export const DEFAULT_EBAY_OPTIONS: EbayOptionsCatalogue = {
  marketplaceId: 'EBAY_DE',
  currency: 'EUR',
  currencySymbol: '€',
  shippingPresets: [
    {
      id: 'pickup',
      label: 'Abholung (Nur Selbstabholung · €0.00)',
      shortLabel: 'Abholung',
      serviceCode: 'DE_Pickup',
      cost: 0.0,
      currency: 'EUR',
      currencySymbol: '€',
      maxWeightKg: null,
      insured: false,
      isPickup: true,
      description: 'Nur Barzahlung/Abholung vor Ort (z. B. Fahrrad, Sperrgut).',
    },
    {
      id: 'free_shipping',
      label: 'Kostenloser Versand (DHL Paket · €0.00)',
      shortLabel: 'Kostenlos',
      serviceCode: 'DE_DHLPaket',
      cost: 0.0,
      currency: 'EUR',
      currencySymbol: '€',
      maxWeightKg: 31.5,
      insured: true,
      isPickup: false,
      description: 'Versandkosten übernimmt der Verkäufer.',
    },
    {
      id: 'grossbrief',
      label: 'Deutsche Post Großbrief (€1.80)',
      shortLabel: 'Großbrief',
      serviceCode: 'DE_DeutschePostBrief',
      cost: 1.8,
      currency: 'EUR',
      currencySymbol: '€',
      maxWeightKg: 0.5,
      insured: false,
      isPickup: false,
      description: 'Flache Artikel bis 500 g, max. 2 cm Höhe.',
    },
    {
      id: 'warensendung',
      label: 'Deutsche Post Warensendung (€2.55)',
      shortLabel: 'Warensendung',
      serviceCode: 'DE_DPBuecherWarensendung',
      cost: 2.55,
      currency: 'EUR',
      currencySymbol: '€',
      maxWeightKg: 1.0,
      insured: false,
      isPickup: false,
      description: 'Kleinteile & Zubehör bis 1 kg, max. 5 cm Höhe.',
    },
    {
      id: 'dhl_paeckchen_s',
      label: 'DHL Päckchen S bis 2 kg (€4.19)',
      shortLabel: 'DHL Päckchen S',
      serviceCode: 'DE_DHLPackchen',
      cost: 4.19,
      currency: 'EUR',
      currencySymbol: '€',
      maxWeightKg: 2.0,
      insured: false,
      isPickup: false,
      description: 'Kompakte Kartons (z. B. OVP, Akkus, Ständer) unversichert.',
    },
    {
      id: 'hermes_s',
      label: 'Hermes S-Paket versichert (€4.89)',
      shortLabel: 'Hermes S',
      serviceCode: 'DE_HermesPaket',
      cost: 4.89,
      currency: 'EUR',
      currencySymbol: '€',
      maxWeightKg: 25.0,
      insured: true,
      isPickup: false,
      description: 'Günstiger versicherter Paketversand inkl. Sendungsverfolgung.',
    },
    {
      id: 'dhl_paket_2kg',
      label: 'DHL Paket 2 kg versichert (€6.19)',
      shortLabel: 'DHL Paket 2 kg',
      serviceCode: 'DE_DHLPaket',
      cost: 6.19,
      currency: 'EUR',
      currencySymbol: '€',
      maxWeightKg: 2.0,
      insured: true,
      isPickup: false,
      description: 'Versichert bis 500 € inkl. Sendungsverfolgung (bis 2 kg).',
    },
    {
      id: 'dhl_paket_5kg',
      label: 'DHL Paket 5 kg versichert (€7.69)',
      shortLabel: 'DHL Paket 5 kg',
      serviceCode: 'DE_DHLPaket',
      cost: 7.69,
      currency: 'EUR',
      currencySymbol: '€',
      maxWeightKg: 5.0,
      insured: true,
      isPickup: false,
      description: 'Standard-Paket versichert bis 500 € (bis 5 kg).',
    },
    {
      id: 'dhl_paket_10kg',
      label: 'DHL Paket 10 kg versichert (€10.49)',
      shortLabel: 'DHL Paket 10 kg',
      serviceCode: 'DE_DHLPaket',
      cost: 10.49,
      currency: 'EUR',
      currencySymbol: '€',
      maxWeightKg: 10.0,
      insured: true,
      isPickup: false,
      description: 'Schwere Elektronik oder Fahrradteile (bis 10 kg).',
    },
    {
      id: 'dhl_paket_31kg',
      label: 'DHL Paket bis 31,5 kg (€19.99)',
      shortLabel: 'DHL Paket 31,5 kg',
      serviceCode: 'DE_DHLPaket',
      cost: 19.99,
      currency: 'EUR',
      currencySymbol: '€',
      maxWeightKg: 31.5,
      insured: true,
      isPickup: false,
      description: 'Großpakete & schwere Komponenten bis 31,5 kg.',
    },
  ],
  listingFormats: [
    { value: 'Auction', label: 'Auction' },
    { value: 'FixedPrice', label: 'Fixed Price' },
  ],
  conditions: [
    { value: 'NEW', label: 'New' },
    { value: 'NEW_OTHER', label: 'New (Other)' },
    { value: 'SELLER_REFURBISHED', label: 'Refurbished' },
    { value: 'LIKE_NEW', label: 'Like New' },
    { value: 'USED_EXCELLENT', label: 'Used · Excellent' },
    { value: 'USED_VERY_GOOD', label: 'Used · Very Good' },
    { value: 'USED_GOOD', label: 'Used · Good' },
    { value: 'USED_ACCEPTABLE', label: 'Used · Acceptable' },
    { value: 'FOR_PARTS_OR_NOT_WORKING', label: 'For Parts / Defect' },
  ],
  dispatchDays: [1, 2, 3, 5],
  auctionDurations: [3, 5, 7, 10],
  returnsOptions: [
    { value: 'ReturnsNotAccepted', label: 'No Returns (Private)' },
    { value: 'ReturnsAccepted', label: 'Returns Accepted' },
  ],
  marketplaces: [
    { value: 'EBAY_DE', label: 'DE (Germany)' },
    { value: 'EBAY_AT', label: 'AT (Austria)' },
    { value: 'EBAY_CH', label: 'CH (Switzerland)' },
    { value: 'EBAY_US', label: 'US (United States)' },
    { value: 'EBAY_GB', label: 'UK (United Kingdom)' },
  ],
  environments: [
    { value: 'PRODUCTION', label: 'Production' },
    { value: 'SANDBOX', label: 'Sandbox' },
  ],
  photoTtlHours: [24, 168, 720],
  statuses: [
    { value: 'all', label: 'All' },
    { value: 'pending', label: 'Pending' },
    { value: 'listed', label: 'Listed' },
    { value: 'failed', label: 'Failed' },
  ],
};

/**
 * Rewrites Google Drive share links (`drive.google.com/file/d/<ID>/...`, `?id=<ID>`)
 * into direct HTTPS image URLs (`https://lh3.googleusercontent.com/d/<ID>`) and
 * Dropbox `dl=0` links into `?raw=1` so eBay can download them cleanly.
 */
export function normalizeCloudImageUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host === 'drive.google.com' || host === 'docs.google.com') {
      const match = parsed.pathname.match(/\/file\/d\/([^/]+)/);
      if (match?.[1]) {
        return `https://lh3.googleusercontent.com/d/${match[1]}`;
      }
      const id = parsed.searchParams.get('id')?.trim();
      if (id) {
        return `https://lh3.googleusercontent.com/d/${id}`;
      }
    } else if (host === 'www.dropbox.com' || host === 'dropbox.com') {
      parsed.searchParams.delete('dl');
      parsed.searchParams.set('raw', '1');
      return parsed.toString();
    }
  } catch {
    return trimmed;
  }
  return trimmed;
}

export function isLocalhostImageUrl(url: string): boolean {
  const lower = url.trim().toLowerCase();
  return (
    lower.startsWith('http://localhost') ||
    lower.startsWith('https://localhost') ||
    lower.startsWith('http://127.0.0.1') ||
    lower.startsWith('https://127.0.0.1')
  );
}
