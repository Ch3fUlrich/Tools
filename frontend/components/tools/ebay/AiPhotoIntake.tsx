/* global FileList */
'use client';

import React, { useState } from 'react';
import CardSection from '@/components/ui/CardSection';
import ErrorAlert from '@/components/ui/ErrorAlert';
import {
  analyzeEbayPhotos,
  createEbayItem,
  cropTempEbayImage,
  deleteTempEbayImage,
  priceCheckEbay,
  rotateTempEbayImage,
  searchEbayCategories,
  splitTempEbayImage,
  uploadTempEbayImage,
} from '@/lib/api/client';
import {
  DEFAULT_EBAY_OPTIONS,
  isLocalhostImageUrl,
  normalizeCloudImageUrl,
} from '@/lib/ebayOptions';
import { sanitizeListingHtml } from '@/lib/sanitizeHtml';
import ImageLightboxModal from './ImageLightboxModal';
import type {
  DetectedArticleDraft,
  EbayOptionsCatalogue,
  TempImage,
} from '@/lib/types/ebay';

interface AiPhotoIntakeProps {
  tempImages: TempImage[];
  options?: EbayOptionsCatalogue;
  onTempImagesChange: (images: TempImage[]) => void;
  onItemSaved: () => Promise<void>;
}

export const AiPhotoIntake: React.FC<AiPhotoIntakeProps> = ({
  tempImages,
  options = DEFAULT_EBAY_OPTIONS,
  onTempImagesChange,
  onItemSaved,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [externalUrls, setExternalUrls] = useState('');
  const [hint, setHint] = useState('');
  const [language, setLanguage] = useState<'de' | 'en'>('de');
  const [ttlHours, setTtlHours] = useState(168);
  const [uploading, setUploading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [drafts, setDrafts] = useState<DetectedArticleDraft[]>([]);
  const [savingIdx, setSavingIdx] = useState<number | null>(null);
  const [savedIndices, setSavedIndices] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setError(null);
    try {
      const added: TempImage[] = [];
      for (const f of Array.from(files)) {
        const uploaded = await uploadTempEbayImage(f, ttlHours);
        added.push(uploaded);
      }
      onTempImagesChange([...added, ...tempImages]);
      setSelectedIds((prev) => [...added.map((a) => a.id), ...prev]);
      setStatusMsg(`Uploaded ${added.length} temporary photo(s).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSplit = async (id: string, cols: number, rows: number) => {
    setError(null);
    try {
      const res = await splitTempEbayImage(id, cols, rows);
      onTempImagesChange([...res.images, ...tempImages]);
      setSelectedIds((prev) => [...res.images.map((i) => i.id), ...prev]);
      setStatusMsg(`Split photo into ${res.images.length} tiles.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Split failed');
    }
  };

  const handleDeleteImage = async (id: string) => {
    setError(null);
    try {
      await deleteTempEbayImage(id);
      onTempImagesChange(tempImages.filter((i) => i.id !== id));
      setSelectedIds((prev) => prev.filter((x) => x !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleRotateImage = async (id: string, degrees: number) => {
    setError(null);
    try {
      const rotated = await rotateTempEbayImage(id, degrees, ttlHours);
      onTempImagesChange(tempImages.map((img) => (img.id === id ? rotated : img)));
      setSelectedIds((prev) => prev.map((x) => (x === id ? rotated.id : x)));
      setStatusMsg(`Rotated photo by ${degrees}°.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rotation failed');
    }
  };

  const handleAnalyze = async () => {
    setAnalyzing(true);
    setError(null);
    setStatusMsg(null);
    try {
      const urls = externalUrls
        .split('\n')
        .map(normalizeCloudImageUrl)
        .filter(Boolean);
      const res = await analyzeEbayPhotos({
        tempImageIds: selectedIds,
        imageUrls: urls,
        hint,
        language,
      });
      setDrafts(res.articles);
      setSavedIndices([]);
      setStatusMsg(`Detected ${res.articles.length} article(s) from photos.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI analysis failed');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSaveDraft = async (draft: DetectedArticleDraft, idx: number) => {
    setSavingIdx(idx);
    setError(null);
    try {
      const selectedPhotos = tempImages.filter((t) => selectedIds.includes(t.id));
      let imageUrls: string[] = [];

      let srcImg = selectedPhotos[draft.sourceImageIndex] ?? selectedPhotos[0];
      if (srcImg) {
        const rotDeg = (((draft.rotationDegrees ?? 0) % 360) + 360) % 360;
        if (rotDeg === 90 || rotDeg === 180 || rotDeg === 270) {
          srcImg = await rotateTempEbayImage(srcImg.id, rotDeg, ttlHours);
        }
        const box = draft.cropBox;
        const isFullFrame =
          !box || (box[0] <= 0.02 && box[1] <= 0.02 && box[2] >= 0.98 && box[3] >= 0.98);
        if (box && !isFullFrame) {
          const cropped = await cropTempEbayImage(srcImg.id, {
            left: box[0],
            top: box[1],
            right: box[2],
            bottom: box[3],
          });
          imageUrls.push(cropped.publicUrl);
          // Attach remaining selected photos too so multi-photo articles never drop extra angles
          for (const p of selectedPhotos) {
            if (p.id !== (selectedPhotos[draft.sourceImageIndex] ?? selectedPhotos[0])?.id && !imageUrls.includes(p.publicUrl)) {
              imageUrls.push(p.publicUrl);
            }
          }
        } else {
          const baseId = (selectedPhotos[draft.sourceImageIndex] ?? selectedPhotos[0])?.id;
          imageUrls = selectedPhotos.map((p) => (p.id === baseId ? srcImg.publicUrl : p.publicUrl));
        }
      }

      const ext = externalUrls
        .split('\n')
        .map(normalizeCloudImageUrl)
        .filter(Boolean);
      for (const u of ext) {
        if (!imageUrls.includes(u)) imageUrls.push(u);
      }

      // Use AI-detected/backend-enriched categoryId when present, else look up via query/title
      let categoryId = draft.categoryId?.trim() || '';
      const catLookupQuery = draft.categoryQuery?.trim() || `${draft.title} ${draft.brand}`.trim();
      if (!categoryId && catLookupQuery) {
        try {
          const cats = await searchEbayCategories(catLookupQuery);
          if (cats.suggestions.length > 0) {
            categoryId = cats.suggestions[0].categoryId;
          }
        } catch {
          // ignore if category lookup fails
        }
      }
      if (!categoryId) {
        categoryId = '99';
      }

      let price = draft.estimatedPrice || 15;
      let startPrice = draft.suggestedStartPrice ?? Math.round((price * 0.5) * 100) / 100;
      if (draft.priceQuery) {
        try {
          const market = await priceCheckEbay({ query: draft.priceQuery, categoryId });
          if (market.median != null) {
            price = market.median;
            startPrice = market.suggestedAuctionStart ?? Math.round((price * 0.5) * 100) / 100;
          }
        } catch {
          // ignore if eBay Browse API not configured
        }
      }

      await createEbayItem({
        sku: draft.sku,
        title: draft.title.slice(0, 80),
        titleEn: draft.titleEn,
        categoryId,
        price,
        startPrice,
        listingFormat: 'Auction',
        quantity: 1,
        condition: draft.condition || 'USED_EXCELLENT',
        conditionDescription: draft.conditionDescription || '',
        brand: draft.brand || '',
        model: draft.model || '',
        aspects: draft.aspects || {},
        description: draft.description || `<p>${draft.title}</p>`,
        images: [],
        imageUrls,
      });

      setSavedIndices((prev) => [...prev, idx]);
      await onItemSaved();
      setStatusMsg(`Saved '${draft.sku}' into catalog.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save detected draft');
    } finally {
      setSavingIdx(null);
    }
  };

  return (
    <div className="space-y-6">
      {error && <ErrorAlert error={error} />}
      {statusMsg && (
        <div
          className="p-3 rounded-xl text-sm font-medium"
          style={{
            background: 'rgba(16,185,129,0.12)',
            border: '1px solid var(--success)',
            color: 'var(--success)',
          }}
        >
          {statusMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <CardSection title="1. Temporary Photo Staging" gradient="from-sky-400 to-indigo-500">
          <div className="space-y-4">
            <div
              className="flex items-center justify-between gap-3 flex-wrap"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}
            >
              <label className="btn-primary px-4 py-2.5 text-sm font-semibold cursor-pointer">
                {uploading ? 'Uploading…' : 'Upload Product Photos (Multi)'}
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => handleFiles(e.target.files)}
                />
              </label>

              <div
                className="flex items-center gap-2 text-xs"
                style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', flexWrap: 'wrap' }}
              >
                <span style={{ color: 'var(--muted)', whiteSpace: 'nowrap' }}>Keep for:</span>
                {options.photoTtlHours.map((hrs) => (
                  <button
                    key={hrs}
                    type="button"
                    onClick={() => setTtlHours(hrs)}
                    className={`op-btn ${ttlHours === hrs ? 'active' : ''}`}
                    style={{ padding: '0.2rem 0.5rem', fontSize: '0.72rem' }}
                  >
                    {hrs <= 24 ? `${hrs}h` : `${hrs / 24}d`}
                  </button>
                ))}
              </div>
            </div>

            {tempImages.length > 0 && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.5rem',
                  fontSize: '0.75rem',
                  color: 'var(--muted)',
                }}
              >
                <span>
                  {selectedIds.length} of {tempImages.length} photo(s) selected
                </span>
                <div style={{ display: 'flex', gap: '0.35rem' }}>
                  <button
                    type="button"
                    onClick={() => setSelectedIds(tempImages.map((t) => t.id))}
                    className="btn-ghost"
                    style={{ padding: '0.2rem 0.55rem', fontSize: '0.72rem' }}
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    className="btn-ghost"
                    style={{ padding: '0.2rem 0.55rem', fontSize: '0.72rem' }}
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}

            {tempImages.length === 0 ? (
              <p className="text-sm" style={{ color: 'var(--muted)' }}>
                Upload photos for temporary public hosting, or paste HTTPS / Google Drive URLs on the right.
              </p>
            ) : (
              <div
                className="grid grid-cols-2 sm:grid-cols-3 gap-3"
                style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(145px, 1fr))', gap: '0.75rem' }}
              >
                {tempImages.map((img, imgIdx) => {
                  const isSel = selectedIds.includes(img.id);
                  return (
                    <div
                      key={img.id}
                      className="rounded-xl p-2 space-y-2 border"
                      style={{
                        borderColor: isSel ? 'var(--accent)' : 'var(--card-border)',
                        background: 'var(--input-bg)',
                        borderRadius: '0.75rem',
                        padding: '0.5rem',
                      }}
                    >
                      <div style={{ position: 'relative' }}>
                        <img
                          src={img.publicUrl}
                          alt={img.filename}
                          onClick={() => toggleSelect(img.id)}
                          className="w-full h-24 object-cover rounded-lg cursor-pointer"
                          style={{ width: '100%', height: '6rem', objectFit: 'cover', borderRadius: '0.5rem', cursor: 'pointer', display: 'block' }}
                        />
                        <button
                          type="button"
                          aria-label={`Maximize ${img.filename}`}
                          onClick={() => setLightboxIdx(imgIdx)}
                          style={{
                            position: 'absolute',
                            top: 4,
                            right: 4,
                            padding: '0.1rem 0.35rem',
                            borderRadius: '0.35rem',
                            background: 'rgba(15,23,42,0.78)',
                            color: '#ffffff',
                            border: 'none',
                            fontSize: '0.7rem',
                            cursor: 'pointer',
                          }}
                        >
                          ⤢
                        </button>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <label className="flex items-center gap-1 cursor-pointer truncate">
                          <input
                            type="checkbox"
                            checked={isSel}
                            onChange={() => toggleSelect(img.id)}
                          />
                          <span className="truncate">{img.filename}</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => handleDeleteImage(img.id)}
                          className="remove-btn"
                          aria-label={`Delete ${img.filename}`}
                        >
                          ✖
                        </button>
                      </div>
                      <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          aria-label={`Rotate ${img.filename} left`}
                          onClick={() => handleRotateImage(img.id, 270)}
                          className="op-btn text-[10px]"
                          style={{ padding: '0.15rem 0.35rem' }}
                        >
                          ↺ 90°
                        </button>
                        <button
                          type="button"
                          aria-label={`Rotate ${img.filename} right`}
                          onClick={() => handleRotateImage(img.id, 90)}
                          className="op-btn text-[10px]"
                          style={{ padding: '0.15rem 0.35rem' }}
                        >
                          ↻ 90°
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSplit(img.id, 2, 1)}
                          className="op-btn text-[10px] flex-1"
                        >
                          Split 2×1
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSplit(img.id, 2, 2)}
                          className="op-btn text-[10px] flex-1"
                        >
                          Split 2×2
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </CardSection>

        <CardSection title="2. AI Vision Detection & Drafting" gradient="from-indigo-500 to-purple-600">
          <div className="space-y-4">
            <div>
              <label htmlFor="ai-ext-urls" className="block text-sm font-medium mb-1">
                Optional External HTTPS / Google Drive / Cloud Image URLs (auto-normalized)
              </label>
              <textarea
                id="ai-ext-urls"
                rows={2}
                value={externalUrls}
                onChange={(e) => setExternalUrls(e.target.value)}
                onBlur={() =>
                  setExternalUrls((prev) =>
                    prev
                      .split('\n')
                      .map(normalizeCloudImageUrl)
                      .filter(Boolean)
                      .join('\n')
                  )
                }
                placeholder="Paste https://drive.google.com/file/d/.../view, Dropbox, ImgBB, or lh3.googleusercontent.com/d/... links"
                className="form-input w-full p-2.5 text-xs font-mono"
              />
              {tempImages.some((t) => isLocalhostImageUrl(t.publicUrl)) && (
                <p className="text-xs mt-1.5" style={{ color: '#fbbf24' }}>
                  ⚠ Temporary uploads currently use a local URL. Set an ImgBB API Key or Public
                  Base URL in <strong>Settings &amp; Keys</strong>, or paste Google Drive / cloud
                  links above for live eBay CSV/API uploads.
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label htmlFor="ai-hint" className="block text-sm font-medium mb-1">
                  Seller Hint (optional)
                </label>
                <input
                  id="ai-hint"
                  type="text"
                  value={hint}
                  onChange={(e) => setHint(e.target.value)}
                  placeholder="e.g. 2 laptop RAM sticks, tested working"
                  className="form-input h-11 w-full"
                />
              </div>
              <div>
                <span className="block text-sm font-medium mb-1">
                  Listing Language
                </span>
                <div
                  role="group"
                  aria-label="Listing Language"
                  style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', paddingTop: '0.25rem' }}
                >
                  <button
                    type="button"
                    onClick={() => setLanguage('de')}
                    className={`op-btn ${language === 'de' ? 'active' : ''}`}
                    style={{ padding: '0.45rem 0.75rem', fontSize: '0.8rem' }}
                  >
                    Deutsch (eBay.de)
                  </button>
                  <button
                    type="button"
                    onClick={() => setLanguage('en')}
                    className={`op-btn ${language === 'en' ? 'active' : ''}`}
                    style={{ padding: '0.45rem 0.75rem', fontSize: '0.8rem' }}
                  >
                    English
                  </button>
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={analyzing || (selectedIds.length === 0 && !externalUrls.trim())}
              onClick={handleAnalyze}
              className="btn-primary w-full h-12 text-sm font-semibold"
            >
              {analyzing ? 'Analyzing photos with Vision LLM…' : 'Detect Articles & Draft Listings'}
            </button>
          </div>
        </CardSection>
      </div>

      {drafts.length > 0 && (
        <CardSection title="3. Detected Article Preview Cards" gradient="from-emerald-500 to-teal-600">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {drafts.map((d, idx) => {
              const saved = savedIndices.includes(idx);
              return (
                <div
                  key={`${d.sku}-${idx}`}
                  className="card space-y-3"
                  data-testid={`ai-draft-${idx}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono" style={{ color: 'var(--muted)' }}>
                      {d.sku}
                    </span>
                    <span className="text-xs font-bold" style={{ color: 'var(--accent)' }}>
                      Est. €{d.estimatedPrice.toFixed(2)}
                    </span>
                  </div>
                  <h3 className="text-base font-bold" style={{ color: 'var(--fg)' }}>
                    {d.title}
                  </h3>
                  <p className="text-xs" style={{ color: 'var(--muted)' }}>
                    {d.brand} {d.model} · {d.condition}
                    {d.categoryId ? ` · Cat #${d.categoryId}${d.categoryName ? ` (${d.categoryName})` : ''}` : ''}
                    {(d.rotationDegrees ?? 0) !== 0 ? ` · Auto-rotate ${d.rotationDegrees}°` : ''}
                    {d.cropBox ? ` · Crop [${d.cropBox.map((n) => n.toFixed(2)).join(', ')}]` : ''}
                  </p>
                  <div
                    className="p-2.5 rounded-lg text-xs max-h-28 overflow-y-auto"
                    style={{ background: 'var(--input-bg)', color: 'var(--fg)' }}
                    dangerouslySetInnerHTML={{
                      __html: sanitizeListingHtml(d.description),
                    }}
                  />
                  <button
                    type="button"
                    disabled={saved || savingIdx === idx}
                    onClick={() => handleSaveDraft(d, idx)}
                    className={saved ? 'btn-success w-full py-2 text-xs' : 'btn-primary w-full py-2 text-xs'}
                  >
                    {saved ? 'Saved to Catalog ✓' : savingIdx === idx ? 'Saving…' : 'Save Article to Catalog'}
                  </button>
                </div>
              );
            })}
          </div>
        </CardSection>
      )}
      {lightboxIdx !== null && tempImages.length > 0 && (
        <ImageLightboxModal
          images={tempImages.map((t) => t.publicUrl)}
          initialIndex={lightboxIdx}
          title={tempImages[lightboxIdx]?.filename ?? 'Uploaded photo'}
          onClose={() => setLightboxIdx(null)}
          onReplaceImage={async (idx, newUrl) => {
            onTempImagesChange(
              tempImages.map((img, i) => (i === idx ? { ...img, publicUrl: newUrl } : img))
            );
            await onItemSaved();
          }}
        />
      )}
    </div>
  );
};

export default AiPhotoIntake;
