'use client';

import React, { useState } from 'react';
import { DEFAULT_EBAY_OPTIONS } from '@/lib/ebayOptions';
import { sanitizeListingHtml } from '@/lib/sanitizeHtml';
import type {
  EbayItem,
  EbayOptionsCatalogue,
  EbaySellerSettings,
  ValidationIssue,
} from '@/lib/types/ebay';
import { TrashDeleteButton, VerifyCheckboxButton } from './ListingActionButtons';
import ShippingPicker from './ShippingPicker';

interface ListingPreviewCardProps {
  item: EbayItem;
  issues: ValidationIssue[];
  settings?: EbaySellerSettings | null;
  options?: EbayOptionsCatalogue;
  onEdit: (item: EbayItem) => void;
  onDelete: (sku: string) => void;
  onPublishOne?: (sku: string) => void;
  onUpdateShipping?: (item: EbayItem, service: string | null, cost: number | null) => Promise<void>;
  onToggleVerify?: (item: EbayItem) => void;
  onMaximizeImage?: (item: EbayItem, index: number) => void;
  publishing?: boolean;
}

export const ListingPreviewCard: React.FC<ListingPreviewCardProps> = ({
  item,
  issues,
  settings,
  options = DEFAULT_EBAY_OPTIONS,
  onEdit,
  onDelete,
  onPublishOne,
  onUpdateShipping,
  onToggleVerify,
  onMaximizeImage,
  publishing = false,
}) => {
  const [imgIdx, setImgIdx] = useState(0);
  const [showDesc, setShowDesc] = useState(false);

  const images = item.imageUrls.length > 0 ? item.imageUrls : [];
  const safeIdx = images.length > 0 ? imgIdx % images.length : 0;
  const activeUrl = images[safeIdx] ?? '';

  const errors = issues.filter((i) => i.level === 'ERROR');
  const warnings = issues.filter((i) => i.level === 'WARNING');
  const currency = settings?.marketplaceId?.endsWith('_DE') === false ? 'USD' : 'EUR';
  const currencySymbol = currency === 'EUR' ? '€' : '$';
  const isAuction = item.listingFormat === 'Auction';
  const displayPrice = isAuction && item.startPrice != null ? item.startPrice : item.price;

  return (
    <article
      className="card flex flex-col justify-between gap-4 transition-all duration-200 hover:-translate-y-0.5"
      style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        gap: '0.875rem',
        overflow: 'visible',
        ...(item.verified
          ? {
              border: '2px solid var(--success)',
              boxShadow: '0 0 0 1px rgba(16, 185, 129, 0.35), 0 8px 24px rgba(16, 185, 129, 0.14)',
            }
          : {}),
      }}
      data-testid={`preview-card-${item.sku}`}
      data-verified={item.verified ? 'true' : 'false'}
    >
      {/* Image Viewer with Carousel */}
      <div className="space-y-3" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <div
          className="relative w-full overflow-hidden rounded-xl border"
          style={{
            position: 'relative',
            width: '100%',
            height: '13.5rem',
            overflow: 'hidden',
            borderRadius: '0.75rem',
            border: '1px solid var(--card-border)',
            background: 'rgba(15, 23, 42, 0.35)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {activeUrl ? (
            <img
              src={activeUrl}
              alt={item.title}
              onClick={onMaximizeImage ? () => onMaximizeImage(item, safeIdx) : undefined}
              className="w-full h-full object-contain"
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'contain',
                display: 'block',
                cursor: onMaximizeImage ? 'zoom-in' : 'default',
              }}
              loading="lazy"
            />
          ) : (
            <div
              className="w-full h-full flex flex-col items-center justify-center text-sm"
              style={{
                color: 'var(--muted)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <span className="text-3xl mb-1">📷</span>
              <span>No image URL</span>
            </div>
          )}

          {/* Top-left Status Badge */}
          <span
            className="absolute top-2 left-2 px-2.5 py-1 rounded-full text-xs font-semibold shadow-sm"
            style={{
              position: 'absolute',
              top: '0.5rem',
              left: '0.5rem',
              padding: '0.2rem 0.6rem',
              borderRadius: '9999px',
              fontSize: '0.75rem',
              fontWeight: 600,
              background:
                item.listingStatus === 'listed'
                  ? 'var(--success)'
                  : item.listingStatus === 'failed'
                    ? 'var(--error)'
                    : 'var(--bg-secondary)',
              color:
                item.listingStatus === 'pending' ? 'var(--fg)' : '#ffffff',
              border: '1px solid var(--card-border)',
            }}
          >
            {item.listingStatus === 'listed'
              ? `Listed${item.ebayItemId ? ` #${item.ebayItemId}` : ''}`
              : item.listingStatus === 'failed'
                ? 'Failed'
                : 'Pending'}
          </span>

          {/* Top-right Image Counter & Controls */}
          {images.length > 0 && (
            <div
              className="absolute top-2 right-2 flex items-center gap-1"
              style={{
                position: 'absolute',
                top: '0.5rem',
                right: '0.5rem',
                display: 'flex',
                alignItems: 'center',
                gap: '0.25rem',
              }}
            >
              {images.length > 1 && (
                <button
                  type="button"
                  aria-label={`Previous image for ${item.sku}`}
                  onClick={() => setImgIdx((prev) => (prev - 1 + images.length) % images.length)}
                  className="px-2 py-0.5 rounded-full text-xs font-bold cursor-pointer"
                  style={{
                    background: 'var(--bg-secondary)',
                    color: 'var(--fg)',
                    border: '1px solid var(--card-border)',
                    padding: '0.15rem 0.5rem',
                    borderRadius: '9999px',
                    cursor: 'pointer',
                  }}
                >
                  ‹
                </button>
              )}
              <span
                className="px-2 py-0.5 rounded-full text-xs font-medium"
                style={{
                  background: 'var(--bg-secondary)',
                  color: 'var(--fg)',
                  border: '1px solid var(--card-border)',
                  padding: '0.15rem 0.5rem',
                  borderRadius: '9999px',
                  fontSize: '0.75rem',
                }}
              >
                {safeIdx + 1}/{images.length}
              </span>
              {images.length > 1 && (
                <button
                  type="button"
                  aria-label={`Next image for ${item.sku}`}
                  onClick={() => setImgIdx((prev) => (prev + 1) % images.length)}
                  className="px-2 py-0.5 rounded-full text-xs font-bold cursor-pointer"
                  style={{
                    background: 'var(--bg-secondary)',
                    color: 'var(--fg)',
                    border: '1px solid var(--card-border)',
                    padding: '0.15rem 0.5rem',
                    borderRadius: '9999px',
                    cursor: 'pointer',
                  }}
                >
                  ›
                </button>
              )}
              {onMaximizeImage && (
                <button
                  type="button"
                  aria-label={`Maximize image for ${item.sku}`}
                  title="Maximize / Rotate / Crop"
                  onClick={() => onMaximizeImage(item, safeIdx)}
                  className="px-2 py-0.5 rounded-full text-xs font-bold cursor-pointer"
                  style={{
                    background: 'var(--bg-secondary)',
                    color: 'var(--fg)',
                    border: '1px solid var(--card-border)',
                    padding: '0.15rem 0.45rem',
                    borderRadius: '9999px',
                    cursor: 'pointer',
                  }}
                >
                  ⤢
                </button>
              )}
            </div>
          )}
        </div>

        {/* SKU + Validation Pill */}
        <div
          className="flex items-center justify-between gap-2 flex-wrap"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}
        >
          <span
            className="text-xs font-mono px-2 py-0.5 rounded-md"
            style={{
              background: 'var(--input-bg)',
              color: 'var(--muted)',
              padding: '0.15rem 0.5rem',
              borderRadius: '0.375rem',
              fontSize: '0.75rem',
            }}
          >
            {item.sku}
          </span>
          {errors.length > 0 ? (
            <span
              className="text-xs font-semibold px-2 py-0.5 rounded-full"
              style={{
                background: 'rgba(239,68,68,0.15)',
                color: 'var(--error)',
                padding: '0.15rem 0.55rem',
                borderRadius: '9999px',
                fontSize: '0.75rem',
                fontWeight: 600,
              }}
            >
              {errors.length} error{errors.length > 1 ? 's' : ''}
            </span>
          ) : warnings.length > 0 ? (
            <span
              className="text-xs font-semibold px-2 py-0.5 rounded-full"
              style={{
                background: 'rgba(245,158,11,0.15)',
                color: 'var(--warning)',
                padding: '0.15rem 0.55rem',
                borderRadius: '9999px',
                fontSize: '0.75rem',
                fontWeight: 600,
              }}
            >
              {warnings.length} warning{warnings.length > 1 ? 's' : ''}
            </span>
          ) : (
            <span
              className="text-xs font-semibold px-2 py-0.5 rounded-full"
              style={{
                background: 'rgba(16,185,129,0.15)',
                color: 'var(--success)',
                padding: '0.15rem 0.55rem',
                borderRadius: '9999px',
                fontSize: '0.75rem',
                fontWeight: 600,
              }}
            >
              Valid
            </span>
          )}
        </div>

        {/* Title & Category */}
        <div>
          <h3 className="text-base font-bold leading-snug line-clamp-2" style={{ color: 'var(--fg)' }}>
            {item.title}
          </h3>
          <p className="text-xs mt-1" style={{ color: 'var(--muted)' }}>
            Cat #{item.categoryId} · {item.condition} · Qty {item.quantity}
          </p>
        </div>

        {/* Price & Connected Settings Strip */}
        <div
          className="rounded-xl p-3 flex items-center justify-between gap-2"
          style={{
            background: 'var(--input-bg)',
            border: '1px solid var(--card-border)',
            borderRadius: '0.75rem',
            padding: '0.75rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.75rem',
          }}
        >
          <div>
            <div className="text-lg font-bold" style={{ color: 'var(--accent)' }}>
              {currencySymbol}
              {displayPrice.toFixed(2)}
            </div>
            <div className="text-xs" style={{ color: 'var(--muted)' }}>
              {isAuction
                ? `Auction start (Est. ${currencySymbol}${item.price.toFixed(2)})`
                : 'Buy It Now (GTC)'}
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.25rem' }}>
            {onUpdateShipping ? (
              <ShippingPicker
                shippingService={item.shippingService}
                shippingCost={item.shippingCost}
                defaultService={settings?.shippingService ?? 'DE_DHLPaket'}
                defaultCost={settings?.shippingCost ?? 5.49}
                options={options}
                compact
                ariaLabel={`Shipping option for ${item.sku}`}
                onSelect={(svc, cost) => void onUpdateShipping(item, svc, cost)}
              />
            ) : (
              settings && (
                <div className="text-right text-xs" style={{ color: 'var(--muted)' }}>
                  <div>{item.shippingService || settings.shippingService}</div>
                  <div>
                    +{currencySymbol}
                    {(item.shippingCost ?? settings.shippingCost).toFixed(2)}
                  </div>
                </div>
              )
            )}
            {settings?.itemLocation && (
              <div className="text-right text-xs" style={{ color: 'var(--muted)' }}>
                📍 {settings.itemLocation}
              </div>
            )}
          </div>
        </div>

        {/* Aspect Pills */}
        {Object.keys(item.aspects).length > 0 && (
          <div className="flex flex-wrap gap-1.5" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.375rem' }}>
            {Object.entries(item.aspects)
              .slice(0, 5)
              .map(([k, vals]) => (
                <span
                  key={k}
                  className="text-xs px-2 py-0.5 rounded-md"
                  style={{
                    background: 'var(--input-bg)',
                    color: 'var(--fg-secondary)',
                    border: '1px solid var(--card-border)',
                    padding: '0.15rem 0.5rem',
                    borderRadius: '0.375rem',
                    fontSize: '0.75rem',
                  }}
                >
                  <strong>{k}:</strong> {vals.join(', ')}
                </span>
              ))}
          </div>
        )}

        {/* Inline Validation Issues */}
        {issues.length > 0 && (
          <ul className="space-y-1 text-xs">
            {issues.slice(0, 3).map((iss, i) => (
              <li
                key={`${iss.sku}-${i}`}
                style={{
                  color: iss.level === 'ERROR' ? 'var(--error)' : 'var(--warning)',
                }}
              >
                [{iss.level}] {iss.message}
              </li>
            ))}
          </ul>
        )}

        {/* Toggleable Sanitized Description Preview */}
        {item.description && (
          <div>
            <button
              type="button"
              onClick={() => setShowDesc((s) => !s)}
              className="text-xs font-medium underline cursor-pointer bg-transparent border-0 p-0"
              style={{ color: 'var(--accent)' }}
            >
              {showDesc ? 'Hide description preview' : 'Preview description'}
            </button>
            {showDesc && (
              <div
                className="mt-2 p-2.5 rounded-lg text-xs prose-sm max-h-36 overflow-y-auto"
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--card-border)',
                  color: 'var(--fg)',
                }}
                dangerouslySetInnerHTML={{
                  __html: sanitizeListingHtml(item.description),
                }}
              />
            )}
          </div>
        )}
      </div>

      {/* Card Actions */}
      <div
        className="flex items-center gap-2 pt-2 border-t"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          paddingTop: '0.625rem',
          borderTop: '1px solid var(--card-border)',
        }}
      >
        <button
          type="button"
          onClick={() => onEdit(item)}
          className="btn-ghost flex-1 py-2 text-xs font-semibold"
          style={{ flex: 1 }}
        >
          Edit &amp; Preview
        </button>
        {settings?.canPublish && item.listingStatus !== 'listed' && onPublishOne && (
          <button
            type="button"
            disabled={publishing || errors.length > 0}
            onClick={() => onPublishOne(item.sku)}
            className="btn-primary py-2 px-3 text-xs font-semibold"
          >
            Publish
          </button>
        )}
        {onToggleVerify && (
          <VerifyCheckboxButton
            sku={item.sku}
            verified={Boolean(item.verified)}
            onToggle={() => onToggleVerify(item)}
          />
        )}
        <TrashDeleteButton
          ariaLabel={`Delete ${item.sku}`}
          onDelete={() => onDelete(item.sku)}
        />
      </div>
    </article>
  );
};

export default ListingPreviewCard;
