import { describe, it, expect, vi, beforeEach } from 'vitest';
import { sanitizeListingHtml } from '@/lib/sanitizeHtml';
import * as ebayApi from '@/lib/api/ebay';

describe('sanitizeListingHtml', () => {
  it('keeps safe formatting tags and strips attributes', () => {
    const html = '<p class="x" onclick="alert(1)">Hello <strong>World</strong><br><ul><li>One</li></ul></p>';
    const clean = sanitizeListingHtml(html);
    expect(clean).toBe('<p>Hello <strong>World</strong><br /><ul><li>One</li></ul></p>');
  });

  it('removes dangerous tags with content and comments', () => {
    const html = '<!-- secret --><script>alert(1)</script><style>body{}</style><iframe src="x">bad</iframe><img src="x" onerror="alert(2)">ok';
    const clean = sanitizeListingHtml(html);
    expect(clean).toBe('ok');
    expect(clean).not.toContain('script');
    expect(clean).not.toContain('alert');
    expect(clean).not.toContain('iframe');
  });

  it('escapes raw text and handles empty/non-string input', () => {
    expect(sanitizeListingHtml('')).toBe('');
    expect(sanitizeListingHtml(null as unknown as string)).toBe('');
    expect(sanitizeListingHtml('a < b & c > d "q" \'s\'')).toBe(
      'a &lt; b &amp; c &gt; d &quot;q&quot; &#39;s&#39;'
    );
    expect(sanitizeListingHtml('<p>Hope &amp; Pedale &amp; Co & Bikes</p>')).toBe(
      '<p>Hope &amp; Pedale &amp; Co &amp; Bikes</p>'
    );
  });
});

