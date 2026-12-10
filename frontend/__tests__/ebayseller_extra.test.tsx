/* global navigator */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { TestWrapper } from '@/lib/test-utils';
import EbaySellerTool from '@/components/tools/ebay/EbaySellerTool';
import ListingPreviewCard from '@/components/tools/ebay/ListingPreviewCard';
import ListingGridView from '@/components/tools/ebay/ListingGridView';
import ListingTableView from '@/components/tools/ebay/ListingTableView';
import ShippingPicker from '@/components/tools/ebay/ShippingPicker';
import { DEFAULT_EBAY_OPTIONS } from '@/lib/ebayOptions';
import ListingEditorModal from '@/components/tools/ebay/ListingEditorModal';
import AiPhotoIntake from '@/components/tools/ebay/AiPhotoIntake';
import EbaySettingsPanel from '@/components/tools/ebay/EbaySettingsPanel';
import EbayAgentGuide from '@/components/tools/ebay/EbayAgentGuide';
import * as apiClient from '@/lib/api/client';
import type { EbayItem, EbaySellerSettings, TempImage } from '@/lib/types/ebay';

let mockIsAuthenticated = true;

vi.mock('@/components/auth/AuthContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/auth/AuthContext')>();
  return {
    ...actual,
    useAuth: () => ({
      user: mockIsAuthenticated ? { id: 'u1', email: 'seller@example.com' } : null,
      isAuthenticated: mockIsAuthenticated,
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

const baseItem: EbayItem = {
  sku: 'ITEM-1',
  title: 'Test Item One',
  titleEn: '',
  categoryId: '170083',
  price: 29.99,
  startPrice: 14.99,
  listingFormat: 'Auction',
  quantity: 1,
  condition: 'USED_EXCELLENT',
  conditionDescription: '',
  brand: 'Dell',
  model: 'M1',
  aspects: { Marke: ['Dell'] },
  description: '<p>Good item</p>',
  images: [],
  imageUrls: ['https://example.com/1.jpg'],
  listingStatus: 'pending',
  ebayItemId: '',
  ebayOfferId: '',
  statusMessage: '',
};

const baseSettings: EbaySellerSettings = {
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

const tempImg: TempImage = {
  id: 'img-1',
  token: 'tok-1',
  filename: 'photo.jpg',
  width: 800,
  height: 600,
  bytes: 12000,
  publicUrl: 'https://example.com/temp/tok-1',
  expiresAt: '2026-12-20T00:00:00Z',
};

describe('eBay Seller comprehensive component & branch coverage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsAuthenticated = true;
    vi.mocked(apiClient.listEbayItems).mockResolvedValue({
      items: [baseItem],
      issues: [],
      rules: {},
    });
    vi.mocked(apiClient.getEbaySettings).mockResolvedValue(baseSettings);
    vi.mocked(apiClient.listTempEbayImages).mockResolvedValue({ images: [tempImg] });
    vi.mocked(apiClient.listEbayAgentTokens).mockResolvedValue({ tokens: [] });
    vi.mocked(apiClient.getEbayAgentGuide).mockRejectedValue(new Error('offline'));
  });

  it('covers ListingPreviewCard listed, failed, empty-image, error issues, and publish/delete callbacks', () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    const onPublishOne = vi.fn();

    const listedItem: EbayItem = {
      ...baseItem,
      sku: 'LISTED-1',
      listingStatus: 'listed',
      ebayItemId: '998877',
      listingFormat: 'FixedPrice',
      imageUrls: [],
    };
    const failedItem: EbayItem = {
      ...baseItem,
      sku: 'FAILED-1',
      listingStatus: 'failed',
      imageUrls: [],
    };

    const { rerender } = render(
      <ListingPreviewCard
        item={listedItem}
        issues={[]}
        settings={{ ...baseSettings, marketplaceId: 'EBAY_US' }}
        onEdit={onEdit}
        onDelete={onDelete}
        onPublishOne={onPublishOne}
      />
    );
    expect(screen.getByText('Listed #998877')).toBeInTheDocument();
    expect(screen.getByText('Valid')).toBeInTheDocument();
    expect(screen.getByText('No image URL')).toBeInTheDocument();
    expect(screen.getByText(/Buy It Now \(GTC\)/)).toBeInTheDocument();

    rerender(
      <ListingPreviewCard
        item={failedItem}
        issues={[{ level: 'ERROR', sku: 'FAILED-1', message: 'Missing image' }]}
        settings={baseSettings}
        onEdit={onEdit}
        onDelete={onDelete}
        onPublishOne={onPublishOne}
      />
    );
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(screen.getByText('1 error')).toBeInTheDocument();
    expect(screen.getByText(/\[ERROR\] Missing image/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Edit & Preview/i }));
    expect(onEdit).toHaveBeenCalledWith(failedItem);
    fireEvent.click(screen.getByRole('button', { name: /Delete FAILED-1/i }));
    expect(onDelete).toHaveBeenCalledWith('FAILED-1');

    // Valid pending card triggers Publish
    rerender(
      <ListingPreviewCard
        item={baseItem}
        issues={[]}
        settings={baseSettings}
        onEdit={onEdit}
        onDelete={onDelete}
        onPublishOne={onPublishOne}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /^Publish$/i }));
    expect(onPublishOne).toHaveBeenCalledWith('ITEM-1');
  });

  it('covers ListingTableView edits, empty image, error count, Edit and Remove actions', async () => {
    const onQuickSave = vi.fn().mockResolvedValue(undefined);
    const onEdit = vi.fn();
    const onDelete = vi.fn();

    render(
      <ListingTableView
        items={[{ ...baseItem, imageUrls: [] }]}
        issuesBySku={{ 'ITEM-1': [{ level: 'ERROR', sku: 'ITEM-1', message: 'Bad' }] }}
        onQuickSave={onQuickSave}
        onEdit={onEdit}
        onDelete={onDelete}
      />
    );

    expect(screen.getByText('1 error(s)')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Category for ITEM-1'), { target: { value: '999' } });
    fireEvent.click(screen.getByRole('button', { name: /^Fixed$/i }));
    fireEvent.change(screen.getByLabelText('Price for ITEM-1'), { target: { value: '35.5' } });
    fireEvent.change(screen.getByLabelText('Start price for ITEM-1'), { target: { value: '' } });

    fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    await waitFor(() => expect(onQuickSave).toHaveBeenCalled());

    // Also test inline ShippingPicker inside Table view
    fireEvent.click(screen.getByLabelText('Shipping option for ITEM-1'));
    fireEvent.click(screen.getByRole('menuitem', { name: /Hermes S/i }));
    expect(onQuickSave).toHaveBeenCalledWith(
      expect.objectContaining({ shippingService: 'DE_HermesPaket', shippingCost: 4.89 })
    );

    fireEvent.click(screen.getByRole('button', { name: /^Edit$/i }));
    expect(onEdit).toHaveBeenCalled();

    fireEvent.click(screen.getByLabelText('Remove ITEM-1'));
    expect(onDelete).toHaveBeenCalledWith('ITEM-1');
  });

  it('covers ListingEditorModal editing existing item, aspects, photo upload, preview tab, and errors', async () => {
    vi.mocked(apiClient.getEbayCategoryRules).mockRejectedValueOnce(new Error('No rules'));
    vi.mocked(apiClient.uploadTempEbayImage).mockResolvedValueOnce({
      ...tempImg,
      publicUrl: 'https://example.com/temp/uploaded',
    });
    const onSave = vi.fn().mockRejectedValueOnce(new Error('Save rejected')).mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <ListingEditorModal
        initialItem={baseItem}
        rulesByCat={{
          '170083': {
            categoryId: '170083',
            conditionIds: ['3000'],
            conditionRequired: true,
            requiredAspects: ['Marke'],
            singleValueAspects: ['Marke'],
            multiValueAspects: [],
            selectionOnlyValues: {},
          },
        }}
        onSave={onSave}
        onClose={onClose}
      />
    );

    // Rules error path
    fireEvent.click(screen.getByRole('button', { name: /^Rules$/i }));
    await waitFor(() => expect(screen.getByText(/No rules/i)).toBeInTheDocument());

    // Edit brand, model, condition notes, format, quantity, condition, shipping
    fireEvent.change(screen.getByLabelText('Brand'), { target: { value: 'Lenovo' } });
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'T14' } });
    fireEvent.change(screen.getByLabelText('Condition Notes'), { target: { value: 'Light wear' } });
    fireEvent.click(screen.getByRole('button', { name: /^Fixed Price$/i }));
    fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: /Used · Good/i }));
    fireEvent.click(screen.getByRole('button', { name: /DHL Paket 2 kg/i }));

    // Add, edit, and remove specific
    fireEvent.click(screen.getByRole('button', { name: /\+ Add Specific/i }));
    const aspectKeys = screen.getAllByPlaceholderText('Aspect (e.g. Marke)');
    const aspectVals = screen.getAllByPlaceholderText('Value(s) separated by |');
    fireEvent.change(aspectKeys[1], { target: { value: 'Farbe' } });
    fireEvent.change(aspectVals[1], { target: { value: 'Schwarz | Grau' } });
    const removeBtns = screen.getAllByLabelText('Remove specific');
    fireEvent.click(removeBtns[0]);

    // Upload temp photo inside modal, make #2 primary, and remove extra
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['abc'], 'new.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [file] } });
    await waitFor(() => expect(apiClient.uploadTempEbayImage).toHaveBeenCalled());
    const makePrimaryBtns = screen.getAllByRole('button', { name: /Make #1/i });
    fireEvent.click(makePrimaryBtns[0]);
    fireEvent.click(screen.getByLabelText('Remove photo 2'));

    // Description Preview tab
    fireEvent.click(screen.getByRole('button', { name: /^Preview$/i }));
    expect(screen.getByText('Good item')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^HTML$/i }));

    // Save error then save success
    fireEvent.submit(screen.getByRole('form', { name: /Listing editor form/i }));
    await waitFor(() => expect(screen.getByText(/Save rejected/i)).toBeInTheDocument());

    fireEvent.submit(screen.getByRole('form', { name: /Listing editor form/i }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());

    fireEvent.click(screen.getByLabelText('Close editor'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('covers EbaySellerTool filters, JSON import, CSV report import, delete, and error handling', async () => {
    vi.mocked(apiClient.importEbayJsonCatalog).mockResolvedValue({ imported: 2, missingImages: ['S1: a.jpg'] });
    vi.mocked(apiClient.importEbayResults).mockResolvedValue({ parsed: 1, updated: 1 });
    vi.mocked(apiClient.deleteEbayItem).mockRejectedValueOnce(new Error('Cannot delete')).mockResolvedValue({ deleted: true });
    vi.mocked(apiClient.validateEbayItems).mockRejectedValueOnce(new Error('Validate boom'));

    render(
      <TestWrapper>
        <EbaySellerTool />
      </TestWrapper>
    );
    await waitFor(() => expect(screen.getByTestId('preview-card-ITEM-1')).toBeInTheDocument());

    // Filter by search and status (button options)
    fireEvent.change(screen.getByLabelText('Filter listings'), { target: { value: 'nonexistent' } });
    expect(screen.getByText(/No Listings Yet/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter listings'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /^Listed$/i }));
    expect(screen.getByText(/No Listings Yet/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^All$/i }));

    // JSON import flow
    fireEvent.click(screen.getByRole('button', { name: /Import JSON/i }));
    fireEvent.change(screen.getByLabelText('items_catalog.json content'), { target: { value: '[]' } });
    fireEvent.change(screen.getByLabelText('drive_images.json content'), { target: { value: '{}' } });
    fireEvent.click(screen.getByRole('button', { name: /Import into Catalog/i }));
    await waitFor(() => expect(screen.getByText(/Imported 2 item\(s\)/i)).toBeInTheDocument());

    // Import report CSV
    const csvFile = { text: async () => 'Status,CustomLabel\nSuccess,ITEM-1' } as unknown as File;
    const reportInput = document.querySelector('input[accept=".csv"]') as HTMLInputElement;
    fireEvent.change(reportInput, { target: { files: [csvFile] } });
    await waitFor(() => expect(apiClient.importEbayResults).toHaveBeenCalled());

    // Validate error & delete error + success
    fireEvent.click(screen.getByRole('button', { name: /^Validate$/i }));
    await waitFor(() => expect(screen.getByText(/Validate boom/i)).toBeInTheDocument());

    fireEvent.click(screen.getByLabelText('Delete ITEM-1'));
    await waitFor(() => expect(screen.getByText(/Cannot delete/i)).toBeInTheDocument());

    fireEvent.click(screen.getByLabelText('Delete ITEM-1'));
    await waitFor(() => expect(apiClient.deleteEbayItem).toHaveBeenCalledTimes(2));
  });

  it('covers AiPhotoIntake upload, split 2x2, toggle select, delete, full-frame draft, and error alerts', async () => {
    const onChange = vi.fn();
    const onSaved = vi.fn().mockResolvedValue(undefined);

    vi.mocked(apiClient.uploadTempEbayImage).mockResolvedValue(tempImg);
    vi.mocked(apiClient.splitTempEbayImage).mockRejectedValueOnce(new Error('Split error'));
    vi.mocked(apiClient.deleteTempEbayImage).mockResolvedValue({ deleted: true });
    vi.mocked(apiClient.analyzeEbayPhotos)
      .mockRejectedValueOnce(new Error('LLM offline'))
      .mockResolvedValueOnce({
        articles: [
          {
            sku: 'FULL-FRAME',
            title: 'Full Frame Item',
            titleEn: '',
            brand: '',
            model: '',
            condition: 'USED_GOOD',
            conditionDescription: '',
            description: '<p>Item</p>',
            categoryQuery: 'Electronics',
            priceQuery: 'Item',
            estimatedPrice: 20,
            suggestedStartPrice: null,
            aspects: {},
            sourceImageIndex: 0,
            cropBox: [0, 0, 1, 1],
          },
        ],
      });
    vi.mocked(apiClient.searchEbayCategories).mockRejectedValue(new Error('no keys'));
    vi.mocked(apiClient.priceCheckEbay).mockRejectedValue(new Error('no keys'));
    vi.mocked(apiClient.createEbayItem).mockResolvedValue({ item: baseItem });

    render(
      <AiPhotoIntake tempImages={[tempImg]} onTempImagesChange={onChange} onItemSaved={onSaved} />
    );

    // Upload file
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [new File(['img'], 'a.jpg')] } });
    await waitFor(() => expect(apiClient.uploadTempEbayImage).toHaveBeenCalled());

    // Split 2x2 error
    fireEvent.click(screen.getByRole('button', { name: /Split 2×2/i }));
    await waitFor(() => expect(screen.getByText(/Split error/i)).toBeInTheDocument());

    // Toggle checkbox + analyze error + analyze success + save full frame
    fireEvent.change(screen.getByLabelText(/Seller Hint/i), { target: { value: 'ram' } });
    fireEvent.click(screen.getByRole('button', { name: /^English$/i }));
    fireEvent.change(screen.getByLabelText(/Optional External HTTPS/i), {
      target: { value: 'https://lh3.googleusercontent.com/d/X' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Detect Articles & Draft Listings/i }));
    await waitFor(() => expect(screen.getByText(/LLM offline/i)).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Detect Articles & Draft Listings/i }));
    await waitFor(() => expect(screen.getByTestId('ai-draft-0')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Save Article to Catalog/i }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());

    // Delete temp image
    fireEvent.click(screen.getByLabelText('Delete photo.jpg'));
    await waitFor(() => expect(apiClient.deleteTempEbayImage).toHaveBeenCalledWith('img-1'));
  });

  it('covers EbaySettingsPanel all inputs, OAuth code exchange, error paths, and EbayAgentGuide copy', async () => {
    vi.mocked(apiClient.updateEbaySettings).mockRejectedValueOnce(new Error('Save err'));
    vi.mocked(apiClient.getEbayAuthUrl).mockResolvedValue({ url: 'https://auth.ebay.com/c' });
    vi.mocked(apiClient.exchangeEbayAuthCode).mockResolvedValue({ connected: true });
    vi.mocked(apiClient.discoverEbayPolicies).mockRejectedValueOnce(new Error('Discover err'));
    vi.mocked(apiClient.createEbayAgentToken).mockRejectedValueOnce(new Error('Token err'));

    const onUpdated = vi.fn();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });

    render(
      <div>
        <EbaySettingsPanel settings={baseSettings} onSettingsUpdated={onUpdated} />
        <EbayAgentGuide />
      </div>
    );

    // Edit several settings fields using clickable option buttons + text inputs
    fireEvent.click(screen.getByRole('button', { name: /US \(United States\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Sandbox$/i }));
    fireEvent.change(screen.getByLabelText('Item Location'), { target: { value: 'Berlin' } });
    fireEvent.change(screen.getByLabelText('Postal Code'), { target: { value: '10117' } });
    fireEvent.click(screen.getByRole('button', { name: /DHL Paket 5 kg/i }));
    fireEvent.change(screen.getByLabelText('Shipping Service'), { target: { value: 'DE_DHLPaket' } });
    fireEvent.change(screen.getByLabelText('Shipping Cost'), { target: { value: '6.99' } });
    fireEvent.click(within(screen.getByRole('group', { name: 'Dispatch Days' })).getByRole('button', { name: /^2 days$/i }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Auction Duration' })).getByRole('button', { name: /^5 days$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Returns Accepted/i }));
    fireEvent.change(screen.getByLabelText('API Base URL'), { target: { value: 'https://api.openai.com/v1' } });
    fireEvent.change(screen.getByLabelText('Vision Model Name'), { target: { value: 'gpt-4o' } });
    fireEvent.change(screen.getByLabelText(/LLM API Key/i), { target: { value: 'sk-123' } });
    fireEvent.change(screen.getByLabelText(/eBay Client ID/i), { target: { value: 'cid' } });
    fireEvent.change(screen.getByLabelText(/eBay Client Secret/i), { target: { value: 'csec' } });
    fireEvent.change(screen.getByLabelText(/Redirect URI/i), { target: { value: 'RuName2' } });
    fireEvent.change(screen.getByLabelText('Fulfillment Policy ID'), { target: { value: 'F1' } });
    fireEvent.change(screen.getByLabelText('Payment Policy ID'), { target: { value: 'P1' } });
    fireEvent.change(screen.getByLabelText('Return Policy ID'), { target: { value: 'R1' } });

    fireEvent.submit(screen.getByRole('form', { name: /Settings form/i }));
    await waitFor(() => expect(screen.getByText(/Save err/i)).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /1\. Generate eBay Consent URL/i }));
    await waitFor(() => expect(screen.getByPlaceholderText(/Paste \?code= value/i)).toBeInTheDocument());
    fireEvent.change(screen.getByPlaceholderText(/Paste \?code= value/i), { target: { value: 'code-xyz' } });
    fireEvent.click(screen.getByRole('button', { name: /Save User Token/i }));
    await waitFor(() => expect(screen.getByText(/eBay user refresh token saved!/i)).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /2\. Discover Business Policies/i }));
    await waitFor(() => expect(screen.getByText(/Discover err/i)).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Generate Agent Token/i }));
    await waitFor(() => expect(screen.getByText(/Token err/i)).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Copy Prompt/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
  });
});

