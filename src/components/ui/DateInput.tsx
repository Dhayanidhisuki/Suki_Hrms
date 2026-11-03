'use client';

/**
 * The app's date field: a trigger that looks like any other `.form-control`
 * and opens a design-system calendar, replacing the browser's own
 * `<input type="date">` popup (an OS widget that ignored the theme, dark mode
 * and the app's typography).
 *
 * Drop-in for `<input type="date">`: same `value` ("YYYY-MM-DD", '' = empty),
 * `min` / `max`, `required`, `disabled`, `name`, `className` / `style`, and
 * `onChange` receives `{ target: { value } }`, so existing
 * `onChange={(e) => setX(e.target.value)}` handlers work unchanged.
 *
 * - Month / year headers drill up to a month grid and a 12-year grid, so a
 *   date of birth is three clicks away instead of forty.
 * - Keyboard: arrows move a day / week, PageUp / PageDown a month, Enter
 *   picks, Escape closes (without also closing the modal it sits in).
 * - The panel is portalled and fixed-positioned, so it is never clipped by a
 *   scrolling table, a card with overflow hidden or a modal body; it flips
 *   above the field when there is no room below.
 * - A visually hidden input mirrors the value, so `required` still blocks a
 *   form submit with the browser's message and `name` still posts.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';

export interface DateInputProps {
  /** "YYYY-MM-DD"; '' / null / undefined = no date. A longer ISO string is read by its date part. */
  value?: string | number | null;
  onChange?: (e: { target: { value: string } }) => void;
  min?: string | number;
  max?: string | number;
  disabled?: boolean;
  required?: boolean;
  /** Defaults to `form-control`. Styles the trigger, exactly as it styled the native input. */
  className?: string;
  style?: CSSProperties;
  placeholder?: string;
  id?: string;
  name?: string;
  title?: string;
  'aria-label'?: string;
  /** Tints the days between these two dates — for a From / To pair. */
  highlightRange?: [string, string];
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// Fixed short names: en-GB gives "Sept", one letter wider than every other month.
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Monday first — the same week the Dashboard's "This week" uses.
const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

const PANEL_WIDTH = 296;
const PANEL_HEIGHT = 372;

