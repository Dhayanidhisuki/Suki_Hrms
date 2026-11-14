'use client';

/**
 * Richer table cells for report / register tables — opt-in, used inside a
 * DataTable column's `render`.
 *
 *  - <Highlight>   marks the part of a value that matches the search box.
 *  - <ValueChip>   a soft coloured badge for a category value (department,
 *                  type, unit…). The colour comes from the value itself, so
 *                  the same department is the same colour on every row and
 *                  every report — easy to scan down a column.
 *  - <CodePill>    an employee / document code in a monospace pill.
 *  - <PersonCell>  initials avatar + name (+ an optional second line).
 *
 * Colours are mixed from a fixed palette with the theme's own tokens via
 * color-mix, so they read in both light and dark mode.
 */

import type { ReactNode } from 'react';
import Icon, { type IconName } from '@/components/layout/NavIcons';

const PALETTE = ['#5b6cd9', '#d9733f', '#2b9fd6', '#c99a12', '#a24fc2', '#1f9e74', '#d1477a', '#3f8f9e'];

function hashIndex(value: string, size: number) {
  let h = 0;
  for (let i = 0; i < value.length; i++) h = (h * 31 + value.charCodeAt(i)) >>> 0;
  return h % size;
}

export function chipColor(value: string) {
  return PALETTE[hashIndex(value.trim().toUpperCase(), PALETTE.length)];
}

/** Wraps every case-insensitive match of `query` in a highlight. */
export function Highlight({ text, query }: { text: string | null | undefined; query?: string }) {
  const value = text ?? '';
  const q = query?.trim();
  if (!q || !value) return <>{value}</>;
  const lower = value.toLowerCase();
  const needle = q.toLowerCase();
  const parts: ReactNode[] = [];
  let from = 0;
  let at = lower.indexOf(needle);
  while (at !== -1) {
    if (at > from) parts.push(value.slice(from, at));
    parts.push(
      <mark
        key={at}
        className="rounded-[3px] px-0.5"
        style={{ backgroundColor: 'var(--color-warning-bg)', color: 'var(--text-primary)', boxShadow: 'inset 0 -1px 0 var(--color-warning)' }}
      >
        {value.slice(at, at + needle.length)}
      </mark>,
    );
    from = at + needle.length;
    at = lower.indexOf(needle, from);
  }
  if (from < value.length) parts.push(value.slice(from));
  return <>{parts}</>;
}

/** Soft category badge, coloured by its value. `variant="outline"` for a secondary column. */
export function ValueChip({
  value, query, icon, variant = 'soft', color,
}: {
  value: string | null | undefined;
  query?: string;
  icon?: IconName;
  variant?: 'soft' | 'outline';
  /** Force a colour (e.g. a state colour token) instead of the value-based one. */
  color?: string;
}) {
  if (!value) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
  const c = color ?? chipColor(value);
  return (
    <span
      className="inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-[11.5px] font-medium leading-5"
      style={{
        color: `color-mix(in srgb, ${c} 80%, var(--text-primary))`,
        backgroundColor: variant === 'soft' ? `color-mix(in srgb, ${c} 13%, transparent)` : 'transparent',
        border: `1px solid color-mix(in srgb, ${c} ${variant === 'soft' ? 22 : 45}%, transparent)`,
      }}
      title={value}
    >
      {icon && <Icon name={icon} size={12} />}
      <span className="truncate"><Highlight text={value} query={query} /></span>
    </span>
  );
}

/** Monospace code pill — employee ID, document number, UAN. */
export function CodePill({ value, query, tone = 'neutral' }: { value: string | null | undefined; query?: string; tone?: 'neutral' | 'missing' }) {
  if (!value) {
    return tone === 'missing'
      ? <span className="inline-flex rounded-md px-2 py-0.5 text-[11px] font-medium" style={{ backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning)' }}>Missing</span>
      : <span style={{ color: 'var(--text-muted)' }}>—</span>;
  }
  return (
    <span
      className="inline-block max-w-[7rem] truncate whitespace-nowrap rounded-md border px-1.5 py-0.5 align-middle font-mono text-[11.5px]"
      style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}
      title={value}
    >
      <Highlight text={value} query={query} />
    </span>
  );
}

/** Initials avatar + name, with an optional muted second line. */
export function PersonCell({ name, sub, query }: { name: string; sub?: ReactNode; query?: string }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';
  const c = chipColor(name);
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <span
        aria-hidden
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold"
        style={{ backgroundColor: `color-mix(in srgb, ${c} 16%, transparent)`, color: `color-mix(in srgb, ${c} 85%, var(--text-primary))` }}
      >
        {initials}
      </span>
      <span className="min-w-0">
        <span className="block truncate font-medium" style={{ color: 'var(--text-primary)' }}>
          <Highlight text={name} query={query} />
        </span>
        {sub && <span className="block truncate text-[11.5px]" style={{ color: 'var(--text-muted)' }}>{sub}</span>}
      </span>
    </span>
  );
}

/** Yes / No flag as a small badge (✓ On file / Missing). */
export function FlagChip({ on, onLabel = 'On file', offLabel = 'Missing' }: { on: boolean; onLabel?: string; offLabel?: string }) {
  return (
    <span
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-medium"
      style={on
        ? { backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)' }
        : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
    >
      <Icon name={on ? 'check' : 'minus'} size={12} />
      {on ? onLabel : offLabel}
    </span>
  );
}
