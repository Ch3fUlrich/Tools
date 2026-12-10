'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { cropTempEbayImage, rotateTempEbayImage } from '@/lib/api/client';

export function extractTempImageToken(url: string): string | null {
  const m = /\/api\/tools\/ebay\/images\/([^/?#]+)/.exec(url);
  return m ? decodeURIComponent(m[1]) : null;
}

interface ImageLightboxModalProps {
  images: string[];
  initialIndex?: number;
  title: string;
  onClose: () => void;
  onReplaceImage?: (index: number, newUrl: string) => Promise<void> | void;
}

export const ImageLightboxModal: React.FC<ImageLightboxModalProps> = ({
  images,
  initialIndex = 0,
  title,
  onClose,
  onReplaceImage,
}) => {
  const [idx, setIdx] = useState(() =>
    images.length > 0 ? Math.max(0, Math.min(initialIndex, images.length - 1)) : 0
  );
  const [showCrop, setShowCrop] = useState(false);
  const [cropLeft, setCropLeft] = useState(5);
  const [cropTop, setCropTop] = useState(5);
  const [cropRight, setCropRight] = useState(95);
  const [cropBottom, setCropBottom] = useState(95);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const safeIdx = images.length > 0 ? idx % images.length : 0;
  const activeUrl = images[safeIdx] ?? '';
  const tempToken = extractTempImageToken(activeUrl);
  const canEdit = Boolean(onReplaceImage && tempToken);

  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight' && images.length > 1) {
        setIdx((prev) => (prev + 1) % images.length);
      } else if (e.key === 'ArrowLeft' && images.length > 1) {
        setIdx((prev) => (prev - 1 + images.length) % images.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [images.length, onClose]);

  const handleRotate = async (degrees: number) => {
    if (!tempToken || !onReplaceImage) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await rotateTempEbayImage(tempToken, degrees);
      await onReplaceImage(safeIdx, updated.publicUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rotation failed');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyCrop = async () => {
    if (!tempToken || !onReplaceImage) return;
    if (cropRight <= cropLeft + 2 || cropBottom <= cropTop + 2) {
      setError('Right/Bottom crop edges must exceed Left/Top by at least 3%.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await cropTempEbayImage(tempToken, {
        left: cropLeft / 100,
        top: cropTop / 100,
        right: cropRight / 100,
        bottom: cropBottom / 100,
      });
      await onReplaceImage(safeIdx, updated.publicUrl);
      setShowCrop(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Crop failed');
    } finally {
      setBusy(false);
    }
  };

  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Image preview: ${title}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10000,
        background: 'rgba(2, 6, 23, 0.88)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
        gap: '0.75rem',
      }}
    >
      {/* Top Toolbar */}
      <div
        style={{
          width: '100%',
          maxWidth: '64rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
          flexWrap: 'wrap',
          color: '#f8fafc',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
          <span
            style={{
              fontSize: '0.8rem',
              fontWeight: 700,
              padding: '0.2rem 0.6rem',
              borderRadius: '9999px',
              background: 'rgba(255,255,255,0.12)',
            }}
          >
            {images.length > 0 ? `${safeIdx + 1} / ${images.length}` : '0 / 0'}
          </span>
          <span
            style={{
              fontSize: '0.9rem',
              fontWeight: 600,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {title}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
          {busy && (
            <span style={{ fontSize: '0.75rem', color: '#94a3b8', fontWeight: 600 }}>
              Processing…
            </span>
          )}
          {canEdit && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRotate(270)}
                className="btn-ghost"
                style={{
                  color: '#f8fafc',
                  borderColor: 'rgba(255,255,255,0.28)',
                  padding: '0.35rem 0.7rem',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                }}
              >
                ↺ 90° Left
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRotate(90)}
                className="btn-ghost"
                style={{
                  color: '#f8fafc',
                  borderColor: 'rgba(255,255,255,0.28)',
                  padding: '0.35rem 0.7rem',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                }}
              >
                ↻ 90° Right
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRotate(180)}
                className="btn-ghost"
                style={{
                  color: '#f8fafc',
                  borderColor: 'rgba(255,255,255,0.28)',
                  padding: '0.35rem 0.7rem',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                }}
              >
                ⟳ 180°
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowCrop((s) => !s)}
                className={showCrop ? 'btn-primary' : 'btn-ghost'}
                style={{
                  color: '#f8fafc',
                  borderColor: 'rgba(255,255,255,0.28)',
                  padding: '0.35rem 0.7rem',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                }}
              >
                ✂ Crop
              </button>
            </>
          )}
          <button
            type="button"
            aria-label="Close maximized image"
            onClick={onClose}
            className="btn-ghost"
            style={{
              color: '#f8fafc',
              borderColor: 'rgba(255,255,255,0.28)',
              padding: '0.35rem 0.75rem',
              fontSize: '0.85rem',
              fontWeight: 700,
            }}
          >
            ✕
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          style={{
            maxWidth: '48rem',
            padding: '0.5rem 0.85rem',
            borderRadius: '0.5rem',
            background: 'rgba(239, 68, 68, 0.2)',
            border: '1px solid #ef4444',
            color: '#fecaca',
            fontSize: '0.8rem',
          }}
        >
          {error}
        </div>
      )}

      {/* Main Image Stage */}
      <div
        style={{
          position: 'relative',
          maxWidth: '64rem',
          maxHeight: showCrop ? '60vh' : '78vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '0.75rem',
        }}
      >
        {images.length > 1 && (
          <button
            type="button"
            aria-label="Previous fullscreen image"
            onClick={() => setIdx((prev) => (prev - 1 + images.length) % images.length)}
            style={{
              width: 42,
              height: 42,
              borderRadius: '9999px',
              background: 'rgba(15, 23, 42, 0.75)',
              border: '1px solid rgba(255,255,255,0.28)',
              color: '#ffffff',
              fontSize: '1.25rem',
              fontWeight: 700,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            ‹
          </button>
        )}

        <div style={{ position: 'relative', display: 'inline-block', maxHeight: showCrop ? '58vh' : '76vh' }}>
          {activeUrl && (
            <img
              src={activeUrl}
              alt={`${title} (${safeIdx + 1}/${images.length})`}
              style={{
                maxWidth: '78vw',
                maxHeight: showCrop ? '58vh' : '76vh',
                objectFit: 'contain',
                borderRadius: '0.75rem',
                display: 'block',
                border: '1px solid rgba(255,255,255,0.16)',
                background: '#0f172a',
              }}
            />
          )}
          {showCrop && (
            <div
              data-testid="crop-overlay-box"
              style={{
                position: 'absolute',
                left: `${cropLeft}%`,
                top: `${cropTop}%`,
                width: `${Math.max(2, cropRight - cropLeft)}%`,
                height: `${Math.max(2, cropBottom - cropTop)}%`,
                border: '2px dashed #10b981',
                background: 'rgba(16, 185, 129, 0.14)',
                pointerEvents: 'none',
                boxSizing: 'border-box',
              }}
            />
          )}
        </div>

        {images.length > 1 && (
          <button
            type="button"
            aria-label="Next fullscreen image"
            onClick={() => setIdx((prev) => (prev + 1) % images.length)}
            style={{
              width: 42,
              height: 42,
              borderRadius: '9999px',
              background: 'rgba(15, 23, 42, 0.75)',
              border: '1px solid rgba(255,255,255,0.28)',
              color: '#ffffff',
              fontSize: '1.25rem',
              fontWeight: 700,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            ›
          </button>
        )}
      </div>

      {/* Inline Crop Panel */}
      {showCrop && canEdit && (
        <div
          style={{
            width: '100%',
            maxWidth: '42rem',
            padding: '0.75rem 1rem',
            borderRadius: '0.75rem',
            background: 'rgba(15, 23, 42, 0.92)',
            border: '1px solid rgba(255,255,255,0.2)',
            color: '#f8fafc',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
            gap: '0.6rem',
            alignItems: 'center',
          }}
        >
          <label style={{ fontSize: '0.75rem' }}>
            Left: {cropLeft}%
            <input
              type="range"
              aria-label="Crop left percent"
              min={0}
              max={90}
              value={cropLeft}
              onChange={(e) => setCropLeft(Number(e.target.value))}
              style={{ width: '100%' }}
            />
          </label>
          <label style={{ fontSize: '0.75rem' }}>
            Top: {cropTop}%
            <input
              type="range"
              aria-label="Crop top percent"
              min={0}
              max={90}
              value={cropTop}
              onChange={(e) => setCropTop(Number(e.target.value))}
              style={{ width: '100%' }}
            />
          </label>
          <label style={{ fontSize: '0.75rem' }}>
            Right: {cropRight}%
            <input
              type="range"
              aria-label="Crop right percent"
              min={10}
              max={100}
              value={cropRight}
              onChange={(e) => setCropRight(Number(e.target.value))}
              style={{ width: '100%' }}
            />
          </label>
          <label style={{ fontSize: '0.75rem' }}>
            Bottom: {cropBottom}%
            <input
              type="range"
              aria-label="Crop bottom percent"
              min={10}
              max={100}
              value={cropBottom}
              onChange={(e) => setCropBottom(Number(e.target.value))}
              style={{ width: '100%' }}
            />
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleApplyCrop()}
            className="btn-success"
            style={{ padding: '0.45rem 0.85rem', fontSize: '0.78rem', fontWeight: 700 }}
          >
            {busy ? 'Applying…' : 'Apply Crop'}
          </button>
        </div>
      )}
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modal, document.body);
  }
  return modal;
};

export default ImageLightboxModal;