const pad = (n: number) => String(n).padStart(2, '0');
const toIso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const todayIso = () => {
  const t = new Date();
  return toIso(t.getFullYear(), t.getMonth(), t.getDate());
};
/** The date part of a value, or '' when it isn't one. */
const norm = (v: string | number | null | undefined) => {
  const s = String(v ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
};
const parts = (iso: string) => ({ y: Number(iso.slice(0, 4)), m: Number(iso.slice(5, 7)) - 1, d: Number(iso.slice(8, 10)) });
/** Shifts an ISO date by days (local calendar, no DST drift). */
const addDays = (iso: string, days: number) => {
  const { y, m, d } = parts(iso);
  const dt = new Date(y, m, d + days);
  return toIso(dt.getFullYear(), dt.getMonth(), dt.getDate());
};
const addMonths = (iso: string, months: number) => {
  const { y, m, d } = parts(iso);
  const last = new Date(y, m + months + 1, 0).getDate();
  const dt = new Date(y, m + months, Math.min(d, last));
  return toIso(dt.getFullYear(), dt.getMonth(), dt.getDate());
};
export const formatDateLabel = (iso: string) => {
  const { y, m, d } = parts(iso);
  return `${pad(d)} ${MONTHS_SHORT[m]} ${y}`;
};

type View = 'days' | 'months' | 'years';

export default function DateInput({
  value,
  onChange,
  min,
  max,
  disabled = false,
  required = false,
  className = 'form-control',
  style,
  placeholder = 'Select date',
  id,
  name,
  title,
  'aria-label': ariaLabel,
  highlightRange,
}: DateInputProps) {
  const selected = norm(value);
  const lo = norm(min);
  const hi = norm(max);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>('days');
  // The month on screen (its 1st) and the day keyboard focus sits on.
  const [cursor, setCursor] = useState(selected || todayIso());
  const [anchor, setAnchor] = useState<{ left: number; top: number; bottom: number; right: number; up: boolean } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const outOfRange = useCallback((iso: string) => (lo !== '' && iso < lo) || (hi !== '' && iso > hi), [lo, hi]);
  const clamp = useCallback((iso: string) => (lo && iso < lo ? lo : hi && iso > hi ? hi : iso), [lo, hi]);

  const place = useCallback(() => {
    const r = triggerRef.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom;
    setAnchor({ left: r.left, top: r.top, bottom: r.bottom, right: r.right, up: below < PANEL_HEIGHT + 8 && r.top > below });
  }, []);

  const openPanel = () => {
    if (disabled) return;
    setCursor(clamp(selected || todayIso()));
    setView('days');
    place();
    setOpen(true);
  };
  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }, []);

  const commit = (iso: string) => {
    if (iso && outOfRange(iso)) return;
    onChange?.({ target: { value: iso } });
    close();
  };

  // Outside click closes; the panel lives in a portal, so check both nodes.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!triggerRef.current?.contains(t) && !panelRef.current?.contains(t)) close(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, close, place]);

  // Keep keyboard focus on the cursor day while the day grid is showing.
  useEffect(() => {
    if (!open || view !== 'days') return;
    const btn = gridRef.current?.querySelector<HTMLButtonElement>(`[data-iso="${cursor}"]`);
    btn?.focus({ preventScroll: true });
  }, [open, view, cursor]);

  const { y: cy, m: cm } = parts(cursor);

  // 6 rows × 7 days, Monday first, padded with the neighbouring months.
  const days = useMemo(() => {
    const first = new Date(cy, cm, 1);
    const lead = (first.getDay() + 6) % 7;
    return Array.from({ length: 42 }, (_, i) => {
      const dt = new Date(cy, cm, 1 - lead + i);
      return { iso: toIso(dt.getFullYear(), dt.getMonth(), dt.getDate()), day: dt.getDate(), inMonth: dt.getMonth() === cm };
    });
  }, [cy, cm]);

  const today = todayIso();
  const [rFrom, rTo] = highlightRange ? [norm(highlightRange[0]), norm(highlightRange[1])] : ['', ''];
  const yearPageStart = cy - (((cy % 12) + 12) % 12);

  const onGridKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step: Record<string, () => string> = {
      ArrowLeft: () => addDays(cursor, -1),
      ArrowRight: () => addDays(cursor, 1),
      ArrowUp: () => addDays(cursor, -7),
      ArrowDown: () => addDays(cursor, 7),
      PageUp: () => addMonths(cursor, e.shiftKey ? -12 : -1),
      PageDown: () => addMonths(cursor, e.shiftKey ? 12 : 1),
      Home: () => toIso(cy, cm, 1),
      End: () => toIso(cy, cm, new Date(cy, cm + 1, 0).getDate()),
    };
    const next = step[e.key];
    if (next) {
      e.preventDefault();
      setCursor(next());
    }
  };

  // Escape belongs to the calendar while it is open, wherever focus is:
  // caught on window in the capture phase, so a host modal's own Escape
  // (close / "Discard unsaved changes?") never sees it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (view !== 'days') setView('days');
      else close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, view, close]);

  const onPanelKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab') close(false);
  };

  const navBtn = 'grid h-8 w-8 cursor-pointer place-items-center rounded-lg transition hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-30';
  const canPrev = view === 'days'
    ? !lo || toIso(cy, cm, 1) > lo
    : view === 'months' ? !lo || `${cy}` > lo.slice(0, 4) : !lo || `${yearPageStart}` > lo.slice(0, 4);
  const canNext = view === 'days'
    ? !hi || addMonths(toIso(cy, cm, 1), 1) <= hi
    : view === 'months' ? !hi || `${cy}` < hi.slice(0, 4) : !hi || `${yearPageStart + 11}` < hi.slice(0, 4);
  const shift = (dir: 1 | -1) => {
    if (view === 'days') setCursor(clamp(addMonths(cursor, dir)));
    else if (view === 'months') setCursor(addMonths(cursor, dir * 12));
    else setCursor(addMonths(cursor, dir * 144));
  };

  const panel = open && anchor && typeof document !== 'undefined'
    ? createPortal(
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label="Choose date"
          onKeyDown={onPanelKey}
          // A click in here must not count as an "outside click" for whatever
          // hosts the field (the Dashboard's Date popover, a filter menu): the
          // panel is portalled, so their DOM `contains` checks can't see it.
          onMouseDown={(e) => e.stopPropagation()}
          className="fixed z-[1000] select-none rounded-2xl border p-3 shadow-xl"
          style={{
            width: PANEL_WIDTH,
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-main)',
            color: 'var(--text-primary)',
            left: Math.max(8, Math.min(anchor.left, window.innerWidth - PANEL_WIDTH - 8)),
            ...(anchor.up ? { bottom: window.innerHeight - anchor.top + 6 } : { top: anchor.bottom + 6 }),
          }}
        >
          {/* Header: ‹  November 2026 ▾  › */}
          <div className="mb-2 flex items-center justify-between gap-1">
            <button type="button" className={navBtn} onClick={() => shift(-1)} disabled={!canPrev} aria-label={view === 'days' ? 'Previous month' : view === 'months' ? 'Previous year' : 'Previous years'}>
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              onClick={() => setView(view === 'days' ? 'months' : view === 'months' ? 'years' : 'days')}
              className="flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm font-semibold transition hover:bg-[var(--bg-hover)]"
              aria-label={view === 'days' ? 'Choose month and year' : view === 'months' ? 'Choose year' : 'Back to days'}
            >
              {view === 'days' ? `${MONTHS[cm]} ${cy}` : view === 'months' ? cy : `${yearPageStart} – ${yearPageStart + 11}`}
              <ChevronDown size={14} className={`transition-transform ${view !== 'days' ? 'rotate-180' : ''}`} style={{ color: 'var(--text-muted)' }} />
            </button>
            <button type="button" className={navBtn} onClick={() => shift(1)} disabled={!canNext} aria-label={view === 'days' ? 'Next month' : view === 'months' ? 'Next year' : 'Next years'}>
              <ChevronRight size={16} />
            </button>
          </div>

          {view === 'days' && (
            <>
              <div className="grid grid-cols-7 pb-1">
                {WEEKDAYS.map((w) => (
                  <span key={w} className="py-1 text-center text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                    {w}
                  </span>
                ))}
              </div>
              <div ref={gridRef} role="grid" className="grid grid-cols-7 gap-y-0.5" onKeyDown={onGridKey}>
                {days.map(({ iso, day, inMonth }) => {
                  const isSel = iso === selected;
                  const isToday = iso === today;
                  const off = outOfRange(iso);
                  const inRange = rFrom && rTo && iso > rFrom && iso < rTo;
                  const isEdge = rFrom && rTo && (iso === rFrom || iso === rTo) && !isSel;
                  return (
                    <button
                      key={iso}
                      type="button"
                      data-iso={iso}
                      tabIndex={iso === cursor ? 0 : -1}
                      disabled={off}
                      onClick={() => commit(iso)}
                      aria-label={formatDateLabel(iso)}
                      aria-pressed={isSel}
                      className={`mx-auto grid h-9 w-9 cursor-pointer place-items-center rounded-lg text-[13px] tabular-nums outline-none transition focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-30 ${
                        isSel ? 'font-semibold' : 'hover:bg-[var(--bg-hover)]'
                      }`}
                      style={{
                        backgroundColor: isSel ? 'var(--primary)' : inRange || isEdge ? 'var(--primary-light)' : undefined,
                        color: isSel ? '#fff' : isToday || isEdge ? 'var(--primary)' : inMonth ? 'var(--text-primary)' : 'var(--text-muted)',
                        opacity: !inMonth && !isSel && !off ? 0.55 : undefined,
                        boxShadow: isToday && !isSel ? 'inset 0 0 0 1.5px var(--primary)' : undefined,
                        fontWeight: isToday && !isSel ? 600 : undefined,
                      }}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {view === 'months' && (
            <div className="grid grid-cols-3 gap-1.5 py-1">
              {MONTHS_SHORT.map((label, m) => {
                const first = toIso(cy, m, 1);
                const last = toIso(cy, m, new Date(cy, m + 1, 0).getDate());
                const off = (lo !== '' && last < lo) || (hi !== '' && first > hi);
                const on = selected.slice(0, 7) === first.slice(0, 7);
                return (
                  <button
                    key={label}
                    type="button"
                    disabled={off}
                    onClick={() => {
                      setCursor(clamp(toIso(cy, m, Math.min(parts(cursor).d, new Date(cy, m + 1, 0).getDate()))));
                      setView('days');
                    }}
                    className="h-11 cursor-pointer rounded-lg text-sm font-medium transition hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-30"
                    style={{ backgroundColor: on ? 'var(--primary-light)' : undefined, color: on ? 'var(--primary)' : 'var(--text-primary)' }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}

          {view === 'years' && (
            <div className="grid grid-cols-3 gap-1.5 py-1">
              {Array.from({ length: 12 }, (_, i) => yearPageStart + i).map((y) => {
                const off = (lo !== '' && `${y}` < lo.slice(0, 4)) || (hi !== '' && `${y}` > hi.slice(0, 4));
                const on = selected.slice(0, 4) === `${y}`;
                return (
                  <button
                    key={y}
                    type="button"
                    disabled={off}
                    onClick={() => {
                      setCursor(addMonths(cursor, (y - cy) * 12));
                      setView('months');
                    }}
                    className="h-11 cursor-pointer rounded-lg text-sm font-medium tabular-nums transition hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-30"
                    style={{ backgroundColor: on ? 'var(--primary-light)' : undefined, color: on ? 'var(--primary)' : y === Number(today.slice(0, 4)) ? 'var(--primary)' : 'var(--text-primary)' }}
                  >
                    {y}
                  </button>
                );
              })}
            </div>
          )}

          <div className="mt-2 flex items-center justify-between border-t pt-2.5" style={{ borderColor: 'var(--border-main)' }}>
            {!required && selected ? (
              <button type="button" onClick={() => commit('')} className="cursor-pointer rounded-md px-2 py-1 text-xs font-semibold transition hover:bg-[var(--bg-hover)]" style={{ color: 'var(--text-secondary)' }}>
                Clear
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={() => commit(today)}
              disabled={outOfRange(today)}
              className="cursor-pointer rounded-md px-2 py-1 text-xs font-semibold transition hover:bg-[var(--primary-light)] disabled:cursor-not-allowed disabled:opacity-40"
              style={{ color: 'var(--primary)' }}
            >
              Today
            </button>
          </div>
        </div>,
        document.body,
      )
    : null;

  return (
    <span className="relative block min-w-0">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        title={title}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => (open ? close() : openPanel())}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            openPanel();
          }
        }}
        className={`${className} inline-flex w-full cursor-pointer items-center justify-between gap-2 whitespace-nowrap text-left disabled:cursor-not-allowed`}
        style={{ ...style, ...(open ? { borderColor: 'var(--primary)' } : null) }}
      >
        <span className="min-w-0 truncate" style={{ color: selected ? undefined : 'var(--text-muted)' }}>
          {selected ? formatDateLabel(selected) : placeholder}
        </span>
        <CalendarDays size={15} className="shrink-0" style={{ color: open ? 'var(--primary)' : 'var(--text-muted)' }} aria-hidden="true" />
      </button>
      {/* Mirrors the value for native form behaviour: `required` blocks submit with the browser's message, `name` posts. */}
      {(required || name) && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          name={name}
          required={required}
          disabled={disabled}
          value={selected}
          onChange={() => {}}
          onFocus={() => triggerRef.current?.focus()}
          className="pointer-events-none absolute inset-x-0 bottom-0 h-px w-full opacity-0"
        />
      )}
      {panel}
    </span>
  );
}
