'use client';

/**
 * Small inputs for the Leave Policy page — a number box with its unit, a row
 * of choice cards, a tick row with an explanation. Theme tokens only, so the
 * page follows the company colour and dark mode like the rest of Masters.
 */

import type { ReactNode } from 'react';

const box = {
  backgroundColor: 'var(--bg-card)',
  color: 'var(--text-primary)',
  borderColor: 'var(--border-main)',
} as const;

export function Label({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="mb-1.5">
      <div className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>{children}</div>
      {hint && <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{hint}</div>}
    </div>
  );
}

export function Hint({ children }: { children: ReactNode }) {
  return <div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>{children}</div>;
}

/** Number box; '' = blank (no limit). */
export function NumberUnit({
  value,
  onChange,
  unit,
  placeholder,
  step = 'any',
  min = 0,
  id,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  unit?: string;
  placeholder?: string;
  step?: string;
  min?: number;
  id?: string;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-stretch overflow-hidden rounded-xl border" style={box}>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        step={step}
        min={min}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="w-full min-w-0 bg-transparent px-3 py-2 text-sm outline-none disabled:opacity-60"
        style={{ color: 'var(--text-primary)' }}
      />
      {unit && (
        <span className="flex items-center whitespace-nowrap px-3 text-xs" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>
          {unit}
        </span>
      )}
    </div>
  );
}

export function Select({
  value,
  onChange,
  options,
  id,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  id?: string;
}) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" style={box}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/**
 * One short choice out of a few, as a compact segmented bar. `title` is the
 * long wording, shown on hover. Inside a disabled fieldset it greys out.
 */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; title?: string }[];
  /** Read out for the group (screen readers). */
  label: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex max-w-full flex-wrap gap-0.5 rounded-xl border p-0.5"
      style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            title={o.title}
            onClick={() => onChange(o.value)}
            className="rounded-[10px] px-3 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60"
            style={
              on
                ? { backgroundColor: 'var(--bg-card)', color: 'var(--primary)', boxShadow: '0 1px 2px rgb(15 23 42 / 0.12), inset 0 0 0 1px var(--primary)' }
                : { color: 'var(--text-secondary)' }
            }
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** One choice out of a few, each with a line of explanation. */
export function ChoiceCards<T extends string>({
  name,
  value,
  onChange,
  options,
}: {
  name: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; hint?: string }[];
}) {
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <label
            key={o.value}
            className="flex cursor-pointer items-start gap-2 rounded-xl border px-3 py-2"
            style={{ borderColor: on ? 'var(--primary)' : 'var(--border-main)', backgroundColor: on ? 'var(--primary-light)' : 'var(--bg-card)' }}
          >
            <input type="radio" name={name} checked={on} onChange={() => onChange(o.value)} className="mt-1" style={{ accentColor: 'var(--primary)' }} />
            <span>
              <span className="block text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{o.label}</span>
              {o.hint && <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>{o.hint}</span>}
            </span>
          </label>
        );
      })}
    </div>
  );
}

/** A tick with a bold line and an explanation under it. */
export function TickRow({ checked, onChange, title, hint, children }: { checked: boolean; onChange: (v: boolean) => void; title: string; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className="rounded-xl border px-3 py-2.5" style={{ borderColor: checked ? 'var(--primary-subtle)' : 'var(--border-main)' }}>
      <label className="flex cursor-pointer items-start gap-2.5">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 h-4 w-4" style={{ accentColor: 'var(--primary)' }} />
        <span>
          <span className="block text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{title}</span>
          {hint && <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>{hint}</span>}
        </span>
      </label>
      {checked && children && <div className="mt-2.5 pl-6">{children}</div>}
    </div>
  );
}

/** Pick several from a list, shown as pills; none picked = everyone. */
export function Pills({ values, onChange, options, emptyLabel = 'Everyone' }: { values: string[]; onChange: (v: string[]) => void; options: { value: string; label: string }[]; emptyLabel?: string }) {
  const toggle = (v: string) => onChange(values.includes(v) ? values.filter((x) => x !== v) : [...values, v]);
  return (
    <div className="flex flex-wrap gap-1.5">
      <button
        type="button"
        onClick={() => onChange([])}
        className="rounded-full border px-3 py-1 text-xs"
        style={values.length === 0 ? { backgroundColor: 'var(--primary)', borderColor: 'var(--primary)', color: '#fff' } : { borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
      >
        {emptyLabel}
      </button>
      {options.map((o) => {
        const on = values.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => toggle(o.value)}
            className="rounded-full border px-3 py-1 text-xs"
            style={on ? { backgroundColor: 'var(--primary)', borderColor: 'var(--primary)', color: '#fff' } : { borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Box({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="rounded-xl border p-3.5" style={{ borderColor: 'var(--border-main)' }}>
      <div className="mb-2.5">
        <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</div>
        {hint && <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{hint}</div>}
      </div>
      {children}
    </div>
  );
}