describe('eBay Seller remaining error & edge branches (>95% coverage)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsAuthenticated = true;
  });

  it('covers EbaySellerTool load/export/import/publish errors', async () => {
    vi.mocked(apiClient.listEbayItems).mockRejectedValueOnce(new Error('Load fail'));
    vi.mocked(apiClient.getEbaySettings).mockResolvedValue(baseSettings);
    vi.mocked(apiClient.listTempEbayImages).mockResolvedValue({ images: [] });
    vi.mocked(apiClient.exportEbayCsv).mockRejectedValueOnce(new Error('CSV err'));
    vi.mocked(apiClient.importEbayJsonCatalog).mockRejectedValueOnce(new Error('JSON err'));
    vi.mocked(apiClient.importEbayResults).mockRejectedValueOnce(new Error('Report err'));
    vi.mocked(apiClient.publishEbayItems).mockRejectedValueOnce(new Error('Pub err'));

    const first = render(
      <TestWrapper>
        <EbaySellerTool />
      </TestWrapper>
    );
    await waitFor(() => expect(screen.getByText(/Load fail/i)).toBeInTheDocument());
    first.unmount();

    // Re-render with loaded item to exercise action errors
    vi.mocked(apiClient.listEbayItems).mockResolvedValue({
      items: [baseItem],
      issues: [],
      rules: {},
    });
    render(
      <TestWrapper>
        <EbaySellerTool />
      </TestWrapper>
    );
    await waitFor(() => expect(screen.getByTestId('preview-card-ITEM-1')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Export CSV/i }));
    await waitFor(() => expect(screen.getByText(/CSV err/i)).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Publish via eBay API/i }));
    await waitFor(() => expect(screen.getByText(/Pub err/i)).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Import JSON/i }));
    fireEvent.change(screen.getByLabelText('items_catalog.json content'), { target: { value: 'bad' } });
    fireEvent.click(screen.getByRole('button', { name: /Import into Catalog/i }));
    await waitFor(() => expect(screen.getByText(/JSON err/i)).toBeInTheDocument());
  });

  it('covers AiPhotoIntake checkbox, TTL, and upload/delete errors', async () => {
    vi.mocked(apiClient.uploadTempEbayImage).mockRejectedValueOnce(new Error('Upload boom'));
    vi.mocked(apiClient.deleteTempEbayImage).mockRejectedValueOnce(new Error('Delete boom'));
    vi.mocked(apiClient.createEbayItem).mockRejectedValueOnce(new Error('Create draft boom'));
    vi.mocked(apiClient.analyzeEbayPhotos).mockResolvedValueOnce({
      articles: [
        {
          sku: 'D1',
          title: 'D1',
          titleEn: '',
          brand: '',
          model: '',
          condition: 'USED_GOOD',
          conditionDescription: '',
          description: '<p>D1</p>',
          categoryQuery: '',
          priceQuery: '',
          estimatedPrice: 10,
          suggestedStartPrice: 5,
          aspects: {},
          sourceImageIndex: 0,
          cropBox: null,
        },
      ],
    });

    render(
      <AiPhotoIntake tempImages={[tempImg]} onTempImagesChange={vi.fn()} onItemSaved={vi.fn()} />
    );

    fireEvent.click(screen.getByRole('button', { name: /^24h$/i }));
    const checkbox = document.querySelector('input[type="checkbox"]') as HTMLInputElement;
    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);
    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(false);

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [new File(['x'], 'x.jpg')] } });
    await waitFor(() => expect(screen.getByText(/Upload boom/i)).toBeInTheDocument());

    fireEvent.click(screen.getByLabelText('Delete photo.jpg'));
    await waitFor(() => expect(screen.getByText(/Delete boom/i)).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText(/Optional External HTTPS/i), {
      target: { value: 'https://example.com/e.jpg' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Detect Articles & Draft Listings/i }));
    await waitFor(() => expect(screen.getByTestId('ai-draft-0')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Save Article to Catalog/i }));
    await waitFor(() => expect(screen.getByText(/Create draft boom/i)).toBeInTheDocument());
  });

  it('covers ListingEditorModal search/price/upload errors and EbaySettingsPanel auth errors', async () => {
    vi.mocked(apiClient.searchEbayCategories).mockRejectedValueOnce(new Error('Cat err'));
    vi.mocked(apiClient.priceCheckEbay).mockRejectedValueOnce(new Error('Price err'));
    vi.mocked(apiClient.uploadTempEbayImage).mockRejectedValueOnce(new Error('Modal upload err'));
    vi.mocked(apiClient.getEbayAuthUrl).mockRejectedValueOnce(new Error('Auth URL err'));
    vi.mocked(apiClient.listEbayAgentTokens).mockResolvedValue({ tokens: [] });

    render(
      <div>
        <ListingEditorModal initialItem={null} rulesByCat={{}} onSave={vi.fn()} onClose={vi.fn()} />
        <EbaySettingsPanel settings={baseSettings} onSettingsUpdated={vi.fn()} />
      </div>
    );

    fireEvent.change(screen.getByLabelText('Find eBay Category'), { target: { value: 'ram' } });
    fireEvent.click(screen.getByRole('button', { name: /^Search$/i }));
    await waitFor(() => expect(screen.getByText(/Cat err/i)).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Price check query'), { target: { value: 'ram' } });
    fireEvent.click(screen.getByRole('button', { name: /eBay Price Check/i }));
    await waitFor(() => expect(screen.getByText(/Price err/i)).toBeInTheDocument());

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [new File(['x'], 'x.jpg')] } });
    await waitFor(() => expect(screen.getByText(/Modal upload err/i)).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /1\. Generate eBay Consent URL/i }));
    await waitFor(() => expect(screen.getByText(/Auth URL err/i)).toBeInTheDocument());

    // Escape closes ListingEditorModal & backdrop click closes it
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(screen.getByRole('dialog'));
  });

  it('covers ListingGridView, ShippingPicker Escape/outside-click/reset, and multi-photo AiPhotoIntake crop', async () => {
    const onSelectShipping = vi.fn();
    const onEditGrid = vi.fn();
    const onDeleteGrid = vi.fn();
    const onUpdateGridShipping = vi.fn().mockResolvedValue(undefined);

    render(
      <div>
        <ShippingPicker
          shippingService="DE_Pickup"
          shippingCost={0}
          defaultService="DE_DHLPaket"
          defaultCost={5.49}
          options={DEFAULT_EBAY_OPTIONS}
          onSelect={onSelectShipping}
          ariaLabel="Standalone shipping picker"
        />
        <ListingGridView
          items={[
            { ...baseItem, imageUrls: [] },
            {
              ...baseItem,
              sku: 'ITEM-2',
              listingStatus: 'listed',
              listingFormat: 'FixedPrice',
            },
          ]}
          issuesBySku={{ 'ITEM-1': [{ level: 'ERROR', sku: 'ITEM-1', message: 'err' }] }}
          settings={baseSettings}
          options={DEFAULT_EBAY_OPTIONS}
          onEdit={onEditGrid}
          onDelete={onDeleteGrid}
          onUpdateShipping={onUpdateGridShipping}
        />
      </div>
    );

    // Open ShippingPicker, close via Escape, reopen and close via outside mousedown, reopen and Reset
    fireEvent.click(screen.getByLabelText('Standalone shipping picker'));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Standalone shipping picker'));
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Standalone shipping picker'));
    fireEvent.click(screen.getByRole('menuitem', { name: /Reset to user default/i }));
    expect(onSelectShipping).toHaveBeenCalledWith(null, null);

    // Grid actions: Edit, Delete, ShippingPicker
    const editBtns = screen.getAllByRole('button', { name: /^Edit$/i });
    fireEvent.click(editBtns[0]);
    expect(onEditGrid).toHaveBeenCalled();

    fireEvent.click(screen.getByLabelText('Delete ITEM-2'));
    expect(onDeleteGrid).toHaveBeenCalledWith('ITEM-2');

    fireEvent.click(screen.getByLabelText('Shipping option for ITEM-1'));
    fireEvent.click(screen.getByRole('menuitem', { name: /Großbrief/i }));
    await waitFor(() =>
      expect(onUpdateGridShipping).toHaveBeenCalledWith(expect.any(Object), 'DE_DeutschePostBrief', 1.8)
    );
  });

  it('shows interactive demo preview when unauthenticated and allows loading examples when empty', async () => {
    mockIsAuthenticated = false;
    render(
      <TestWrapper>
        <EbaySellerTool />
      </TestWrapper>
    );

    expect(screen.getByText('Interactive Example Preview (Demo)')).toBeInTheDocument();
    expect(screen.getByTestId('preview-card-DEMO-MTB-DROPPER')).toBeInTheDocument();
    expect(screen.getByTestId('preview-card-DEMO-HEADPHONES-ANC')).toBeInTheDocument();
    expect(screen.getByTestId('preview-card-DEMO-BIKE-PICKUP')).toBeInTheDocument();

    // Update shipping in Demo Cards view, reset default, Edit, Delete, Reset Demo
    fireEvent.click(screen.getByLabelText('Shipping option for DEMO-MTB-DROPPER'));
    fireEvent.click(screen.getByRole('menuitem', { name: /Hermes S/i }));
    await waitFor(() => expect(screen.getByText(/Demo: updated shipping for DEMO-MTB-DROPPER/i)).toBeInTheDocument());

    fireEvent.click(screen.getByLabelText('Shipping option for DEMO-MTB-DROPPER'));
    fireEvent.click(screen.getByRole('menuitem', { name: /Reset to user default/i }));
    await waitFor(() => expect(screen.getByText(/Demo: reset shipping for DEMO-MTB-DROPPER/i)).toBeInTheDocument());

    const editBtnsCards = screen.getAllByRole('button', { name: /Edit & Preview/i });
    fireEvent.click(editBtnsCards[0]);
    expect(screen.getByText(/Demo preview: sign in/i)).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Delete DEMO-MTB-DROPPER'));
    expect(screen.getByText(/Demo: removed DEMO-MTB-DROPPER/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Reset Demo/i }));
    expect(screen.getByTestId('preview-card-DEMO-MTB-DROPPER')).toBeInTheDocument();

    // Switch demo to Compact Grid and exercise Edit, Delete, ShippingPicker, Reset Demo
    fireEvent.click(screen.getByRole('button', { name: /^Compact Grid$/i }));
    expect(screen.getByTestId('grid-card-DEMO-MTB-DROPPER')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Shipping option for DEMO-MTB-DROPPER'));
    fireEvent.click(screen.getByRole('menuitem', { name: /Hermes S/i }));
    await waitFor(() => expect(screen.getByText(/Demo: updated shipping for DEMO-MTB-DROPPER/i)).toBeInTheDocument());
    fireEvent.click(screen.getAllByRole('button', { name: /^Edit$/i })[0]);
    fireEvent.click(screen.getByLabelText('Delete DEMO-HEADPHONES-ANC'));
    fireEvent.click(screen.getByRole('button', { name: /Reset Demo/i }));

    // Switch demo to Table and exercise Save, Edit, Remove, and back to Preview Cards
    fireEvent.click(screen.getByRole('button', { name: /^Table$/i }));
    expect(screen.getByText('DEMO-MTB-DROPPER')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Price for DEMO-MTB-DROPPER'), { target: { value: '79' } });
    fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    await waitFor(() => expect(screen.getByText(/Demo: updated DEMO-MTB-DROPPER/i)).toBeInTheDocument());
    fireEvent.click(screen.getAllByRole('button', { name: /^Edit$/i })[0]);
    fireEvent.click(screen.getByLabelText('Remove DEMO-MTB-DROPPER'));
    fireEvent.click(screen.getByRole('button', { name: /^Preview Cards$/i }));

    // Authenticated empty catalog -> Load 3 Example Listings (error path + success path)
    mockIsAuthenticated = true;
    vi.mocked(apiClient.listEbayItems).mockResolvedValue({
      items: [],
      issues: [],
      rules: {},
    });
    vi.mocked(apiClient.createEbayItem)
      .mockRejectedValueOnce(new Error('DB down'))
      .mockResolvedValue({ item: baseItem });

    render(
      <TestWrapper>
        <EbaySellerTool />
      </TestWrapper>
    );

    await waitFor(() => expect(screen.getByText('No Listings Yet')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Load 3 Example Listings/i }));
    await waitFor(() => expect(screen.getByText(/DB down/i)).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Load 3 Example Listings/i }));
    await waitFor(() => expect(apiClient.createEbayItem).toHaveBeenCalledTimes(4));
  });

  it('covers verified green checkbox & border, maximize lightbox rotate/crop, AI auto-rotate/category, and editor auto-category', async () => {
    const toggleVerifyMock = vi.fn();
    const maximizeMock = vi.fn();
    const verifiedItem: EbayItem = {
      ...baseItem,
      sku: 'VERIFIED-1',
      verified: true,
      imageUrls: [
        'http://localhost:3002/api/tools/ebay/images/tok-abc',
        'http://localhost:3002/api/tools/ebay/images/tok-def',
      ],
    };

    const { rerender } = render(
      <div>
        <ListingPreviewCard
          item={verifiedItem}
          issues={[]}
          settings={baseSettings}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onToggleVerify={toggleVerifyMock}
          onMaximizeImage={maximizeMock}
        />
        <ListingGridView
          items={[verifiedItem]}
          issuesBySku={{}}
          settings={baseSettings}
          options={DEFAULT_EBAY_OPTIONS}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onUpdateShipping={vi.fn()}
          onToggleVerify={toggleVerifyMock}
          onMaximizeImage={maximizeMock}
        />
        <ListingTableView
          items={[verifiedItem]}
          issuesBySku={{}}
          settings={baseSettings}
          onQuickSave={vi.fn()}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onToggleVerify={toggleVerifyMock}
          onMaximizeImage={maximizeMock}
        />
      </div>
    );

    expect(screen.getByTestId('preview-card-VERIFIED-1')).toHaveAttribute('data-verified', 'true');
    expect(screen.getByTestId('grid-card-VERIFIED-1')).toHaveAttribute('data-verified', 'true');
    const verifyCheckboxes = screen.getAllByRole('checkbox', { name: /Unverify VERIFIED-1/i });
    expect(verifyCheckboxes).toHaveLength(3);
    fireEvent.click(verifyCheckboxes[0]);
    expect(toggleVerifyMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getAllByLabelText('Maximize image for VERIFIED-1')[0]);
    expect(maximizeMock).toHaveBeenCalledWith(verifiedItem, 0);

    // Lightbox modal: navigate, consecutive 90 Right (cumulative 180), 90 Left, 180, crop
    vi.mocked(apiClient.rotateTempEbayImage)
      .mockResolvedValueOnce({
        ...tempImg,
        publicUrl: 'http://localhost:3002/api/tools/ebay/images/tok-rot1',
      })
      .mockResolvedValueOnce({
        ...tempImg,
        publicUrl: 'http://localhost:3002/api/tools/ebay/images/tok-rot2',
      })
      .mockResolvedValue({
        ...tempImg,
        publicUrl: 'http://localhost:3002/api/tools/ebay/images/tok-rot',
      });
    vi.mocked(apiClient.cropTempEbayImage).mockResolvedValue({
      ...tempImg,
      publicUrl: 'http://localhost:3002/api/tools/ebay/images/tok-crop',
    });
    const onReplaceImage = vi.fn();
    const onCloseLightbox = vi.fn();

    const { default: ImageLightboxModal } = await import('@/components/tools/ebay/ImageLightboxModal');
    const StatefulLightbox = () => {
      const [imgs, setImgs] = React.useState(verifiedItem.imageUrls);
      return (
        <ImageLightboxModal
          images={imgs}
          initialIndex={0}
          title="Oculus Quest 2"
          onClose={onCloseLightbox}
          onReplaceImage={(i, url) => {
            onReplaceImage(i, url);
            setImgs((prev) => prev.map((u, idx) => (idx === i ? url : u)));
          }}
        />
      );
    };
    rerender(<StatefulLightbox />);

    expect(screen.getByText('1 / 2')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByText('2 / 2')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(screen.getByText('1 / 2')).toBeInTheDocument();

    // Two consecutive 90° Right clicks rotate tok-abc -> tok-rot1 -> tok-rot2 (cumulative 180°)
    fireEvent.click(screen.getByRole('button', { name: /↻ 90° Right/i }));
    await waitFor(() =>
      expect(apiClient.rotateTempEbayImage).toHaveBeenNthCalledWith(1, 'tok-abc', 90)
    );
    await waitFor(() =>
      expect(onReplaceImage).toHaveBeenNthCalledWith(1, 0, 'http://localhost:3002/api/tools/ebay/images/tok-rot1')
    );

    fireEvent.click(screen.getByRole('button', { name: /↻ 90° Right/i }));
    await waitFor(() =>
      expect(apiClient.rotateTempEbayImage).toHaveBeenNthCalledWith(2, 'tok-rot1', 90)
    );
    await waitFor(() =>
      expect(onReplaceImage).toHaveBeenNthCalledWith(2, 0, 'http://localhost:3002/api/tools/ebay/images/tok-rot2')
    );

    fireEvent.click(screen.getByRole('button', { name: /↺ 90° Left/i }));
    await waitFor(() =>
      expect(apiClient.rotateTempEbayImage).toHaveBeenNthCalledWith(3, 'tok-rot2', 270)
    );

    fireEvent.click(screen.getByRole('button', { name: /⟳ 180°/i }));
    await waitFor(() =>
      expect(apiClient.rotateTempEbayImage).toHaveBeenNthCalledWith(4, 'tok-rot', 180)
    );

    fireEvent.click(screen.getByRole('button', { name: /✂ Crop/i }));
    expect(screen.getByTestId('crop-overlay-box')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Crop left percent'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Crop right percent'), { target: { value: '80' } });
    fireEvent.click(screen.getByRole('button', { name: /Apply Crop/i }));
    await waitFor(() =>
      expect(apiClient.cropTempEbayImage).toHaveBeenCalledWith('tok-rot', {
        left: 0.1,
        top: 0.05,
        right: 0.8,
        bottom: 0.95,
      })
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCloseLightbox).toHaveBeenCalled();

    // AI Photo Intake auto-rotate (90 deg) + pre-populated categoryId
    vi.mocked(apiClient.analyzeEbayPhotos).mockResolvedValue({
      articles: [
        {
          sku: 'OCULUS-QUEST-2',
          title: 'Oculus Quest 2 VR Headset',
          titleEn: 'Oculus Quest 2',
          brand: 'Meta',
          model: 'Quest 2',
          condition: 'USED_EXCELLENT',
          conditionDescription: 'Clean',
          description: '<p>VR</p>',
          categoryId: '183068',
          categoryName: 'VR-Brillen',
          categoryQuery: 'Oculus Quest 2',
          priceQuery: 'Oculus Quest 2',
          estimatedPrice: 180,
          suggestedStartPrice: 90,
          aspects: { Marke: ['Meta'] },
          sourceImageIndex: 0,
          cropBox: [0, 0, 1, 1],
          rotationDegrees: 90,
        },
      ],
    });
    vi.mocked(apiClient.createEbayItem).mockResolvedValue({ item: verifiedItem });
    const onItemSaved = vi.fn().mockResolvedValue(undefined);
    const onTempChange = vi.fn();

    rerender(
      <AiPhotoIntake
        tempImages={[{ ...tempImg, id: 'img-oculus', filename: 'oculus.jpg' }]}
        onTempImagesChange={onTempChange}
        onItemSaved={onItemSaved}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /^Select All$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Detect Articles & Draft Listings/i }));
    await waitFor(() => expect(screen.getByText(/Auto-rotate 90°/)).toBeInTheDocument());
    expect(screen.getByText(/Cat #183068/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Save Article to Catalog/i }));
    await waitFor(() =>
      expect(apiClient.rotateTempEbayImage).toHaveBeenCalledWith('img-oculus', 90, 168)
    );
    await waitFor(() =>
      expect(apiClient.createEbayItem).toHaveBeenCalledWith(
        expect.objectContaining({ categoryId: '183068' })
      )
    );

    // Editor modal: Auto category lookup
    vi.mocked(apiClient.searchEbayCategories).mockResolvedValue({
      suggestions: [{ categoryId: '183068', categoryName: 'VR-Brillen', path: 'VR > Headsets' }],
    });
    vi.mocked(apiClient.getEbayCategoryRules).mockResolvedValue({
      rules: {
        categoryId: '183068',
        conditionIds: ['3000'],
        conditionRequired: true,
        requiredAspects: [],
        singleValueAspects: [],
        multiValueAspects: [],
        selectionOnlyValues: {},
      },
      cached: false,
    });

    rerender(
      <ListingEditorModal
        initialItem={{ ...baseItem, categoryId: '', title: 'Oculus Quest 2' }}
        rulesByCat={{}}
        onSave={vi.fn()}
        onClose={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /^Auto$/i }));
    await waitFor(() =>
      expect((screen.getByLabelText('Category ID') as HTMLInputElement).value).toBe('183068')
    );

    // Editor thumbnail rotate & maximize lightbox
    rerender(
      <ListingEditorModal
        key="editor-photo-actions"
        initialItem={{
          ...baseItem,
          imageUrls: ['http://localhost:3002/api/tools/ebay/images/tok-1'],
        }}
        rulesByCat={{}}
        onSave={vi.fn()}
        onClose={vi.fn()}
      />
    );
    fireEvent.click(screen.getByLabelText('Rotate photo 1'));
    await waitFor(() => expect(apiClient.rotateTempEbayImage).toHaveBeenCalledWith('tok-1', 90));
    fireEvent.click(screen.getByLabelText('Maximize photo 1'));
    fireEvent.click(screen.getByRole('button', { name: /↻ 90° Right/i }));
    fireEvent.click(screen.getByLabelText('Close maximized image'));

    // AiPhotoIntake manual rotate buttons & lightbox maximize
    rerender(
      <AiPhotoIntake
        tempImages={[{ ...tempImg, id: 'img-man', filename: 'man.jpg', publicUrl: 'http://localhost:3002/api/tools/ebay/images/tok-man' }]}
        onTempImagesChange={onTempChange}
        onItemSaved={onItemSaved}
      />
    );
    fireEvent.click(screen.getByLabelText('Rotate man.jpg left'));
    await waitFor(() => expect(apiClient.rotateTempEbayImage).toHaveBeenCalledWith('img-man', 270, 168));
    fireEvent.click(screen.getByLabelText('Rotate man.jpg right'));
    fireEvent.click(screen.getByLabelText('Maximize man.jpg'));
    fireEvent.click(screen.getByRole('button', { name: /↻ 90° Right/i }));
    fireEvent.click(screen.getByLabelText('Close maximized image'));

    // EbaySellerTool end-to-end verify toggle & lightbox replaceImage
    vi.mocked(apiClient.listEbayItems).mockResolvedValue({
      items: [{ ...baseItem, imageUrls: ['http://localhost:3002/api/tools/ebay/images/tok-main'] }],
      issues: [],
      rules: {},
    });
    vi.mocked(apiClient.updateEbayItem).mockResolvedValue({ item: { ...baseItem, verified: true } });

    rerender(
      <TestWrapper>
        <EbaySellerTool />
      </TestWrapper>
    );
    await waitFor(() => expect(screen.getByTestId('preview-card-ITEM-1')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('checkbox', { name: /Verify ITEM-1/i }));
    await waitFor(() => expect(screen.getByText(/Marked ITEM-1 as verified/i)).toBeInTheDocument());
    fireEvent.click(screen.getByLabelText('Maximize image for ITEM-1'));
    fireEvent.click(screen.getByRole('button', { name: /↻ 90° Right/i }));
    await waitFor(() => expect(screen.getByText(/Updated photo #1 for ITEM-1/i)).toBeInTheDocument());
    fireEvent.click(screen.getByLabelText('Close maximized image'));

    fireEvent.click(screen.getByRole('button', { name: /^Compact Grid$/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Verify ITEM-1/i }));
    fireEvent.click(screen.getByLabelText('Maximize image for ITEM-1'));
    fireEvent.click(screen.getByLabelText('Close maximized image'));

    // Also test Table verify/maximize + img clicks + Lightbox error/nav/backdrop paths + Auto empty/error
    fireEvent.click(screen.getByRole('button', { name: /^Table$/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Verify ITEM-1/i }));
    fireEvent.click(screen.getByAltText(baseItem.title));
    fireEvent.click(screen.getByLabelText('Close maximized image'));

    // Demo verify & maximize across Cards, Grid, Table
    mockIsAuthenticated = false;
    rerender(
      <TestWrapper>
        <EbaySellerTool />
      </TestWrapper>
    );
    fireEvent.click(screen.getByRole('button', { name: /^Preview Cards$/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Verify DEMO-MTB-DROPPER/i }));
    fireEvent.click(screen.getByLabelText('Maximize image for DEMO-MTB-DROPPER'));
    fireEvent.click(screen.getByLabelText('Close maximized image'));

    fireEvent.click(screen.getByRole('button', { name: /^Compact Grid$/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Verify DEMO-HEADPHONES-ANC/i }));
    fireEvent.click(screen.getByLabelText('Maximize image for DEMO-HEADPHONES-ANC'));
    fireEvent.click(screen.getByLabelText('Close maximized image'));

    fireEvent.click(screen.getByRole('button', { name: /^Table$/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Verify DEMO-BIKE-PICKUP/i }));
    fireEvent.click(screen.getByAltText('Enduro Fully Mountainbike 27,5 Zoll Shimano 12-fach Rahmen M'));
    fireEvent.click(screen.getByLabelText('Close maximized image'));

    // Lightbox error & nav button branches
    const { default: Lightbox } = await import('@/components/tools/ebay/ImageLightboxModal');
    vi.mocked(apiClient.rotateTempEbayImage).mockRejectedValueOnce(new Error('Rotate fail'));
    vi.mocked(apiClient.cropTempEbayImage).mockRejectedValueOnce(new Error('Crop fail'));
    const onCloseLb = vi.fn();
    rerender(
      <Lightbox
        images={[
          'http://localhost:3002/api/tools/ebay/images/tok-1',
          'http://localhost:3002/api/tools/ebay/images/tok-2',
        ]}
        initialIndex={0}
        title="Test"
        onClose={onCloseLb}
        onReplaceImage={vi.fn()}
      />
    );
    fireEvent.click(screen.getByLabelText('Next fullscreen image'));
    fireEvent.click(screen.getByLabelText('Previous fullscreen image'));
    fireEvent.click(screen.getByRole('button', { name: /↺ 90° Left/i }));
    await waitFor(() => expect(screen.getByText(/Rotate fail/i)).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /✂ Crop/i }));
    fireEvent.change(screen.getByLabelText('Crop top percent'), { target: { value: '80' } });
    fireEvent.change(screen.getByLabelText('Crop bottom percent'), { target: { value: '80' } });
    fireEvent.click(screen.getByRole('button', { name: /Apply Crop/i }));
    expect(screen.getByText(/must exceed/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Crop bottom percent'), { target: { value: '95' } });
    fireEvent.click(screen.getByRole('button', { name: /Apply Crop/i }));
    await waitFor(() => expect(screen.getByText(/Crop fail/i)).toBeInTheDocument());
    fireEvent.click(screen.getByRole('dialog'));
    expect(onCloseLb).toHaveBeenCalled();

    // Editor Auto empty-title branch
    rerender(
      <ListingEditorModal
        key="editor-empty-auto"
        initialItem={{ ...baseItem, title: '', brand: '', model: '', categoryId: '' }}
        rulesByCat={{}}
        onSave={vi.fn()}
        onClose={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /^Auto$/i }));
    expect(screen.getByText(/Enter a title or brand first/i)).toBeInTheDocument();
  });

  it('normalizes cloud image URLs, adds Drive links in Editor Modal, and saves Public Image Hosting settings', async () => {
    const { normalizeCloudImageUrl, isLocalhostImageUrl } = await import('@/lib/ebayOptions');
    expect(
      normalizeCloudImageUrl(
        'https://drive.google.com/file/d/1AtpcJnrrTWnzEusnpmpBT83p1I9-h2aw/view?usp=sharing'
      )
    ).toBe('https://lh3.googleusercontent.com/d/1AtpcJnrrTWnzEusnpmpBT83p1I9-h2aw');
    expect(normalizeCloudImageUrl('https://www.dropbox.com/s/abc/photo.jpg?dl=0')).toBe(
      'https://www.dropbox.com/s/abc/photo.jpg?raw=1'
    );
    expect(isLocalhostImageUrl('http://localhost:3002/api/tools/ebay/images/abc')).toBe(true);
    expect(isLocalhostImageUrl('https://lh3.googleusercontent.com/d/1ABC')).toBe(false);

    render(
      <TestWrapper>
        <ListingEditorModal
          initialItem={{
            ...baseItem,
            imageUrls: ['http://localhost:3002/api/tools/ebay/images/tok1'],
          }}
          rulesByCat={{}}
          onSave={vi.fn()}
          onClose={vi.fn()}
        />
      </TestWrapper>
    );

    expect(screen.getByText(/eBay servers cannot download localhost URLs/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Paste Google Drive or cloud image link'), {
      target: {
        value: 'https://drive.google.com/file/d/1DRIVEID42/view?usp=sharing',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: /\+ Add Cloud Link/i }));
    expect(screen.getByLabelText(/Picture Gallery/i)).toHaveValue(
      'http://localhost:3002/api/tools/ebay/images/tok1\nhttps://lh3.googleusercontent.com/d/1DRIVEID42'
    );

    vi.mocked(apiClient.updateEbaySettings).mockResolvedValue({
      ...baseSettings,
      imageHostProvider: 'imgbb',
      imageHostPublicUrl: 'https://cdn.example.com',
      hasImageHostApiKey: true,
    });
    vi.mocked(apiClient.listEbayAgentTokens).mockResolvedValue({ tokens: [] });

    render(
      <TestWrapper>
        <EbaySettingsPanel
          settings={{
            ...baseSettings,
            imageHostProvider: 'local',
            imageHostPublicUrl: '',
            hasImageHostApiKey: true,
          }}
          onSettingsUpdated={vi.fn()}
        />
      </TestWrapper>
    );

    fireEvent.click(screen.getByRole('button', { name: /ImgBB Cloud Upload/i }));
    fireEvent.change(screen.getByLabelText(/Public Base URL/i), {
      target: { value: 'https://cdn.example.com' },
    });
    fireEvent.change(screen.getByLabelText(/ImgBB API Key/i), {
      target: { value: 'imgbb-secret' },
    });
    fireEvent.submit(screen.getByRole('button', { name: /Save Encrypted Settings/i }).closest('form')!);

    await waitFor(() =>
      expect(apiClient.updateEbaySettings).toHaveBeenCalledWith(
        expect.objectContaining({
          imageHostProvider: 'imgbb',
          imageHostPublicUrl: 'https://cdn.example.com',
          imageHostApiKey: 'imgbb-secret',
        })
      )
    );
  });
});
