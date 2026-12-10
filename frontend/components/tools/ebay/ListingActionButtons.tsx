'use client';

import React from 'react';

interface VerifyCheckboxButtonProps {
  sku: string;
  verified: boolean;
  onToggle: () => void;
  compact?: boolean;
}

/** Green verification checkbox placed beside the delete action. */
export const VerifyCheckboxButton: React.FC<VerifyCheckboxButtonProps> = ({
  sku,
  verified,
  onToggle,
  compact = false,
}) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={verified}
    aria-label={verified ? `Unverify ${sku}` : `Verify ${sku}`}
    title={verified ? 'Verified by human (click to clear)' : 'Mark listing as verified'}
    onClick={onToggle}
    style={{
      width: compact ? 28 : 34,
      height: compact ? 28 : 34,
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: '0.5rem',
      cursor: 'pointer',
      flexShrink: 0,
      border: verified ? '2px solid #10b981' : '1px solid rgba(16, 185, 129, 0.5)',
      background: verified ? '#10b981' : 'rgba(16, 185, 129, 0.12)',
      color: verified ? '#ffffff' : '#10b981',
      transition: 'all 150ms ease',
    }}
  >
    <svg
      width={compact ? 15 : 17}
      height={compact ? 15 : 17}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  </button>
);

interface TrashDeleteButtonProps {
  ariaLabel: string;
  onDelete: () => void;
  compact?: boolean;
}

/** Red trashbin icon button replacing text/X delete actions across listing views. */
export const TrashDeleteButton: React.FC<TrashDeleteButtonProps> = ({
  ariaLabel,
  onDelete,
  compact = false,
}) => (
  <button
    type="button"
    aria-label={ariaLabel}
    title={ariaLabel}
    onClick={onDelete}
    style={{
      width: compact ? 28 : 34,
      height: compact ? 28 : 34,
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: '0.5rem',
      cursor: 'pointer',
      flexShrink: 0,
      border: '1px solid rgba(239, 68, 68, 0.48)',
      background: 'rgba(239, 68, 68, 0.14)',
      color: '#ef4444',
      transition: 'all 150ms ease',
    }}
  >
    <svg
      width={compact ? 14 : 16}
      height={compact ? 14 : 16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.1}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
    </svg>
  </button>
);
