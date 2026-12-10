/* global HTMLAnchorElement */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { TestWrapper } from '@/lib/test-utils';
import { DEFAULT_EBAY_OPTIONS } from '@/lib/ebayOptions';
import EbaySellerPage from '@/app/tools/ebay-seller/page';
import EbaySellerTool from '@/components/tools/ebay/EbaySellerTool';
import * as apiClient from '@/lib/api/client';
import type { EbayItem, EbaySellerSettings, TempImage } from '@/lib/types/ebay';

let mockAuthenticated = true;

vi.mock('@/components/auth/AuthContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/auth/AuthContext')>();
  return {
    ...actual,
    useAuth: () => ({
      user: mockAuthenticated ? { id: 'u1', email: 'seller@example.com' } : null,
      isAuthenticated: mockAuthenticated,
      isLoading: false,
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
      updateProfile: vi.fn(),
      refreshUser: vi.fn(),
    }),
  };
});

vi.mock('@/lib/api/client', () => ({
  listEbayItems: vi.fn(),
  createEbayItem: vi.fn(),
  updateEbayItem: vi.fn(),
  deleteEbayItem: vi.fn(),
  importEbayJsonCatalog: vi.fn(),
  validateEbayItems: vi.fn(),
  exportEbayCsv: vi.fn(),
  importEbayResults: vi.fn(),
  publishEbayItems: vi.fn(),
  searchEbayCategories: vi.fn(),
  getEbayCategoryRules: vi.fn(),
  priceCheckEbay: vi.fn(),
  listTempEbayImages: vi.fn(),
  uploadTempEbayImage: vi.fn(),
  cropTempEbayImage: vi.fn(),
  rotateTempEbayImage: vi.fn(),
  splitTempEbayImage: vi.fn(),
  deleteTempEbayImage: vi.fn(),
  checkEbayImageUrls: vi.fn(),
  analyzeEbayPhotos: vi.fn(),
  getEbaySettings: vi.fn(),
  updateEbaySettings: vi.fn(),
  getEbayAuthUrl: vi.fn(),
  exchangeEbayAuthCode: vi.fn(),
  discoverEbayPolicies: vi.fn(),
  listEbayAgentTokens: vi.fn(),
  createEbayAgentToken: vi.fn(),
  deleteEbayAgentToken: vi.fn(),
  getEbayAgentGuide: vi.fn(),
  getEbayOptions: vi.fn(),
}));

const sampleItem: EbayItem = {
  sku: 'DELL-WD19-130W',
  title: 'Dell Docking Station WD19 USB-C 130W',
  titleEn: 'Dell Dock WD19',
  categoryId: '175690',
  price: 49.99,
  startPrice: 24.99,
  listingFormat: 'Auction',
  quantity: 1,
  condition: 'USED_EXCELLENT',
  conditionDescription: 'Minimal scratches',
  brand: 'Dell',
  model: 'WD19',
  aspects: { Marke: ['Dell'], Anschluss: ['USB-C', 'HDMI'] },
  description: '<p>Tested and working.<script>alert(1)</script></p>',
  images: ['dock.jpg'],
  imageUrls: ['https://example.com/1.jpg', 'https://example.com/2.jpg'],
  listingStatus: 'pending',
  ebayItemId: '',
  ebayOfferId: '',
  statusMessage: '',
};

const sampleSettings: EbaySellerSettings = {
  environment: 'PRODUCTION',
  marketplaceId: 'EBAY_DE',
  itemLocation: 'Deutschland',
  postalCode: '10115',
  dispatchDays: 3,
  shippingService: 'DE_DHLPaket',
  shippingCost: 5.49,
  returnsOption: 'ReturnsNotAccepted',
  auctionDays: 7,
  merchantLocationKey: 'default_warehouse',
  fulfillmentPolicyId: 'FP1',
  paymentPolicyId: 'PP1',
  returnPolicyId: 'RP1',
  ebayRedirectUri: 'RuName',
  llmBaseUrl: 'https://api.openai.com/v1',
  llmModel: 'gpt-4o-mini',
  driveFolderHint: '',
  hasEbayCredentials: true,
  hasUserEbayCredentials: true,
  hasEbayRefreshToken: true,
  hasLlmApiKey: true,
  canPublish: true,
};

