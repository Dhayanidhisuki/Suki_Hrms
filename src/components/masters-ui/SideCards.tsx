'use client';

/**
 * Shared pieces for the redesigned Masters pages (2026-11-28): the right-hand
 * "In plain words" and "Try it" cards, a row of big current values, and a
 * coloured band strip for slabs. Theme tokens only — follows the company
 * colour and dark mode. Display only: nothing here saves anything.
 */

import type { ReactNode } from 'react';

const card = { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' } as const;

/** The right-hand column next to a page's main card; stacks under it on small screens. */
export function WithSide({ side, children }: { side?: ReactNode; children: ReactNode }) {
  if (!side) return <>{children}</>;
  return (
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0 space-y-4">{children}</div>
      <div className="min-w-0 space-y-4">{side}</div>
    </div>
  );
}

export function SideCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border p-4" style={card}>
      <h3 className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h3>
      {children}
    </div>
  );
}

/** "In plain words": the saved (or unsaved) rule as short sentences. */
export function PlainWords({ items, title = 'In plain words' }: { items: ReactNode[]; title?: string }) {
  const shown = items.filter(Boolean);
  return (
    <SideCard title={title}>
      {shown.length === 0 ? (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Nothing set yet.</p>
      ) : (
        <ul className="list-disc space-y-1.5 pl-4 text-sm" style={{ color: 'var(--text-secondary)' }}>
          {shown.map((t, i) => <li key={i}>{t}</li>)}
        </ul>
      )}
    </SideCard>
  );
}

/** "Try it": a small calculator. Inputs are never saved. */
export function TryIt({ children, note }: { children: ReactNode; note?: ReactNode }) {
  return (
    <SideCard title="Try it">
      <div className="space-y-2">{children}</div>
      <p className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>{note ?? 'Example only — nothing here is saved.'}</p>
    </SideCard>
  );
}

export function TryInput({ label, value, onChange, prefix, suffix }: { label: string; value: string; onChange: (v: string) => void; prefix?: string; suffix?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{label}</span>
      <span className="flex items-stretch overflow-hidden rounded-lg border" style={card}>
        {prefix && <span className="flex items-center px-2.5 text-xs" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>{prefix}</span>}
        <input type="number" inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} className="w-full min-w-0 bg-transparent px-2.5 py-1.5 text-sm outline-none" style={{ color: 'var(--text-primary)' }} />
        {suffix && <span className="flex items-center whitespace-nowrap px-2.5 text-xs" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>{suffix}</span>}
      </span>
    </label>
  );
}

export function CalcRow({ label, value, strong }: { label: ReactNode; value: ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-dashed py-1.5 text-sm last:border-0" style={{ borderColor: 'var(--border-main)' }}>
      <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
      <span className={strong ? 'font-semibold' : 'font-medium'} style={{ color: 'var(--text-primary)' }}>{value}</span>
    </div>
  );
}

/** Big current values, e.g. Employee 12% · Employer 12% · Ceiling ₹15,000. */
export function StatTiles({ items }: { items: { label: string; value: ReactNode; hint?: ReactNode }[] }) {
  return (
    <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      {items.map((s) => (
        <div key={s.label} className="rounded-lg px-3 py-2.5" style={{ backgroundColor: 'var(--bg-subtle)' }}>
          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{s.label}</div>
          <div className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>{s.value}</div>
          {s.hint && <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{s.hint}</div>}
        </div>
      ))}
    </div>
  );
}

const BAND_COLOURS = ['var(--text-muted)', 'var(--primary)', 'var(--color-success)', 'var(--color-warning)', 'var(--color-danger)', 'var(--color-info, var(--primary))'];

/** Slabs drawn as one strip of coloured bands; `weight` sets each band's width. */
export function Bands({ bands }: { bands: { label: string; weight: number }[] }) {
  if (bands.length === 0) return null;
  return (
    <div className="flex h-9 overflow-hidden rounded-lg text-[11px] font-medium text-white">
      {bands.map((b, i) => (
        <div
          key={i}
          className="flex min-w-0 items-center justify-center truncate px-1.5"
          style={{ flex: Math.max(1, b.weight), backgroundColor: BAND_COLOURS[i % BAND_COLOURS.length], borderRight: '2px solid var(--bg-card)' }}
          title={b.label}
        >
          <span className="truncate">{b.label}</span>
        </div>
      ))}
    </div>
  );
}

export function Card({ title, right, children, className = '' }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-xl border p-4 ${className}`} style={card}>
      {(title || right) && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {title && <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h2>}
          <span className="flex-1" />
          {right}
        </div>
      )}
      {children}
    </div>
  );
}

export const inr = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');
