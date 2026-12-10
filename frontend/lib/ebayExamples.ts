import type { EbayItem, UpsertEbayItemPayload } from '@/lib/types/ebay';

function makeSvgPreview(
  title: string,
  subtitle: string,
  bgStart: string,
  bgEnd: string,
  badge: string
): string {
  const safe = (v: string) =>
    v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bgStart}"/><stop offset="100%" stop-color="${bgEnd}"/></linearGradient></defs><rect width="800" height="600" fill="url(#g)"/><rect x="36" y="36" width="728" height="528" rx="28" fill="rgba(15,23,42,0.38)" stroke="rgba(255,255,255,0.22)" stroke-width="2"/><rect x="64" y="64" width="160" height="36" rx="18" fill="rgba(255,255,255,0.18)"/><text x="144" y="88" font-family="system-ui,sans-serif" font-size="16" font-weight="700" fill="#ffffff" text-anchor="middle">${safe(badge)}</text><text x="400" y="290" font-family="system-ui,sans-serif" font-size="38" font-weight="800" fill="#ffffff" text-anchor="middle">${safe(title)}</text><text x="400" y="340" font-family="system-ui,sans-serif" font-size="22" font-weight="500" fill="#e2e8f0" text-anchor="middle">${safe(subtitle)}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const DEMO_EBAY_ITEMS: EbayItem[] = [
  {
    sku: 'DEMO-MTB-DROPPER',
    title: 'Giant Contact Switch Vario Sattelstütze 30,9mm Dropper Post',
    titleEn: 'Giant Contact Switch Dropper Seatpost 30.9mm',
    categoryId: '58101',
    price: 75,
    startPrice: 45,
    listingFormat: 'Auction',
    quantity: 1,
    condition: 'USED_GOOD',
    conditionDescription: 'Technisch einwandfrei, leichte Gebrauchsspuren am Tauchrohr.',
    brand: 'Giant',
    model: 'Contact Switch',
    aspects: { Marke: ['Giant'], Durchmesser: ['30,9 mm'] },
    description:
      '<p>Voll funktionsfähige <strong>Giant Contact Switch</strong> Vario-Sattelstütze inkl. Anleitung.</p><ul><li>Durchmesser: 30,9 mm</li><li>Inkl. Remote-Hebel</li></ul>',
    images: [],
    imageUrls: [
      makeSvgPreview('Giant Contact Switch', 'Vario Sattelstütze 30,9 mm · Foto 1/2', '#1e293b', '#0f766e', 'DEMO · BIKE'),
      makeSvgPreview('Zubehör & Anleitung', 'Vollständiger Lieferumfang · Foto 2/2', '#0f172a', '#0369a1', 'FOTO 2'),
    ],
    shippingService: 'DE_DHLPaket',
    shippingCost: 6.19,
    listingStatus: 'pending',
    ebayItemId: '',
    ebayOfferId: '',
    statusMessage: '',
  },
  {
    sku: 'DEMO-HEADPHONES-ANC',
    title: 'Sony WH-1000XM5 Over-Ear Bluetooth Kopfhörer ANC Schwarz OVP',
    titleEn: 'Sony WH-1000XM5 Wireless Noise Cancelling Headphones',
    categoryId: '112529',
    price: 199,
    startPrice: null,
    listingFormat: 'FixedPrice',
    quantity: 1,
    condition: 'USED_EXCELLENT',
    conditionDescription: 'Wie neu, kaum genutzt, inklusive Case und OVP.',
    brand: 'Sony',
    model: 'WH-1000XM5',
    aspects: { Marke: ['Sony'], Farbe: ['Schwarz'] },
    description:
      '<p><strong>Sony WH-1000XM5</strong> mit aktivem Noise Cancelling in Originalverpackung.</p><ul><li>Inkl. Hartschalen-Case</li><li>USB-C Ladekabel</li></ul>',
    images: [],
    imageUrls: [
      makeSvgPreview('Sony WH-1000XM5', 'Bluetooth ANC Over-Ear · Foto 1/2', '#312e81', '#6d28d9', 'DEMO · AUDIO'),
      makeSvgPreview('Originalverpackung', 'Inkl. Case & Kabel · Foto 2/2', '#1e1b4b', '#4338ca', 'FOTO 2'),
    ],
    shippingService: 'DE_DHLPaeckchen',
    shippingCost: 4.19,
    listingStatus: 'pending',
    ebayItemId: '',
    ebayOfferId: '',
    statusMessage: '',
  },
  {
    sku: 'DEMO-BIKE-PICKUP',
    title: 'Enduro Fully Mountainbike 27,5 Zoll Shimano 12-fach Rahmen M',
    titleEn: 'Enduro Full-Suspension MTB 27.5" Size M',
    categoryId: '177831',
    price: 1350,
    startPrice: 890,
    listingFormat: 'Auction',
    quantity: 1,
    condition: 'USED_GOOD',
    conditionDescription: 'Gepflegter Zustand, frisch gewartet, nur Abholung.',
    brand: 'Custom',
    model: 'Enduro 27.5',
    aspects: { Laufradgröße: ['27,5 Zoll'], Rahmengröße: ['M'] },
    description:
      '<p>Robustes <strong>27,5&quot; Enduro Mountainbike</strong> mit Shimano 12-fach Schaltung.</p><p>Besichtigung und Probefahrt nach Absprache möglich.</p>',
    images: [],
    imageUrls: [
      makeSvgPreview('Enduro MTB 27,5"', 'Shimano 12-fach · Rahmen M · Foto 1/2', '#7c2d12', '#c2410c', 'DEMO · ABHOLUNG'),
      makeSvgPreview('Cockpit & Antrieb', 'Scheibenbremsen hydraulisch · Foto 2/2', '#451a03', '#b45309', 'FOTO 2'),
    ],
    shippingService: 'DE_Pickup',
    shippingCost: 0,
    listingStatus: 'pending',
    ebayItemId: '',
    ebayOfferId: '',
    statusMessage: '',
  },
];

export function toUpsertPayload(item: EbayItem): UpsertEbayItemPayload {
  return {
    sku: item.sku,
    title: item.title,
    titleEn: item.titleEn,
    categoryId: item.categoryId,
    price: item.price,
    startPrice: item.startPrice ?? null,
    listingFormat: item.listingFormat,
    quantity: item.quantity,
    condition: item.condition,
    conditionDescription: item.conditionDescription,
    brand: item.brand,
    model: item.model,
    aspects: item.aspects,
    description: item.description,
    images: item.images,
    imageUrls: item.imageUrls,
    shippingService: item.shippingService ?? null,
    shippingCost: item.shippingCost ?? null,
    verified: item.verified ?? false,
  };
}