const sampleTempImg: TempImage = {
  id: 'img-1',
  token: 'tok-1',
  filename: 'ram.jpg',
  width: 800,
  height: 600,
  bytes: 42000,
  publicUrl: 'https://example.com/temp/tok-1',
  expiresAt: '2026-12-20T00:00:00Z',
};

describe('EbaySellerTool', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthenticated = true;
    vi.mocked(apiClient.listEbayItems).mockResolvedValue({
      items: [sampleItem],
      issues: [{ level: 'WARNING', sku: 'DELL-WD19-130W', message: 'Free-text aspect' }],
      rules: {
        '175690': {
          categoryId: '175690',
          conditionIds: ['3000'],
          conditionRequired: true,
          requiredAspects: ['Marke'],
          singleValueAspects: ['Marke'],
          multiValueAspects: ['Anschluss'],
          selectionOnlyValues: {},
        },
      },
    });
    vi.mocked(apiClient.getEbaySettings).mockResolvedValue(sampleSettings);
    vi.mocked(apiClient.listTempEbayImages).mockResolvedValue({ images: [sampleTempImg] });
    vi.mocked(apiClient.listEbayAgentTokens).mockResolvedValue({
      tokens: [{ id: 'tok1', name: 'CLI Agent', tokenPrefix: 'tools_pat_123', createdAt: '2026-12-09T00:00:00Z' }],
    });
    vi.mocked(apiClient.getEbayAgentGuide).mockResolvedValue({
      name: 'Tools eBay Seller API',
      version: '1.0',
      auth: { type: 'Bearer', header: 'Authorization: Bearer tools_pat_<token>', obtainFrom: 'Settings' },
      workflow: ['1. Upload photos'],
      endpoints: { items: 'GET|POST /api/tools/ebay/items' },
    });
    vi.mocked(apiClient.getEbayOptions).mockResolvedValue(DEFAULT_EBAY_OPTIONS);
  });

  it('renders unauthenticated banner and allows viewing Agent & Guide tab', async () => {
    mockAuthenticated = false;
    render(
      <TestWrapper>
        <EbaySellerPage />
      </TestWrapper>
    );
    expect(screen.getByText(/Sign In Required for Persistent Workspace/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /View AI Agent & Workflow Guide/i }));
    await waitFor(() => {
      expect(screen.getByText(/Human Workflow Guide/i)).toBeInTheDocument();
      expect(screen.getByText(/Connect Any Remote AI Agent/i)).toBeInTheDocument();
    });
  });

  it('renders preview cards by default with carousel, description preview, table toggle, validate, export, and publish', async () => {
    vi.mocked(apiClient.validateEbayItems).mockResolvedValue({
      issues: [],
      errorCount: 0,
      warningCount: 0,
      valid: true,
    });
    vi.mocked(apiClient.exportEbayCsv).mockResolvedValue('\uFEFF*Action,CustomLabel\nAdd,DELL-WD19-130W');
    vi.mocked(apiClient.publishEbayItems).mockResolvedValue({
      outcomes: [{ sku: 'DELL-WD19-130W', offerId: 'OF1', listingId: 'LS1', ok: true, error: '' }],
    });
    vi.mocked(apiClient.updateEbayItem).mockResolvedValue({ item: sampleItem });

    // Stub URL.createObjectURL, revokeObjectURL, and anchor click for CSV download in happy-dom
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:mock'),
      revokeObjectURL: vi.fn(),
    });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(
      <TestWrapper>
        <EbaySellerTool />
      </TestWrapper>
    );

    await waitFor(() => {
      expect(screen.getByTestId('preview-card-DELL-WD19-130W')).toBeInTheDocument();
    });

    // Image carousel next/prev
    expect(screen.getByText('1/2')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/Next image for DELL-WD19-130W/i));
    expect(screen.getByText('2/2')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/Previous image for DELL-WD19-130W/i));
    expect(screen.getByText('1/2')).toBeInTheDocument();

    // Description preview sanitizes script
    fireEvent.click(screen.getByRole('button', { name: /Preview description/i }));
    expect(screen.getByText('Tested and working.')).toBeInTheDocument();

    // Validate, Export CSV, Publish
    fireEvent.click(screen.getByRole('button', { name: /^Validate$/i }));
    await waitFor(() => expect(screen.getByText(/All listings valid/i)).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Export CSV/i }));
    await waitFor(() => expect(apiClient.exportEbayCsv).toHaveBeenCalled());
    clickSpy.mockRestore();

    fireEvent.click(screen.getByRole('button', { name: /Publish via eBay API/i }));
    await waitFor(() => expect(apiClient.publishEbayItems).toHaveBeenCalled());

    // Switch to Compact Grid view and change shipping option via clickable preset
    fireEvent.click(screen.getByRole('button', { name: /Compact Grid/i }));
    expect(screen.getByTestId('grid-card-DELL-WD19-130W')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Shipping option for DELL-WD19-130W'));
    fireEvent.click(screen.getByRole('menuitem', { name: /Abholung/i }));
    await waitFor(() => expect(apiClient.updateEbayItem).toHaveBeenCalled());

    // Switch to Table View and edit inline
    fireEvent.click(screen.getByRole('button', { name: /^Table$/i }));
    const titleInput = screen.getByLabelText('Title for DELL-WD19-130W');
    fireEvent.change(titleInput, { target: { value: 'Dell Dock WD19 Updated' } });
    fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    await waitFor(() => expect(apiClient.updateEbayItem).toHaveBeenCalled());
  });

  it('opens listing editor modal, searches category, checks price, and creates new item', async () => {
    vi.mocked(apiClient.searchEbayCategories).mockResolvedValue({
      suggestions: [{ categoryId: '170083', categoryName: 'RAM', path: 'Computer > RAM' }],
    });
    vi.mocked(apiClient.getEbayCategoryRules).mockResolvedValue({
      rules: {
        categoryId: '170083',
        conditionIds: ['3000'],
        conditionRequired: true,
        requiredAspects: ['Marke'],
        singleValueAspects: ['Marke'],
        multiValueAspects: [],
        selectionOnlyValues: {},
      },
      cached: false,
    });
    vi.mocked(apiClient.priceCheckEbay).mockResolvedValue({
      query: 'RAM 8GB',
      total: 10,
      sampleSize: 10,
      currency: 'EUR',
      lowest: 10,
      median: 16,
      highest: 24,
      suggestedAuctionStart: 8,
      offers: [],
    });
    vi.mocked(apiClient.createEbayItem).mockResolvedValue({ item: sampleItem });

    render(
      <TestWrapper>
        <EbaySellerTool />
      </TestWrapper>
    );
    await waitFor(() => expect(screen.getByTestId('preview-card-DELL-WD19-130W')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /\+ New Listing/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('SKU'), { target: { value: 'RAM-8GB' } });
    fireEvent.change(screen.getByLabelText(/Title \(/i), { target: { value: '8GB DDR4 RAM' } });
    fireEvent.change(screen.getByLabelText('Find eBay Category'), { target: { value: 'RAM' } });
    fireEvent.click(screen.getByRole('button', { name: /^Search$/i }));
    await waitFor(() => expect(screen.getByText(/#170083 Computer > RAM/)).toBeInTheDocument());
    fireEvent.click(screen.getByText(/#170083 Computer > RAM/));

    fireEvent.change(screen.getByLabelText('Price check query'), { target: { value: 'RAM 8GB' } });
    fireEvent.click(screen.getByRole('button', { name: /eBay Price Check/i }));
    await waitFor(() => expect(screen.getByText(/Apply Median & 50% Start/i)).toBeInTheDocument());
    fireEvent.click(screen.getByText(/Apply Median & 50% Start/i));

    fireEvent.change(screen.getByLabelText(/Picture Gallery/i), {
      target: { value: 'https://example.com/ram.jpg' },
    });
    fireEvent.change(screen.getByLabelText(/Description \(HTML\)/i), {
      target: { value: '<p>Good RAM</p>' },
    });

    fireEvent.submit(screen.getByRole('form', { name: /Listing editor form/i }));
    await waitFor(() => expect(apiClient.createEbayItem).toHaveBeenCalled());
  });

  it('handles AI Photo Intake detection, splitting, and saving draft into catalog', async () => {
    vi.mocked(apiClient.splitTempEbayImage).mockResolvedValue({
      images: [{ ...sampleTempImg, id: 'img-2', filename: 'part1_ram.jpg' }],
    });
    vi.mocked(apiClient.analyzeEbayPhotos).mockResolvedValue({
      articles: [
        {
          sku: 'RAM-SK-8GB',
          title: 'SK Hynix 8GB DDR4 Laptop RAM',
          titleEn: 'SK Hynix 8GB DDR4',
          brand: 'SK hynix',
          model: 'HMA81',
          condition: 'USED_EXCELLENT',
          conditionDescription: 'Clean',
          description: '<p>Tested RAM</p>',
          categoryQuery: 'Laptop RAM',
          priceQuery: '8GB DDR4 SODIMM',
          estimatedPrice: 18,
          suggestedStartPrice: 9,
          aspects: { Marke: ['SK hynix'] },
          sourceImageIndex: 0,
          cropBox: [0, 0, 0.5, 1],
        },
      ],
    });
    vi.mocked(apiClient.cropTempEbayImage).mockResolvedValue({
      ...sampleTempImg,
      id: 'img-crop',
      publicUrl: 'https://example.com/temp/crop',
    });
    vi.mocked(apiClient.searchEbayCategories).mockResolvedValue({
      suggestions: [{ categoryId: '170083', categoryName: 'RAM', path: 'RAM' }],
    });
    vi.mocked(apiClient.priceCheckEbay).mockResolvedValue({
      query: '8GB DDR4 SODIMM',
      total: 5,
      sampleSize: 5,
      currency: 'EUR',
      lowest: 12,
      median: 16,
      highest: 22,
      suggestedAuctionStart: 8,
      offers: [],
    });
    vi.mocked(apiClient.createEbayItem).mockResolvedValue({ item: sampleItem });

    render(
      <TestWrapper>
        <EbaySellerTool />
      </TestWrapper>
    );
    await waitFor(() => expect(screen.getByTestId('preview-card-DELL-WD19-130W')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('tab', { name: /AI Photo Intake/i }));
    await waitFor(() => expect(screen.getByText('ram.jpg')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Split 2×1/i }));
    await waitFor(() => expect(apiClient.splitTempEbayImage).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText(/Optional External HTTPS/i), {
      target: { value: 'https://lh3.googleusercontent.com/d/FILE1' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Detect Articles & Draft Listings/i }));
    await waitFor(() => expect(screen.getByTestId('ai-draft-0')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Save Article to Catalog/i }));
    await waitFor(() => expect(screen.getByText(/Saved to Catalog ✓/i)).toBeInTheDocument());

    // Verify Select All / Clear buttons exist and work
    fireEvent.click(screen.getByRole('button', { name: /^Clear$/i }));
    expect(screen.getByText(/0 of/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Select All$/i }));
  });

  it('handles Settings & Keys saving, OAuth discovery, and PAT creation/revocation', async () => {
    vi.mocked(apiClient.updateEbaySettings).mockResolvedValue(sampleSettings);
    vi.mocked(apiClient.getEbayAuthUrl).mockResolvedValue({ url: 'https://auth.ebay.com/consent' });
    vi.mocked(apiClient.discoverEbayPolicies).mockResolvedValue({
      fulfillmentPolicyId: 'FP2',
      paymentPolicyId: 'PP2',
      returnPolicyId: 'RP2',
      merchantLocationKey: 'WH2',
    });
    vi.mocked(apiClient.createEbayAgentToken).mockResolvedValue({
      id: 'tok-new',
      name: 'Remote AI Agent',
      token: 'tools_pat_secret_12345',
      tokenPrefix: 'tools_pat_secret',
    });
    vi.mocked(apiClient.deleteEbayAgentToken).mockResolvedValue({ deleted: true });

    render(
      <TestWrapper>
        <EbaySellerTool />
      </TestWrapper>
    );
    await waitFor(() => expect(screen.getByTestId('preview-card-DELL-WD19-130W')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('tab', { name: /Settings & Keys/i }));
    await waitFor(() => expect(screen.getByText(/Google Gemini/i)).toBeInTheDocument());

    fireEvent.click(screen.getByText(/Google Gemini/i));
    fireEvent.submit(screen.getByRole('form', { name: /Settings form/i }));
    await waitFor(() => expect(apiClient.updateEbaySettings).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText(/Settings encrypted and saved/i)).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /1\. Generate eBay Consent URL/i }));
    await waitFor(() => expect(screen.getByText(/Open eBay Consent Page/i)).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /2\. Discover Business Policies/i }));
    await waitFor(() => expect(screen.getByText(/Business policies discovered/i)).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Generate Agent Token/i }));
    await waitFor(() => expect(screen.getByText('tools_pat_secret_12345')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /^Revoke$/i }));
    await waitFor(() => expect(apiClient.deleteEbayAgentToken).toHaveBeenCalled());
  });
});
