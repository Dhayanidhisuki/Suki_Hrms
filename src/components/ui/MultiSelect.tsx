'use client';

import { useEffect, useRef, useState } from 'react';
import Checkbox from './Checkbox';

export interface MultiSelectOption {
  value: string;
  label: string;
  /** Opt-in: a small heading is drawn where the group changes (keep the options sorted by group). */
  group?: string;
  /** Opt-in: a muted second line under the label; search matches it too. */
  hint?: string;
}

interface MultiSelectProps {
  values: string[];
  options: MultiSelectOption[];
  onChange: (values: string[]) => void;
  placeholder?: string;
  disabled?: boolean;
  /** Options are being fetched — shows a loading row instead of "No options". */
  loading?: boolean;
  id?: string;
}

/**
 * Drop-in replacement for <select multiple>, which is where raw multi-selects
 * hid after the single-select SearchableSelect migration — audience pickers,
 * scope values, any "pick several from a list" field. Panel stays open while
 * the user ticks options (unlike SearchableSelect, which commits-and-closes);
 * Escape or click-away closes it. Same hand-rolled CSS-variable theme, no
 * combobox library.
 */
export default function MultiSelect({
  values,
  options,
  onChange,
  placeholder = 'Select…',
  disabled,
  loading,
  id,
}: MultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [dropUp, setDropUp] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const PANEL_MAX_HEIGHT = 300;

  const selectedSet = new Set(values);
  const selectedOptions = options.filter((o) => selectedSet.has(o.value));
  const q = query.trim().toLowerCase();
  const filtered = q
    ? options.filter((o) => o.label.toLowerCase().includes(q) || (o.hint ?? '').toLowerCase().includes(q))
    : options;

  const summary =
    values.length === 0
      ? placeholder
      : selectedOptions.length <= 2
        ? selectedOptions.map((o) => o.label).join(', ') || `${values.length} selected`
        : `${values.length} selected`;

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  useEffect(() => {
    if (open) searchRef.current?.focus();
  }, [open]);

  const toggle = (value: string) => {
    onChange(selectedSet.has(value) ? values.filter((v) => v !== value) : [...values, value]);
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        id={id}
        disabled={disabled}
        onClick={(e) => {
          if (!open) {
            const rect = e.currentTarget.getBoundingClientRect();
            const spaceBelow = window.innerHeight - rect.bottom;
            setDropUp(spaceBelow < PANEL_MAX_HEIGHT && rect.top > spaceBelow);
          }
          setOpen((o) => !o);
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="form-control flex cursor-pointer items-center justify-between gap-2 text-left"
        style={{
          backgroundColor: disabled ? 'var(--bg-subtle)' : 'var(--bg-card)',
          color: values.length ? 'var(--text-primary)' : 'var(--text-muted)',
          borderColor: 'var(--border-main)',
          opacity: disabled ? 0.7 : 1,
        }}
      >
        <span className="truncate">{summary}</span>
        <span className="shrink-0 text-xs" style={{ color: 'var(--text-muted)' }} aria-hidden>
          ▾
        </span>
      </button>

      {open && !disabled && (
        <div
          className={`absolute z-[60] w-full overflow-hidden rounded-xl border shadow-xl ${dropUp ? 'bottom-full mb-1' : 'top-full mt-1'}`}
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              setOpen(false);
              setQuery('');
            }
          }}
        >
          <div className="flex items-center gap-2 border-b p-2" style={{ borderColor: 'var(--border-main)' }}>
            <input
              ref={searchRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search..."
              className="w-full rounded-lg border px-2 py-1.5 text-sm focus:border-[var(--primary)] focus:outline-none focus:ring-1 focus:ring-[var(--primary)]"
              style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
            />
            {values.length > 0 && (
              <button
                type="button"
                onClick={() => onChange([])}
                className="shrink-0 rounded-lg px-2 py-1.5 text-xs font-medium hover:opacity-80"
                style={{ color: 'var(--text-muted)' }}
              >
                Clear
              </button>
            )}
          </div>
          <ul role="listbox" aria-multiselectable="true" className="max-h-56 overflow-auto py-1">
            {loading ? (
              <li className="px-3 py-2 text-sm" style={{ color: 'var(--text-muted)' }}>
                Loading…
              </li>
            ) : filtered.length === 0 ? (
              <li className="px-3 py-2 text-sm" style={{ color: 'var(--text-muted)' }}>
                {options.length === 0 ? 'No options' : 'No matches'}
              </li>
            ) : (
              filtered.map((opt, i) => {
                const isSelected = selectedSet.has(opt.value);
                const heading = opt.group && opt.group !== filtered[i - 1]?.group ? opt.group : null;
                return (
                  <li key={opt.value}>
                    {heading && (
                      <div role="presentation" className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                        {heading}
                      </div>
                    )}
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => toggle(opt.value)}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm transition-colors hover:bg-[var(--bg-hover)]"
                      style={{ color: 'var(--text-primary)', fontWeight: isSelected ? 600 : 400 }}
                    >
                      {/* Visual-only: the row button owns the click so a
                          tick on the box can't double-toggle the option. */}
                      <span className="pointer-events-none inline-flex">
                        <Checkbox checked={isSelected} onChange={() => {}} aria-label={opt.label} />
                      </span>
                      {opt.hint ? (
                        <span className="min-w-0">
                          <span className="block truncate">{opt.label}</span>
                          <span className="block truncate text-xs" style={{ color: 'var(--text-muted)', fontWeight: 400 }}>{opt.hint}</span>
                        </span>
                      ) : (
                        <span className="truncate">{opt.label}</span>
                      )}
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
