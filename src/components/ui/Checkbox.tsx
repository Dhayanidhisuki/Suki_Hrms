'use client';

import { useEffect, useRef } from 'react';

interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  disabled?: boolean;
  /** Tri-state support for select-all headers — set via the DOM property, not an attribute. */
  indeterminate?: boolean;
  'aria-label'?: string;
  className?: string;
}

/**
 * Themed replacement for a raw <input type="checkbox"> — accent-coloured in
 * the primary token so it reads as part of the design system in both themes.
 */
export default function Checkbox({
  checked,
  onChange,
  label,
  disabled,
  indeterminate,
  className = '',
  'aria-label': ariaLabel,
}: CheckboxProps) {
  const ref = useRef<HTMLInputElement>(null);
  // `indeterminate` is a DOM-only property — syncing it is a real external
  // side effect, so it lives in an effect rather than render.
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = Boolean(indeterminate && !checked);
  }, [indeterminate, checked]);

  const input = (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      aria-label={label ? undefined : ariaLabel}
      className={`h-4 w-4 shrink-0 cursor-pointer rounded disabled:cursor-not-allowed ${label ? '' : className}`}
      style={{ accentColor: 'var(--primary)' }}
    />
  );

  if (!label) return input;
  return (
    <label className={`inline-flex cursor-pointer items-center gap-2 text-sm ${disabled ? 'cursor-not-allowed opacity-60' : ''} ${className}`} style={{ color: 'var(--text-primary)' }}>
      {input}
      <span>{label}</span>
    </label>
  );
}
