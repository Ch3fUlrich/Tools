/* global FileList, KeyboardEvent */
'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  getEbayCategoryRules,
  priceCheckEbay,
  rotateTempEbayImage,
  searchEbayCategories,
  uploadTempEbayImage,
} from '@/lib/api/client';
import ErrorAlert from '@/components/ui/ErrorAlert';
import {
  DEFAULT_EBAY_OPTIONS,
  isLocalhostImageUrl,
  normalizeCloudImageUrl,
} from '@/lib/ebayOptions';
import { sanitizeListingHtml } from '@/lib/sanitizeHtml';
import ImageLightboxModal, { extractTempImageToken } from './ImageLightboxModal';
import type {
  CategoryRules,
  CategorySuggestion,
  EbayItem,
  EbayOptionsCatalogue,
  EbaySellerSettings,
  ListingFormat,
  PriceSummary,
  UpsertEbayItemPayload,
} from '@/lib/types/ebay';

interface ListingEditorModalProps {
  initialItem: EbayItem | null;
  rulesByCat: Record<string, CategoryRules>;
  settings?: EbaySellerSettings | null;
  options?: EbayOptionsCatalogue;
  onSave: (payload: UpsertEbayItemPayload, isNew: boolean) => Promise<void>;
  onClose: () => void;
  onRulesLoaded?: (rules: CategoryRules) => void;
}

