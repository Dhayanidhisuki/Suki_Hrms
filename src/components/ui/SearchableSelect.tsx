'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { FieldOption } from './Field';

interface SearchableSelectProps {
  value: string | number | undefined;
  options: FieldOption[];
  onChange: (value: string | number | '') => void;
  placeholder?: string;
  disabled?: boolean;
  error?: boolean;
  id?: string;
  /** Opt-in only (default false, every existing caller unaffected): renders
   * the trigger itself as a typable text input — focusing it opens the panel
   * and typing filters immediately, instead of needing a click to open a
   * separate search box first. */
  typeToSearch?: boolean;
}

/**
 * Drop-in replacement for a native <select> that adds a search box —
 * built for lists like Designation (100 options) or Department (32) where
 * scrolling a plain <select> is painful. Same value/onChange contract as
 * the select it replaces: onChange receives the option's original value
 * (not coerced to a DOM string), and '' clears the selection.
 *
 * No external combobox library exists in this project, so this is
 * hand-rolled with the same CSS-variable theme every other input uses.
 */
export default function SearchableSelect({
  value,
  options,
  onChange,
  placeholder = '—',
  disabled,
  error,
  id,
  typeToSearch = false,
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIndex, setHighlightIndex] = useState(0);
  const triggerInputRef = useRef<HTMLInputElement>(null);
  // Flips the panel above the trigger when there isn't enough room below —
  // e.g. the last field in a card, where opening downward would spill onto
  // (or get clipped by) whatever sits after the card.
  const [dropUp, setDropUp] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // Where the trigger sits in the viewport. The panel is portalled to <body>
  // and positioned from this, so a card/table with overflow-hidden (or a
  // sticky header stacked above it) can't clip or cover the options.
  const [anchor, setAnchor] = useState<{ left: number; top: number; bottom: number; width: number; alignRight?: boolean } | null>(null);

  const PANEL_MAX_HEIGHT = 280; // search box (~48px) + list (max-h-56 = 224px), roughly
  const PANEL_MAX_WIDTH = 352; // max-w-[min(22rem,calc(100vw-2rem))] = min(352, 100vw-32) ≈ 352px

  const selected = options.find((opt) => String(opt.value) === String(value));
  // A saved value that isn't in the (active-only) options list — e.g. the
  // record points at a since-deactivated department — used to render as a
  // blank field indistinguishable from "nothing chosen". Surface it instead
  // of hiding it, even though this component only has the raw id to show,
  // not the deactivated record's name.
  const hasUnresolvedValue = value !== undefined && value !== '' && !selected;

  // A caller's own "All …" option (value '') is the same thing as the built-in
  // clear row at the top of the list — show it once, under the caller's label,
  // rather than listing it twice.
  const emptyOption = options.find((opt) => String(opt.value) === '');
  const clearLabel = emptyOption?.label ?? placeholder;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const real = options.filter((opt) => String(opt.value) !== '');
    if (!q) return real;
    return real.filter((opt) => opt.label.toLowerCase().includes(q));
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      const t = e.target as Node;
      if (containerRef.current && !containerRef.current.contains(t) && !panelRef.current?.contains(t)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  // Keep the portalled panel glued to its trigger while the page or any
  // scroll container moves, or the window resizes.
  useEffect(() => {
    if (!open) return;
    const reposition = () => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (rect) {
        const spaceRight = window.innerWidth - rect.left;
        const alignRight = spaceRight < PANEL_MAX_WIDTH + 16 && rect.right > PANEL_MAX_WIDTH;
        setAnchor({ left: rect.left, top: rect.top, bottom: rect.bottom, width: rect.width, alignRight });
      }
    };
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    return () => {
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
    };
  }, [open]);

  // Focus the panel's own search box whenever it opens — not applicable in
  // typeToSearch mode, where the trigger itself already has focus (that's
  // what opened the panel).
  useEffect(() => {
    if (open && !typeToSearch) {
      searchRef.current?.focus();
    }
  }, [open, typeToSearch]);

  const openPanel = (trigger: HTMLElement) => {
    setHighlightIndex(0);
    const rect = (containerRef.current ?? trigger).getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    setDropUp(spaceBelow < PANEL_MAX_HEIGHT && rect.top > spaceBelow);
    // Calculate if dropdown should align right when near screen edge
    const spaceRight = window.innerWidth - rect.left;
    const alignRight = spaceRight < PANEL_MAX_WIDTH + 16 && rect.right > PANEL_MAX_WIDTH;
    setAnchor({ left: rect.left, top: rect.top, bottom: rect.bottom, width: rect.width, alignRight });
    setOpen(true);
  };

  // highlightIndex resets to 0 at the point the panel opens/closes (the
  // click/keyboard handlers below), not in an effect — avoids a
  // setState-during-effect cascade for what's really just event handling.

  const commit = (opt: FieldOption) => {
    onChange(opt.value);
    setOpen(false);
    setQuery('');
  };

  const clear = () => {
    onChange('');
    setOpen(false);
    setQuery('');
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIndex((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const opt = filtered[highlightIndex];
      if (opt) commit(opt);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      setQuery('');
    }
  };

  const triggerClass = `form-control flex cursor-pointer items-center justify-between gap-2 text-left ${
    error ? 'border-[var(--color-danger)] focus:border-[var(--color-danger)]' : ''
  }`;

  return (
    <div ref={containerRef} className="relative">
      {typeToSearch ? (
        <div className={`relative ${disabled ? 'opacity-70' : ''}`}>
          <input
            ref={triggerInputRef}
            type="text"
            id={id}
            disabled={disabled}
            value={open ? query : selected ? selected.label : hasUnresolvedValue ? `Unknown (id ${value})` : ''}
            placeholder={placeholder === '—' ? 'Type to search…' : placeholder}
            onFocus={(e) => {
              setQuery('');
              openPanel(e.currentTarget);
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              setHighlightIndex(0);
              if (!open) openPanel(e.currentTarget);
            }}
            onKeyDown={handleKeyDown}
            aria-haspopup="listbox"
            aria-expanded={open}
            autoComplete="off"
            className={`form-control pr-7 ${error ? 'border-[var(--color-danger)] focus:border-[var(--color-danger)]' : ''}`}
            style={{
              backgroundColor: disabled ? 'var(--bg-subtle)' : 'var(--bg-card)',
              color: 'var(--text-primary)',
              borderColor: error ? '#f87171' : 'var(--border-main)',
            }}
          />
          <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs" style={{ color: 'var(--text-muted)' }} aria-hidden>
            ▾
          </span>
        </div>
      ) : (
        <button
          type="button"
          id={id}
          disabled={disabled}
          onClick={(e) => {
            if (!open) openPanel(e.currentTarget);
            else setOpen(false);
          }}
          aria-haspopup="listbox"
          aria-expanded={open}
          className={triggerClass}
          style={{
            backgroundColor: disabled ? 'var(--bg-subtle)' : 'var(--bg-card)',
            color: selected ? 'var(--text-primary)' : hasUnresolvedValue ? 'var(--color-warning-text)' : 'var(--text-muted)',
            borderColor: error ? '#f87171' : 'var(--border-main)',
            opacity: disabled ? 0.7 : 1,
          }}
        >
          <span className="truncate">{selected ? selected.label : hasUnresolvedValue ? `Unknown (id ${value})` : placeholder}</span>
          <span className="shrink-0 text-xs" style={{ color: 'var(--text-muted)' }} aria-hidden>
            ▾
          </span>
        </button>
      )}

      {open && !disabled && anchor && typeof document !== 'undefined' && createPortal(
        <div
          ref={panelRef}
          className="fixed z-[1000] w-max max-w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-xl border shadow-xl"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-main)',
            minWidth: anchor.width,
            ...(anchor.alignRight
              ? { right: Math.max(8, window.innerWidth - anchor.left - anchor.width) }
              : { left: Math.max(8, anchor.left) }
            ),
            ...(dropUp ? { bottom: window.innerHeight - anchor.top + 4 } : { top: anchor.bottom + 4 }),
          }}
          onKeyDown={handleKeyDown}
        >
          {!typeToSearch && (
            <div className="border-b p-2" style={{ borderColor: 'var(--border-main)' }}>
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setHighlightIndex(0);
                }}
                placeholder="Search..."
                className="w-full rounded-lg border px-2 py-1.5 text-sm focus:border-[var(--primary)] focus:outline-none focus:ring-1 focus:ring-[var(--primary)]"
                style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
              />
            </div>
          )}
          <ul role="listbox" className="max-h-56 overflow-auto py-1">
            <li>
              <button type="button" onClick={clear} className="w-full px-3 py-1.5 text-left text-sm transition hover:opacity-80" style={{ color: 'var(--text-muted)' }}>
                {clearLabel}
              </button>
            </li>
            {filtered.length === 0 ? (
              <li className="px-3 py-2 text-sm" style={{ color: 'var(--text-muted)' }}>
                No matches
              </li>
            ) : (
              filtered.map((opt, i) => {
                const isSelected = String(opt.value) === String(value);
                return (
                  <li key={opt.value}>
                    <button
                      type="button"
                      onClick={() => commit(opt)}
                      onMouseEnter={() => setHighlightIndex(i)}
                      className="w-full truncate px-3 py-1.5 text-left text-sm"
                      style={{
                        backgroundColor: i === highlightIndex ? 'var(--bg-hover)' : 'transparent',
                        color: isSelected ? 'var(--primary)' : 'var(--text-primary)',
                        fontWeight: isSelected ? 600 : 400,
                      }}
                    >
                      {opt.label}
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>,
        document.body,
      )}
    </div>
  );
}
