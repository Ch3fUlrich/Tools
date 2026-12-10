'use client';

import React, { useState } from 'react';
import { DEFAULT_EBAY_OPTIONS } from '@/lib/ebayOptions';
import type {
  EbayItem,
  EbayOptionsCatalogue,
  EbaySellerSettings,
  ListingFormat,
  ValidationIssue,
} from '@/lib/types/ebay';
import { TrashDeleteButton, VerifyCheckboxButton } from './ListingActionButtons';
import ShippingPicker from './ShippingPicker';

interface ListingTableViewProps {
  items: EbayItem[];
  issuesBySku: Record<string, ValidationIssue[]>;
  settings?: EbaySellerSettings | null;
  options?: EbayOptionsCatalogue;
  onQuickSave: (item: EbayItem) => Promise<void>;
  onEdit: (item: EbayItem) => void;
  onDelete: (sku: string) => void;
  onToggleVerify?: (item: EbayItem) => void;
  onMaximizeImage?: (item: EbayItem, index: number) => void;
}

export const ListingTableView: React.FC<ListingTableViewProps> = ({
  items,
  issuesBySku,
  settings,
  options = DEFAULT_EBAY_OPTIONS,
  onQuickSave,
  onEdit,
  onDelete,
  onToggleVerify,
  onMaximizeImage,
}) => {
  const [drafts, setDrafts] = useState<Record<string, EbayItem>>({});
  const [savingSku, setSavingSku] = useState<string | null>(null);

  const getDraft = (item: EbayItem): EbayItem => drafts[item.sku] ?? item;

  const updateField = <K extends keyof EbayItem>(
    item: EbayItem,
    key: K,
    value: EbayItem[K]
  ) => {
    setDrafts((prev) => ({
      ...prev,
      [item.sku]: { ...getDraft(item), [key]: value },
    }));
  };

  const handleSave = async (item: EbayItem) => {
    const draft = drafts[item.sku];
    if (!draft) return;
    setSavingSku(item.sku);
    try {
      await onQuickSave(draft);
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[item.sku];
        return next;
      });
    } finally {
      setSavingSku(null);
    }
  };

  return (
    <div className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--card-border)' }}>
      <table className="w-full text-left text-sm border-collapse">
        <thead>
          <tr
            style={{
              background: 'var(--input-bg)',
              color: 'var(--muted)',
              borderBottom: '1px solid var(--card-border)',
            }}
          >
            <th className="p-3 font-semibold">Photo</th>
            <th className="p-3 font-semibold">SKU / Title</th>
            <th className="p-3 font-semibold">Category</th>
            <th className="p-3 font-semibold">Format</th>
            <th className="p-3 font-semibold">Price</th>
            <th className="p-3 font-semibold">Start</th>
            <th className="p-3 font-semibold">Shipping</th>
            <th className="p-3 font-semibold">Status</th>
            <th className="p-3 font-semibold">Actions</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const d = getDraft(item);
            const dirty = Boolean(drafts[item.sku]);
            const errCount = (issuesBySku[item.sku] ?? []).filter(
              (i) => i.level === 'ERROR'
            ).length;

            return (
              <tr
                key={item.sku}
                className="border-b"
                data-verified={item.verified ? 'true' : 'false'}
                style={{
                  borderColor: 'var(--card-border)',
                  ...(item.verified
                    ? {
                        boxShadow: 'inset 4px 0 0 var(--success)',
                        background: 'rgba(16, 185, 129, 0.06)',
                      }
                    : {}),
                }}
              >
                <td className="p-2.5" style={{ padding: '0.625rem', width: 64, minWidth: 64 }}>
                  {d.imageUrls[0] ? (
                    <img
                      src={d.imageUrls[0]}
                      alt={d.title}
                      width={48}
                      height={48}
                      onClick={onMaximizeImage ? () => onMaximizeImage(d, 0) : undefined}
                      className="w-12 h-12 rounded-lg object-cover border"
                      style={{
                        width: 48,
                        height: 48,
                        minWidth: 48,
                        objectFit: 'cover',
                        borderRadius: '0.5rem',
                        border: '1px solid var(--card-border)',
                        display: 'block',
                        cursor: onMaximizeImage ? 'zoom-in' : 'default',
                      }}
                    />
                  ) : (
                    <span className="text-xl">📷</span>
                  )}
                </td>
                <td className="p-2.5 min-w-[220px]" style={{ padding: '0.625rem', minWidth: 220 }}>
                  <div className="text-xs font-mono mb-1" style={{ color: 'var(--muted)' }}>
                    {item.sku}
                  </div>
                  <input
                    type="text"
                    aria-label={`Title for ${item.sku}`}
                    value={d.title}
                    maxLength={80}
                    onChange={(e) => updateField(item, 'title', e.target.value)}
                    className="form-input form-input--compact w-full"
                  />
                </td>
                <td className="p-2.5 w-28" style={{ padding: '0.625rem', width: 105, minWidth: 96 }}>
                  <input
                    type="text"
                    aria-label={`Category for ${item.sku}`}
                    value={d.categoryId}
                    onChange={(e) => updateField(item, 'categoryId', e.target.value)}
                    className="form-input form-input--compact w-full"
                    style={{ minWidth: 80 }}
                  />
                </td>
                <td className="p-2.5 w-32" style={{ padding: '0.625rem', whiteSpace: 'nowrap' }}>
                  <div
                    role="group"
                    aria-label={`Format for ${item.sku}`}
                    style={{ display: 'inline-flex', gap: '0.25rem' }}
                  >
                    {options.listingFormats.map((fmt) => (
                      <button
                        key={fmt.value}
                        type="button"
                        onClick={() => updateField(item, 'listingFormat', fmt.value as ListingFormat)}
                        className={`op-btn ${d.listingFormat === fmt.value ? 'active' : ''}`}
                        style={{ padding: '0.2rem 0.45rem', fontSize: '0.7rem' }}
                      >
                        {fmt.value === 'Auction' ? 'Auction' : 'Fixed'}
                      </button>
                    ))}
                  </div>
                </td>
                <td className="p-2.5 w-24" style={{ padding: '0.625rem', width: 96, minWidth: 88 }}>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    aria-label={`Price for ${item.sku}`}
                    value={d.price}
                    onChange={(e) =>
                      updateField(item, 'price', parseFloat(e.target.value) || 0)
                    }
                    className="form-input form-input--compact w-full"
                    style={{ minWidth: 74 }}
                  />
                </td>
                <td className="p-2.5 w-24" style={{ padding: '0.625rem', width: 96, minWidth: 88 }}>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    aria-label={`Start price for ${item.sku}`}
                    value={d.startPrice ?? ''}
                    onChange={(e) =>
                      updateField(
                        item,
                        'startPrice',
                        e.target.value === '' ? null : parseFloat(e.target.value) || 0
                      )
                    }
                    className="form-input form-input--compact w-full"
                    style={{ minWidth: 74 }}
                  />
                </td>
                <td className="p-2.5" style={{ padding: '0.625rem', whiteSpace: 'nowrap' }}>
                  <ShippingPicker
                    shippingService={d.shippingService}
                    shippingCost={d.shippingCost}
                    defaultService={settings?.shippingService ?? 'DE_DHLPaket'}
                    defaultCost={settings?.shippingCost ?? 5.49}
                    options={options}
                    compact
                    ariaLabel={`Shipping option for ${item.sku}`}
                    onSelect={(svc, cost) =>
                      void onQuickSave({ ...d, shippingService: svc, shippingCost: cost })
                    }
                  />
                </td>
                <td className="p-2.5 text-xs" style={{ padding: '0.625rem', whiteSpace: 'nowrap' }}>
                  <div className="font-semibold" style={{ color: 'var(--fg)' }}>
                    {item.listingStatus}
                  </div>
                  {errCount > 0 && (
                    <div style={{ color: 'var(--error)' }}>{errCount} error(s)</div>
                  )}
                </td>
                <td className="p-2.5" style={{ padding: '0.625rem', whiteSpace: 'nowrap' }}>
                  <div
                    className="flex items-center gap-1.5"
                    style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}
                  >
                    {dirty && (
                      <button
                        type="button"
                        disabled={savingSku === item.sku}
                        onClick={() => handleSave(item)}
                        className="btn-success py-1 px-2.5 text-xs"
                      >
                        {savingSku === item.sku ? 'Saving…' : 'Save'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onEdit(item)}
                      className="btn-ghost py-1 px-2.5 text-xs"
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
                      ariaLabel={`Remove ${item.sku}`}
                      onDelete={() => onDelete(item.sku)}
                      compact
                    />
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

export default ListingTableView;