export const ListingEditorModal: React.FC<ListingEditorModalProps> = ({
  initialItem,
  rulesByCat,
  settings,
  options = DEFAULT_EBAY_OPTIONS,
  onSave,
  onClose,
  onRulesLoaded,
}) => {
  const isNew = !initialItem;
  const [sku, setSku] = useState(initialItem?.sku ?? '');
  const [title, setTitle] = useState(initialItem?.title ?? '');
  const [categoryId, setCategoryId] = useState(initialItem?.categoryId ?? '');
  const [price, setPrice] = useState(String(initialItem?.price ?? 19.99));
  const [startPrice, setStartPrice] = useState(
    initialItem?.startPrice != null ? String(initialItem.startPrice) : '9.99'
  );
  const [listingFormat, setListingFormat] = useState<ListingFormat>(
    initialItem?.listingFormat ?? 'Auction'
  );
  const [quantity, setQuantity] = useState(String(initialItem?.quantity ?? 1));
  const [condition, setCondition] = useState(initialItem?.condition ?? 'USED_EXCELLENT');
  const [conditionDescription, setConditionDescription] = useState(
    initialItem?.conditionDescription ?? ''
  );
  const [brand, setBrand] = useState(initialItem?.brand ?? '');
  const [model, setModel] = useState(initialItem?.model ?? '');
  const [description, setDescription] = useState(initialItem?.description ?? '');
  const [descTab, setDescTab] = useState<'html' | 'preview'>('html');
  const [imageUrlsText, setImageUrlsText] = useState(
    (initialItem?.imageUrls ?? []).join('\n')
  );
  const [shippingService, setShippingService] = useState<string | null>(
    initialItem?.shippingService ?? null
  );
  const [shippingCost, setShippingCost] = useState<number | null>(
    initialItem?.shippingCost ?? null
  );
  const [aspects, setAspects] = useState<Array<[string, string]>>(() =>
    Object.entries(initialItem?.aspects ?? {}).map(([k, v]) => [k, v.join(' | ')])
  );

  const [catQuery, setCatQuery] = useState('');
  const [catResults, setCatResults] = useState<CategorySuggestion[]>([]);
  const [priceQuery, setPriceQuery] = useState(initialItem?.title ?? '');
  const [priceSummary, setPriceSummary] = useState<PriceSummary | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [rotatingIdx, setRotatingIdx] = useState<number | null>(null);
  const [cloudLinkInput, setCloudLinkInput] = useState('');

  const activeRules = rulesByCat[categoryId];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleCategorySearch = async () => {
    const query = (catQuery.trim() || title.trim() || brand.trim());
    if (!query) return;
    setError(null);
    try {
      const res = await searchEbayCategories(query);
      setCatResults(res.suggestions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Category search failed');
    }
  };

  const handleAutoCategory = async () => {
    const query = (catQuery.trim() || [title, brand, model].filter(Boolean).join(' ').trim());
    if (!query) {
      setError('Enter a title or brand first so a category can be detected.');
      return;
    }
    setError(null);
    try {
      const res = await searchEbayCategories(query);
      setCatResults(res.suggestions);
      if (res.suggestions.length > 0) {
        const bestId = res.suggestions[0].categoryId;
        setCategoryId(bestId);
        void handleFetchRules(bestId);
      } else {
        setError('No matching eBay category suggestion found.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Auto category lookup failed');
    }
  };

  const handleFetchRules = async (catId: string) => {
    if (!catId.trim()) return;
    setError(null);
    try {
      const res = await getEbayCategoryRules(catId.trim(), true);
      onRulesLoaded?.(res.rules);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load category rules');
    }
  };

  const handlePriceCheck = async () => {
    if (!priceQuery.trim()) return;
    setError(null);
    try {
      const res = await priceCheckEbay({
        query: priceQuery.trim(),
        categoryId: categoryId.trim() || undefined,
      });
      setPriceSummary(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Price check failed');
    }
  };

  const handlePhotoUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setError(null);
    try {
      const uploadedUrls: string[] = [];
      for (const file of Array.from(files)) {
        const res = await uploadTempEbayImage(file);
        uploadedUrls.push(res.publicUrl);
      }
      setImageUrlsText((prev) =>
        [prev.trim(), ...uploadedUrls].filter(Boolean).join('\n')
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const aspectsMap: Record<string, string[]> = {};
      for (const [k, v] of aspects) {
        const key = k.trim();
        if (!key) continue;
        const vals = v
          .split('|')
          .map((s) => s.trim())
          .filter(Boolean);
        if (vals.length > 0) aspectsMap[key] = vals;
      }
      const urls = imageUrlsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

      await onSave(
        {
          sku: sku.trim(),
          title: title.trim(),
          categoryId: categoryId.trim(),
          price: parseFloat(price) || 0,
          startPrice: startPrice.trim() === '' ? null : parseFloat(startPrice) || 0,
          listingFormat,
          quantity: parseInt(quantity, 10) || 1,
          condition,
          conditionDescription: conditionDescription.trim(),
          brand: brand.trim(),
          model: model.trim(),
          aspects: aspectsMap,
          description,
          images: initialItem?.images ?? [],
          imageUrls: urls,
          shippingService,
          shippingCost,
          verified: initialItem?.verified ?? false,
        },
        isNew
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save item');
    } finally {
      setSaving(false);
    }
  };

  const modalNode = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
        background: 'rgba(15, 23, 42, 0.72)',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-label={isNew ? 'New eBay Listing' : `Edit ${sku}`}
    >
      <div
        className="popup-panel animate-scale-in w-full max-w-4xl max-h-[90vh] overflow-y-auto p-6 space-y-5"
        style={{
          background: 'var(--bg-secondary)',
          color: 'var(--fg)',
          width: '100%',
          maxWidth: '56rem',
          maxHeight: '90vh',
          overflowY: 'auto',
          padding: '1.5rem',
        }}
      >
        <div
          className="flex items-center justify-between"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '1rem',
          }}
        >
          <h2 className="text-xl font-bold">
            {isNew ? 'Create eBay Listing' : `Edit Listing: ${sku}`}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close editor"
            className="btn-ghost px-3 py-1.5 text-sm"
          >
            ✕
          </button>
        </div>

        {error && <ErrorAlert error={error} />}

        <form onSubmit={handleSubmit} aria-label="Listing editor form" className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="edit-sku" className="block text-sm font-medium mb-1">
                SKU
              </label>
              <input
                id="edit-sku"
                type="text"
                required
                disabled={!isNew}
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="BRAND-MODEL-VARIANT"
                className="form-input h-11 w-full"
              />
            </div>

            <div>
              <label htmlFor="edit-title" className="block text-sm font-medium mb-1">
                Title ({title.length}/80)
              </label>
              <input
                id="edit-title"
                type="text"
                required
                maxLength={80}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="form-input h-11 w-full"
              />
            </div>
          </div>

          {/* Category Search + ID */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <div>
              <label htmlFor="edit-category" className="block text-sm font-medium mb-1">
                Category ID
              </label>
              <div className="flex gap-2">
                <input
                  id="edit-category"
                  type="text"
                  required
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="form-input h-11 flex-1"
                />
                <button
                  type="button"
                  onClick={() => handleAutoCategory()}
                  className="btn-ghost px-3 text-xs font-semibold"
                  title="Suggest best matching eBay category from title/brand"
                >
                  Auto
                </button>
                <button
                  type="button"
                  onClick={() => handleFetchRules(categoryId)}
                  className="btn-ghost px-3 text-xs"
                >
                  Rules
                </button>
              </div>
            </div>
            <div className="md:col-span-2">
              <label htmlFor="cat-search" className="block text-sm font-medium mb-1">
                Find eBay Category
              </label>
              <div className="flex gap-2">
                <input
                  id="cat-search"
                  type="text"
                  value={catQuery}
                  onChange={(e) => setCatQuery(e.target.value)}
                  placeholder="e.g. Laptop RAM DDR4"
                  className="form-input h-11 flex-1"
                />
                <button
                  type="button"
                  onClick={handleCategorySearch}
                  className="btn-ghost px-4 text-sm"
                >
                  Search
                </button>
              </div>
            </div>
          </div>

          {catResults.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {catResults.slice(0, 6).map((c) => (
                <button
                  key={c.categoryId}
                  type="button"
                  onClick={() => {
                    setCategoryId(c.categoryId);
                    void handleFetchRules(c.categoryId);
                  }}
                  className="btn-ghost text-xs py-1 px-2.5"
                >
                  #{c.categoryId} {c.path}
                </button>
              ))}
            </div>
          )}

          {/* Price, Start Price, Format, Condition */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <label htmlFor="edit-price" className="block text-sm font-medium mb-1">
                Est. Price
              </label>
              <input
                id="edit-price"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="form-input h-11 w-full"
              />
            </div>
            <div>
              <label htmlFor="edit-start-price" className="block text-sm font-medium mb-1">
                Auction Start
              </label>
              <input
                id="edit-start-price"
                type="number"
                step="0.01"
                min="0"
                value={startPrice}
                onChange={(e) => setStartPrice(e.target.value)}
                className="form-input h-11 w-full"
              />
            </div>
            <div>
              <span className="block text-sm font-medium mb-1">Format</span>
              <div
                role="group"
                aria-label="Format"
                style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', paddingTop: '0.2rem' }}
              >
                {options.listingFormats.map((fmt) => (
                  <button
                    key={fmt.value}
                    type="button"
                    onClick={() => setListingFormat(fmt.value as ListingFormat)}
                    className={`op-btn ${listingFormat === fmt.value ? 'active' : ''}`}
                    style={{ padding: '0.45rem 0.7rem', fontSize: '0.8rem' }}
                  >
                    {fmt.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label htmlFor="edit-qty" className="block text-sm font-medium mb-1">
                Quantity
              </label>
              <input
                id="edit-qty"
                type="number"
                min="1"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="form-input h-11 w-full"
              />
            </div>
          </div>

          {/* Live Price Check */}
          <div
            className="rounded-xl p-3 space-y-2"
            style={{ background: 'var(--input-bg)', border: '1px solid var(--card-border)' }}
          >
            <div className="flex gap-2 items-center flex-wrap">
              <input
                type="text"
                aria-label="Price check query"
                value={priceQuery}
                onChange={(e) => setPriceQuery(e.target.value)}
                placeholder="Short keyword query for eBay price check"
                className="form-input h-10 flex-1 min-w-[200px]"
              />
              <button
                type="button"
                onClick={handlePriceCheck}
                className="btn-ghost px-4 py-2 text-xs font-semibold"
              >
                eBay Price Check
              </button>
            </div>
            {priceSummary && (
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span>
                  Low: <strong>{priceSummary.lowest ?? '–'}</strong>
                </span>
                <span>
                  Median: <strong>{priceSummary.median ?? '–'}</strong>
                </span>
                <span>
                  High: <strong>{priceSummary.highest ?? '–'}</strong>
                </span>
                {priceSummary.median != null && (
                  <button
                    type="button"
                    onClick={() => {
                      setPrice(String(priceSummary.median));
                      if (priceSummary.suggestedAuctionStart != null) {
                        setStartPrice(String(priceSummary.suggestedAuctionStart));
                      }
                    }}
                    className="btn-success py-1 px-2.5 text-xs"
                  >
                    Apply Median &amp; 50% Start
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Condition (button options) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <span className="block text-sm font-medium">Condition</span>
            <div
              role="group"
              aria-label="Condition"
              style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}
            >
              {options.conditions.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  onClick={() => setCondition(c.value)}
                  className={`op-btn ${condition === c.value ? 'active' : ''}`}
                  style={{ padding: '0.3rem 0.6rem', fontSize: '0.76rem' }}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          {/* Shipping Option (clickable presets from canonical catalogue) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <span className="block text-sm font-medium">
              Shipping Tariff Override ({options.marketplaceId})
            </span>
            <div
              role="group"
              aria-label="Item Shipping Option"
              style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}
            >
              <button
                type="button"
                onClick={() => {
                  setShippingService(null);
                  setShippingCost(null);
                }}
                className={`op-btn ${!shippingService && shippingCost == null ? 'active' : ''}`}
                style={{ padding: '0.3rem 0.6rem', fontSize: '0.75rem' }}
              >
                Account Default ({settings?.shippingService ?? 'DE_DHLPaket'} ·{' '}
                {options.currencySymbol}
                {(settings?.shippingCost ?? 5.49).toFixed(2)})
              </button>
              {options.shippingPresets.map((preset) => {
                const active =
                  shippingService === preset.serviceCode &&
                  shippingCost != null &&
                  Math.abs(shippingCost - preset.cost) < 0.01;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setShippingService(preset.serviceCode);
                      setShippingCost(preset.cost);
                    }}
                    className={`op-btn ${active ? 'active' : ''}`}
                    style={{ padding: '0.3rem 0.6rem', fontSize: '0.75rem' }}
                  >
                    {preset.shortLabel} ({preset.currencySymbol}
                    {preset.cost.toFixed(2)})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Brand, Model & Condition Notes */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="edit-brand" className="block text-sm font-medium mb-1">
                Brand
              </label>
              <input
                id="edit-brand"
                type="text"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                className="form-input h-11 w-full"
              />
            </div>
            <div>
              <label htmlFor="edit-model" className="block text-sm font-medium mb-1">
                Model
              </label>
              <input
                id="edit-model"
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="form-input h-11 w-full"
              />
            </div>
            <div className="md:col-span-2">
              <label htmlFor="edit-cond-desc" className="block text-sm font-medium mb-1">
                Condition Notes
              </label>
              <input
                id="edit-cond-desc"
                type="text"
                value={conditionDescription}
                onChange={(e) => setConditionDescription(e.target.value)}
                placeholder="Describe any scratches, missing accessories, or wear"
                className="form-input h-11 w-full"
              />
            </div>
          </div>

          {/* Required Aspects Hint */}
          {activeRules && activeRules.requiredAspects.length > 0 && (
            <div className="text-xs" style={{ color: 'var(--muted)' }}>
              Required aspects for #{categoryId}:{' '}
              <strong>{activeRules.requiredAspects.join(', ')}</strong>
            </div>
          )}

          {/* Aspects Key-Value Editor */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Item Specifics (Aspects)</span>
              <button
                type="button"
                onClick={() => setAspects((prev) => [...prev, ['', '']])}
                className="btn-ghost py-1 px-2.5 text-xs"
              >
                + Add Specific
              </button>
            </div>
            {aspects.map(([k, v], idx) => (
              <div
                key={idx}
                className="flex gap-2"
                style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}
              >
                <input
                  type="text"
                  placeholder="Aspect (e.g. Marke)"
                  value={k}
                  onChange={(e) =>
                    setAspects((prev) =>
                      prev.map((row, i) => (i === idx ? [e.target.value, row[1]] : row))
                    )
                  }
                  className="form-input h-10 w-1/3"
                  style={{ width: '36%', minWidth: 0, flexShrink: 0 }}
                />
                <input
                  type="text"
                  placeholder="Value(s) separated by |"
                  value={v}
                  onChange={(e) =>
                    setAspects((prev) =>
                      prev.map((row, i) => (i === idx ? [row[0], e.target.value] : row))
                    )
                  }
                  className="form-input h-10 flex-1"
                  style={{ flex: 1, minWidth: 0 }}
                />
                <button
                  type="button"
                  onClick={() => setAspects((prev) => prev.filter((_, i) => i !== idx))}
                  className="remove-btn"
                  style={{ flexShrink: 0 }}
                  aria-label="Remove specific"
                >
                  ✖
                </button>
              </div>
            ))}
          </div>

          {/* Multi-Photo Gallery Strip + Picture URLs + Multi-File Upload */}
          <div className="space-y-2" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <div
              className="flex items-center justify-between flex-wrap gap-2"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}
            >
              <label htmlFor="edit-images" className="text-sm font-medium">
                Picture Gallery &amp; URLs (multi-photo, #1 = main)
              </label>
              <label className="btn-ghost py-1 px-3 text-xs cursor-pointer">
                {uploading ? 'Uploading…' : '+ Upload Multiple Photos'}
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => handlePhotoUpload(e.target.files)}
                />
              </label>
            </div>
            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                type="text"
                aria-label="Paste Google Drive or cloud image link"
                value={cloudLinkInput}
                onChange={(e) => setCloudLinkInput(e.target.value)}
                placeholder="Paste Google Drive, Dropbox, ImgBB, or HTTPS image link(s)..."
                className="form-input h-9 flex-1 text-xs"
                style={{ flex: 1, minWidth: 220 }}
              />
              <button
                type="button"
                onClick={() => {
                  const incoming = cloudLinkInput
                    .split(/[\s,\n]+/)
                    .map(normalizeCloudImageUrl)
                    .filter(Boolean);
                  if (incoming.length === 0) return;
                  setImageUrlsText((prev) => {
                    const existing = prev
                      .split('\n')
                      .map((s) => s.trim())
                      .filter(Boolean);
                    const merged = [...existing];
                    for (const u of incoming) {
                      if (!merged.includes(u)) merged.push(u);
                    }
                    return merged.join('\n');
                  });
                  setCloudLinkInput('');
                }}
                className="btn-ghost py-1.5 px-3 text-xs"
              >
                + Add Cloud Link
              </button>
            </div>
            {(() => {
              const parsedUrls = imageUrlsText
                .split('\n')
                .map((s) => s.trim())
                .filter(Boolean);
              if (parsedUrls.length === 0) return null;
              return (
                <>
                  <div
                    data-testid="editor-photo-gallery"
                    style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}
                  >
                    {parsedUrls.map((url, idx) => {
                      const tok = extractTempImageToken(url);
                      return (
                        <div
                          key={`${url}-${idx}`}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            gap: '0.25rem',
                            padding: '0.35rem',
                            borderRadius: '0.5rem',
                            border: idx === 0 ? '1px solid var(--accent)' : '1px solid var(--card-border)',
                            background: 'var(--input-bg)',
                            width: 84,
                          }}
                        >
                          <div style={{ position: 'relative', width: 68, height: 68 }}>
                            <img
                              src={url}
                              alt={`Photo ${idx + 1}`}
                              width={68}
                              height={68}
                              onClick={() => setLightboxIdx(idx)}
                              style={{
                                width: 68,
                                height: 68,
                                objectFit: 'cover',
                                borderRadius: '0.35rem',
                                display: 'block',
                                cursor: 'zoom-in',
                              }}
                            />
                            <button
                              type="button"
                              aria-label={`Maximize photo ${idx + 1}`}
                              onClick={() => setLightboxIdx(idx)}
                              style={{
                                position: 'absolute',
                                top: 2,
                                right: 2,
                                padding: '0 4px',
                                borderRadius: '0.25rem',
                                background: 'rgba(15,23,42,0.75)',
                                color: '#fff',
                                border: 'none',
                                fontSize: '0.65rem',
                                cursor: 'pointer',
                              }}
                            >
                              ⤢
                            </button>
                          </div>
                          <div style={{ display: 'flex', gap: '0.2rem', width: '100%', justifyContent: 'space-between', alignItems: 'center' }}>
                            {idx === 0 ? (
                              <span style={{ fontSize: '0.62rem', fontWeight: 700, color: 'var(--accent)' }}>
                                #1 Main
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  const reordered = [url, ...parsedUrls.filter((_, i) => i !== idx)];
                                  setImageUrlsText(reordered.join('\n'));
                                }}
                                style={{ fontSize: '0.62rem', color: 'var(--fg)', cursor: 'pointer', background: 'none', border: 'none', padding: 0 }}
                              >
                                Make #1
                              </button>
                            )}
                            {tok && (
                              <button
                                type="button"
                                disabled={rotatingIdx !== null}
                                aria-label={`Rotate photo ${idx + 1}`}
                                title="Rotate 90° clockwise"
                                onClick={async () => {
                                  setRotatingIdx(idx);
                                  try {
                                    const rot = await rotateTempEbayImage(tok, 90);
                                    setImageUrlsText((prev) =>
                                      prev
                                        .split('\n')
                                        .map((s) => s.trim())
                                        .filter(Boolean)
                                        .map((u, i) => (i === idx ? rot.publicUrl : u))
                                        .join('\n')
                                    );
                                  } catch (err) {
                                    setError(err instanceof Error ? err.message : 'Rotate failed');
                                  } finally {
                                    setRotatingIdx(null);
                                  }
                                }}
                                style={{ fontSize: '0.7rem', color: 'var(--fg)', cursor: 'pointer', background: 'none', border: 'none', padding: 0 }}
                              >
                                ↻
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label={`Remove photo ${idx + 1}`}
                              onClick={() =>
                                setImageUrlsText(parsedUrls.filter((_, i) => i !== idx).join('\n'))
                              }
                              style={{ fontSize: '0.65rem', color: 'var(--error)', cursor: 'pointer', background: 'none', border: 'none', padding: 0 }}
                            >
                              ✕
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {lightboxIdx !== null && (
                    <ImageLightboxModal
                      images={parsedUrls}
                      initialIndex={lightboxIdx}
                      title={title || sku || 'Photo preview'}
                      onClose={() => setLightboxIdx(null)}
                      onReplaceImage={(idx, newUrl) => {
                        setImageUrlsText((prev) =>
                          prev
                            .split('\n')
                            .map((s) => s.trim())
                            .filter(Boolean)
                            .map((u, i) => (i === idx ? newUrl : u))
                            .join('\n')
                        );
                      }}
                    />
                  )}
                </>
              );
            })()}
            <textarea
              id="edit-images"
              rows={3}
              value={imageUrlsText}
              onChange={(e) => setImageUrlsText(e.target.value)}
              placeholder="https://..."
              className="form-input w-full p-2.5 text-xs font-mono"
            />
            {imageUrlsText
              .split('\n')
              .map((s) => s.trim())
              .some(isLocalhostImageUrl) && (
              <div
                role="status"
                className="text-xs px-3 py-2 rounded-lg"
                style={{
                  background: 'rgba(245, 158, 11, 0.14)',
                  border: '1px solid rgba(245, 158, 11, 0.45)',
                  color: '#fbbf24',
                }}
              >
                ⚠ One or more URLs use <code>localhost</code>. eBay servers cannot download
                localhost URLs — configure an ImgBB API key / Public Base URL in{' '}
                <strong>Settings &amp; Keys</strong>, or paste Google Drive / cloud HTTPS links
                above.
              </div>
            )}
          </div>

          {/* Description HTML + Sanitized Preview */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="edit-desc" className="text-sm font-medium">
                Description (HTML)
              </label>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setDescTab('html')}
                  className={`op-btn ${descTab === 'html' ? 'active' : ''}`}
                >
                  HTML
                </button>
                <button
                  type="button"
                  onClick={() => setDescTab('preview')}
                  className={`op-btn ${descTab === 'preview' ? 'active' : ''}`}
                >
                  Preview
                </button>
              </div>
            </div>
            {descTab === 'html' ? (
              <textarea
                id="edit-desc"
                rows={4}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="form-input w-full p-2.5 text-sm font-mono"
              />
            ) : (
              <div
                className="p-3 rounded-xl min-h-[6rem] text-sm"
                style={{
                  background: 'var(--input-bg)',
                  border: '1px solid var(--card-border)',
                }}
                dangerouslySetInnerHTML={{
                  __html: sanitizeListingHtml(description),
                }}
              />
            )}
          </div>

          <div
            className="flex justify-end gap-3 pt-2"
            style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', paddingTop: '0.75rem' }}
          >
            <button type="button" onClick={onClose} className="btn-ghost px-4 py-2 text-sm">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="btn-primary px-6 py-2 text-sm font-semibold"
            >
              {saving ? 'Saving…' : isNew ? 'Create Listing' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
};

export default ListingEditorModal;