describe('ebay API client', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
  });

  const jsonResp = (data: unknown, status = 200) => ({
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => data,
    text: async () => JSON.stringify(data),
  });

  it('calls catalog, validation, import/export, and publish endpoints', async () => {
    fetchMock.mockResolvedValueOnce(jsonResp({ items: [], issues: [], rules: {} }));
    await expect(ebayApi.listEbayItems()).resolves.toEqual({ items: [], issues: [], rules: {} });

    fetchMock.mockResolvedValueOnce(jsonResp({ item: { sku: 'S1' } }, 201));
    await ebayApi.createEbayItem({
      sku: 'S1',
      title: 'T',
      categoryId: '1',
      price: 10,
      listingFormat: 'Auction',
      quantity: 1,
      condition: 'NEW',
      aspects: {},
      description: '<p>D</p>',
      images: [],
      imageUrls: ['https://example.com/1.jpg'],
    });

    fetchMock.mockResolvedValueOnce(jsonResp({ item: { sku: 'S1' } }));
    await ebayApi.updateEbayItem('S1', {
      sku: 'S1',
      title: 'T2',
      categoryId: '1',
      price: 12,
      listingFormat: 'FixedPrice',
      quantity: 1,
      condition: 'NEW',
      aspects: {},
      description: '<p>D</p>',
      images: [],
      imageUrls: ['https://example.com/1.jpg'],
    });

    fetchMock.mockResolvedValueOnce(jsonResp({ deleted: true }));
    await expect(ebayApi.deleteEbayItem('S1')).resolves.toEqual({ deleted: true });

    fetchMock.mockResolvedValueOnce(jsonResp({ imported: 2, missingImages: [] }));
    await ebayApi.importEbayJsonCatalog('[]', '{}');

    fetchMock.mockResolvedValueOnce(jsonResp({ issues: [], errorCount: 0, warningCount: 0, valid: true }));
    await ebayApi.validateEbayItems(['S1'], true);

    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: { get: () => 'text/csv; charset=utf-8' },
      text: async () => 'Action,CustomLabel\nAdd,S1',
    });
    const csv = await ebayApi.exportEbayCsv({ action: 'Add' });
    expect(csv).toContain('Add,S1');

    fetchMock.mockResolvedValueOnce(jsonResp({ parsed: 1, updated: 1 }));
    await ebayApi.importEbayResults('Status,CustomLabel\nSuccess,S1');

    fetchMock.mockResolvedValueOnce(jsonResp({ outcomes: [] }));
    await ebayApi.publishEbayItems(['S1'], false);
  });

  it('calls research, images, vision, settings, oauth, and tokens endpoints', async () => {
    fetchMock.mockResolvedValueOnce(jsonResp({ suggestions: [] }));
    await ebayApi.searchEbayCategories('ram');

    fetchMock.mockResolvedValueOnce(jsonResp({ rules: {}, cached: true }));
    await ebayApi.getEbayCategoryRules('170083', false);

    fetchMock.mockResolvedValueOnce(jsonResp({ query: 'ram', total: 0, sampleSize: 0, currency: 'EUR', lowest: null, median: null, highest: null, suggestedAuctionStart: null, offers: [] }));
    await ebayApi.priceCheckEbay({ query: 'ram' });

    fetchMock.mockResolvedValueOnce(jsonResp({ images: [] }));
    await ebayApi.listTempEbayImages();

    fetchMock.mockResolvedValueOnce(jsonResp({ id: '1', publicUrl: 'https://x/1' }, 201));
    await ebayApi.uploadTempEbayImage(new File(['img'], 'a.jpg', { type: 'image/jpeg' }), 24);

    fetchMock.mockResolvedValueOnce(jsonResp({ id: '2', publicUrl: 'https://x/2' }, 201));
    await ebayApi.cropTempEbayImage('1', { left: 0, top: 0, right: 0.5, bottom: 1 });

    fetchMock.mockResolvedValueOnce(jsonResp({ id: '3', publicUrl: 'https://x/3' }, 201));
    await ebayApi.rotateTempEbayImage('1', 90, 24);

    fetchMock.mockResolvedValueOnce(jsonResp({ images: [] }, 201));
    await ebayApi.splitTempEbayImage('1', 2, 1);

    fetchMock.mockResolvedValueOnce(jsonResp({ deleted: true }));
    await ebayApi.deleteTempEbayImage('1');

    fetchMock.mockResolvedValueOnce(jsonResp({ results: [] }));
    await ebayApi.checkEbayImageUrls(['https://example.com/1.jpg']);

    fetchMock.mockResolvedValueOnce(jsonResp({ articles: [] }));
    await ebayApi.analyzeEbayPhotos({ tempImageIds: ['1'], hint: 'ram', language: 'de' });

    fetchMock.mockResolvedValueOnce(jsonResp({ environment: 'PRODUCTION' }));
    await ebayApi.getEbaySettings();

    fetchMock.mockResolvedValueOnce(jsonResp({ environment: 'SANDBOX' }));
    await ebayApi.updateEbaySettings({ environment: 'SANDBOX' });

    fetchMock.mockResolvedValueOnce(jsonResp({ url: 'https://auth.ebay.com/...' }));
    await ebayApi.getEbayAuthUrl();

    fetchMock.mockResolvedValueOnce(jsonResp({ connected: true }));
    await ebayApi.exchangeEbayAuthCode('code123');

    fetchMock.mockResolvedValueOnce(jsonResp({ fulfillmentPolicyId: 'F1', paymentPolicyId: 'P1', returnPolicyId: 'R1', merchantLocationKey: 'L1' }));
    await ebayApi.discoverEbayPolicies();

    fetchMock.mockResolvedValueOnce(jsonResp({ tokens: [] }));
    await ebayApi.listEbayAgentTokens();

    fetchMock.mockResolvedValueOnce(jsonResp({ id: 't1', name: 'Agent', token: 'tools_pat_x', tokenPrefix: 'tools_pat_' }, 201));
    await ebayApi.createEbayAgentToken('Agent', 30);

    fetchMock.mockResolvedValueOnce(jsonResp({ deleted: true }));
    await ebayApi.deleteEbayAgentToken('t1');

    fetchMock.mockResolvedValueOnce(jsonResp({ name: 'Guide', version: '1.0', auth: {}, workflow: [], endpoints: {} }));
    await ebayApi.getEbayAgentGuide();

    fetchMock.mockResolvedValueOnce(jsonResp({ marketplaceId: 'EBAY_DE', shippingPresets: [] }));
    await ebayApi.getEbayOptions('EBAY_DE');
  });

  it('throws descriptive error and dispatches session-expired on 401', async () => {
    const dispatchSpy = vi.spyOn(window, 'dispatchEvent');
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 401,
      text: async () => JSON.stringify({ error: 'Unauthorized' }),
    });
    await expect(ebayApi.listEbayItems()).rejects.toThrow('Failed to load eBay items (401): Unauthorized');
    expect(dispatchSpy).toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 500,
      text: async () => 'plain error',
    });
    await expect(ebayApi.deleteEbayItem('S1')).rejects.toThrow('Failed to delete item (500): plain error');

    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: async () => {
        throw new Error('unreadable');
      },
    });
    await expect(ebayApi.getEbaySettings()).rejects.toThrow('Failed to load eBay settings (400)');
  });
});
