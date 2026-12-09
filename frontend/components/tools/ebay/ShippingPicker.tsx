/* global HTMLButtonElement, HTMLDivElement, KeyboardEvent, MouseEvent, Node */
'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { EbayOptionsCatalogue, ShippingPreset } from '@/lib/types/ebay';

interface ShippingPickerProps {
  shippingService?: string | null;
  shippingCost?: number | null;
  defaultService: string;
  defaultCost: number;
  options: EbayOptionsCatalogue;
  onSelect: (service: string | null, cost: number | null) => void;
  ariaLabel?: string;
  compact?: boolean;
}

export const ShippingPicker: React.FC<ShippingPickerProps> = ({
  shippingService,
  shippingCost,
  defaultService,
  defaultCost,
  options,
  onSelect,
  ariaLabel = 'Choose shipping option',
  compact = false,
}) => {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const el = triggerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
      const left = Math.max(8, Math.min(rect.left, vw - 292));
      const top = rect.bottom + 6 + 320 > vh && rect.top > 330 ? rect.top - 326 : rect.bottom + 6;
      setMenuPos({ top: Math.max(8, top), left });
    };
    updatePosition();
    const handleMouse = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleMouse);
    window.addEventListener('keydown', handleKey);
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      document.removeEventListener('mousedown', handleMouse);
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [open]);

  const activeService = shippingService || defaultService;
  const activeCost = shippingCost != null ? shippingCost : defaultCost;
  const isCustom = Boolean(shippingService) || shippingCost != null;

  const matched = options.shippingPresets.find(
    (p) => p.serviceCode === activeService && Math.abs(p.cost - activeCost) < 0.01
  );
  const displayName = matched ? matched.shortLabel : activeService;
  const symbol = options.currencySymbol || '€';

  const pickPreset = (preset: ShippingPreset) => {
    onSelect(preset.serviceCode, preset.cost);
    setOpen(false);
  };

  const menuNode = open ? (
    <div
      ref={menuRef}
      className="popup-panel animate-scale-in"
      role="menu"
      style={{
        position: 'fixed',
        top: menuPos.top,
        left: menuPos.left,
        zIndex: 9998,
        width: '17.5rem',
        maxWidth: 'calc(100vw - 1rem)',
        maxHeight: '20rem',
        overflowY: 'auto',
        padding: '0.5rem',
        background: 'var(--bg-secondary)',
        border: '1px solid var(--card-border)',
        borderRadius: '0.75rem',
        boxShadow: '0 12px 32px -4px rgba(0,0,0,0.45)',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.25rem',
      }}
    >
      <div
        style={{
          fontSize: '0.7rem',
          fontWeight: 700,
          color: 'var(--muted)',
          padding: '0.2rem 0.4rem',
          textTransform: 'uppercase',
        }}
      >
        Shipping Option ({options.marketplaceId})
      </div>

      {options.shippingPresets.map((preset) => {
        const active =
          isCustom &&
          shippingService === preset.serviceCode &&
          Math.abs((shippingCost ?? -1) - preset.cost) < 0.01;
        return (
          <button
            key={preset.id}
            type="button"
            role="menuitem"
            onClick={() => pickPreset(preset)}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.5rem',
              width: '100%',
              textAlign: 'left',
              padding: '0.45rem 0.6rem',
              borderRadius: '0.5rem',
              border: active ? '1px solid var(--accent)' : '1px solid transparent',
              background: active ? 'rgba(124,58,237,0.18)' : 'transparent',
              color: 'var(--fg)',
              cursor: 'pointer',
              fontSize: '0.78rem',
            }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
              <strong>{preset.shortLabel}</strong>
              {preset.insured && (
                <span style={{ marginLeft: '0.35rem', fontSize: '0.68rem', color: 'var(--success)' }}>
                  insured
                </span>
              )}
            </span>
            <span style={{ fontWeight: 700, color: 'var(--accent)', whiteSpace: 'nowrap' }}>
              {preset.currencySymbol}
              {preset.cost.toFixed(2)}
            </span>
          </button>
        );
      })}

      {isCustom && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onSelect(null, null);
            setOpen(false);
          }}
          style={{
            marginTop: '0.25rem',
            padding: '0.4rem 0.6rem',
            borderRadius: '0.5rem',
            border: '1px dashed var(--card-border)',
            background: 'var(--input-bg)',
            color: 'var(--muted)',
            fontSize: '0.75rem',
            cursor: 'pointer',
            textAlign: 'center',
          }}
        >
          Reset to user default ({defaultService} · {symbol}
          {defaultCost.toFixed(2)})
        </button>
      )}
    </div>
  ) : null;

  return (
    <div ref={containerRef} style={{ position: 'relative', display: 'inline-block' }}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="op-btn"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.35rem',
          padding: compact ? '0.2rem 0.5rem' : '0.3rem 0.65rem',
          fontSize: '0.75rem',
          fontWeight: 600,
          borderRadius: '0.5rem',
          border: `1px solid ${isCustom ? 'var(--accent)' : 'var(--card-border)'}`,
          background: isCustom ? 'rgba(124,58,237,0.12)' : 'var(--bg-secondary)',
          color: 'var(--fg)',
          cursor: 'pointer',
          whiteSpace: 'nowrap',
        }}
      >
        <span>📦</span>
        <span>{displayName}</span>
        <span style={{ color: 'var(--accent)' }}>
          {activeCost === 0 ? `${symbol}0.00` : `+${symbol}${activeCost.toFixed(2)}`}
        </span>
        <span aria-hidden="true" style={{ fontSize: '0.65rem', opacity: 0.75 }}>
          ▾
        </span>
      </button>

      {menuNode && (typeof document !== 'undefined' ? createPortal(menuNode, document.body) : menuNode)}
    </div>
  );
};

export default ShippingPicker;
