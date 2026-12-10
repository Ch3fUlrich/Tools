'use client';

import React from 'react';
import { TrashDeleteButton, VerifyCheckboxButton } from './ListingActionButtons';
import ShippingPicker from './ShippingPicker';
import type {
  EbayItem,
  EbayOptionsCatalogue,
  EbaySellerSettings,
  ValidationIssue,
} from '@/lib/types/ebay';

interface ListingGridViewProps {
  items: EbayItem[];
  issuesBySku: Record<string, ValidationIssue[]>;
  settings?: EbaySellerSettings | null;
  options: EbayOptionsCatalogue;
  onEdit: (item: EbayItem) => void;
  onDelete: (sku: string) => void;
  onUpdateShipping: (item: EbayItem, service: string | null, cost: number | null) => Promise<void>;
  onToggleVerify?: (item: EbayItem) => void;
  onMaximizeImage?: (item: EbayItem, index: number) => void;
}

export const ListingGridView: React.FC<ListingGridViewProps> = ({
  items,
  issuesBySku,
  settings,
  options,
  onEdit,
  onDelete,
  onUpdateShipping,
  onToggleVerify,
  onMaximizeImage,
}) => {
  const symbol = options.currencySymbol || '€';
  const defaultService = settings?.shippingService ?? 'DE_DHLPaket';
  const defaultCost = settings?.shippingCost ?? 5.49;

  return (
    <div
      data-testid="listing-compact-grid"
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(225px, 1fr))',
        gap: '0.875rem',
      }}
    >
      {items.map((item) => {
        const issues = issuesBySku[item.sku] ?? [];
        const errCount = issues.filter((i) => i.level === 'ERROR').length;
        const isAuction = item.listingFormat === 'Auction';
        const displayPrice =
          isAuction && item.startPrice != null ? item.startPrice : item.price;

        return (
          <article
            key={item.sku}
            className="card"
            data-testid={`grid-card-${item.sku}`}
            data-verified={item.verified ? 'true' : 'false'}
            style={{
              padding: '0.75rem',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: '0.6rem',
              overflow: 'visible',
              ...(item.verified
                ? {
                    border: '2px solid var(--success)',
                    boxShadow: '0 0 0 1px rgba(16, 185, 129, 0.35)',
                  }
                : {}),
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div
                style={{
                  position: 'relative',
                  width: '100%',
                  height: '8.5rem',
                  borderRadius: '0.6rem',
                  overflow: 'hidden',
                  border: '1px solid var(--card-border)',
                  background: 'rgba(15, 23, 42, 0.35)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {item.imageUrls[0] ? (
                  <img
                    src={item.imageUrls[0]}
                    alt={item.title}
                    onClick={onMaximizeImage ? () => onMaximizeImage(item, 0) : undefined}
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
                  <span style={{ fontSize: '1.5rem', color: 'var(--muted)' }}>📷</span>
                )}

                <span
                  style={{
                    position: 'absolute',
                    top: '0.35rem',
                    left: '0.35rem',
                    padding: '0.1rem 0.45rem',
                    borderRadius: '9999px',
                    fontSize: '0.68rem',
                    fontWeight: 600,
                    background:
                      item.listingStatus === 'listed'
                        ? 'var(--success)'
                        : item.listingStatus === 'failed'
                          ? 'var(--error)'
                          : 'var(--bg-secondary)',
                    color: item.listingStatus === 'pending' ? 'var(--fg)' : '#ffffff',
                    border: '1px solid var(--card-border)',
                  }}
                >
                  {item.listingStatus}
                </span>

                {item.imageUrls.length > 0 && (
                  <div
                    style={{
                      position: 'absolute',
                      top: '0.35rem',
                      right: '0.35rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.2rem',
                    }}
                  >
                    <span
                      style={{
                        padding: '0.1rem 0.45rem',
                        borderRadius: '9999px',
                        fontSize: '0.68rem',
                        fontWeight: 600,
                        background: 'var(--bg-secondary)',
                        color: 'var(--fg)',
                        border: '1px solid var(--card-border)',
                      }}
                    >
                      {item.imageUrls.length} 📷
                    </span>
                    {onMaximizeImage && (
                      <button
                        type="button"
                        aria-label={`Maximize image for ${item.sku}`}
                        onClick={() => onMaximizeImage(item, 0)}
                        style={{
                          padding: '0.1rem 0.35rem',
                          borderRadius: '9999px',
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          background: 'var(--bg-secondary)',
                          color: 'var(--fg)',
                          border: '1px solid var(--card-border)',
                          cursor: 'pointer',
                        }}
                      >
                        ⤢
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.35rem',
                  fontSize: '0.68rem',
                }}
              >
                <span
                  className="font-mono"
                  style={{
                    color: 'var(--muted)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {item.sku}
                </span>
                {errCount > 0 && (
                  <span style={{ color: 'var(--error)', fontWeight: 700 }}>{errCount} err</span>
                )}
              </div>

              <h3
                style={{
                  fontSize: '0.84rem',
                  fontWeight: 700,
                  color: 'var(--fg)',
                  lineHeight: 1.3,
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                  margin: 0,
                  minHeight: '2.2rem',
                }}
              >
                {item.title}
              </h3>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.35rem',
                }}
              >
                <span style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--accent)' }}>
                  {symbol}
                  {displayPrice.toFixed(2)}
                </span>
                <span style={{ fontSize: '0.7rem', color: 'var(--muted)' }}>
                  {isAuction ? `Bid (est ${symbol}${item.price.toFixed(0)})` : 'Fixed'}
                </span>
              </div>

              <ShippingPicker
                shippingService={item.shippingService}
                shippingCost={item.shippingCost}
                defaultService={defaultService}
                defaultCost={defaultCost}
                options={options}
                compact
                ariaLabel={`Shipping option for ${item.sku}`}
                onSelect={(svc, cost) => onUpdateShipping(item, svc, cost)}
              />
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                paddingTop: '0.45rem',
                borderTop: '1px solid var(--card-border)',
              }}
            >
              <button
                type="button"
                onClick={() => onEdit(item)}
                className="btn-ghost"
                style={{ flex: 1, padding: '0.35rem 0.5rem', fontSize: '0.75rem', fontWeight: 600 }}
              >
                Edit
              </button>
              {onToggleVerify && (
                <VerifyCheckboxButton
                  sku={item.sku}
                  verified={Boolean(item.verified)}
                  onToggle={() => onToggleVerify(item)}
                  compact
                />
              )}
              <TrashDeleteButton
                ariaLabel={`Delete ${item.sku}`}
                onDelete={() => onDelete(item.sku)}
                compact
              />
            </div>
          </article>
        );
      })}
    </div>
  );
};

export default ListingGridView;
