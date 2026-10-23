'use client';

import type { ReactNode } from 'react';
import { toneColors, type BadgeTone } from '@/components/ui';

/** Small tinted row-action button (Send / Accept / Decline …) on the design-system tone colours. */
export default function ActionChip({
  tone,
  onClick,
  disabled,
  children,
}: {
  tone: BadgeTone;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const { bg, fg } = toneColors(tone);
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="cursor-pointer rounded px-2 py-1 text-xs font-medium transition hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-50"
      style={{ backgroundColor: bg, color: fg }}
    >
      {children}
    </button>
  );
}
