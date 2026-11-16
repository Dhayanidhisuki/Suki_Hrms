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

import { useState, type ReactNode } from 'react';
import { useEmployeeDirectory, nameKey } from '@/hooks/useEmployeeDirectory';
import Icon, { type IconName } from '@/components/layout/NavIcons';
import { chipColor } from '@/lib/chipColor';

export { chipColor };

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

interface PersonCellProps {
  name: string;
  sub?: ReactNode;
  query?: string;
  /** Photo URL when the row already has it; `null` = known to have none (skips the lookup). */
  photo?: string | null;
  /** Finds the employee's photo in the shared employee directory. */
  employeeId?: number | null;
  employeeCode?: string | null;
  /** Fall back to matching the name (only names no other employee shares). Off for candidates / visitors. */
  matchByName?: boolean;
}

/** Profile photo (or initials when there's none) + name, with an optional muted second line. */
export function PersonCell({ name, sub, query, photo, employeeId, employeeCode, matchByName = false }: PersonCellProps) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';
  const c = chipColor(name);
  const wantsLookup = photo === undefined && (!!employeeId || !!employeeCode || matchByName);
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      {wantsLookup
        ? <DirectoryAvatar name={name} initials={initials} color={c} employeeId={employeeId} employeeCode={employeeCode} matchByName={matchByName} />
        : <AvatarDisc name={name} initials={initials} color={c} photo={photo ?? null} />}
      <span className="min-w-0">
        <span className="block truncate font-medium" style={{ color: 'var(--text-primary)' }}>
          <Highlight text={name} query={query} />
        </span>
        {sub && <span className="block truncate text-[11.5px]" style={{ color: 'var(--text-muted)' }}>{sub}</span>}
      </span>
    </span>
  );
}

/** 28px round avatar: the photo, or tinted initials when there's none or it fails to load. */
function AvatarDisc({ name, initials, color, photo }: { name: string; initials: string; color: string; photo: string | null }) {
  const [broken, setBroken] = useState<string | null>(null);
  if (photo && broken !== photo) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- photo served by our own API route, arbitrary size
      <img
        src={photo}
        alt=""
        title={name}
        loading="lazy"
        onError={() => setBroken(photo)}
        className="h-7 w-7 shrink-0 rounded-full object-cover"
        style={{ boxShadow: '0 0 0 1px var(--border-main)' }}
      />
    );
  }
  return (
    <span
      aria-hidden
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold"
      style={{ backgroundColor: `color-mix(in srgb, ${color} 16%, transparent)`, color: `color-mix(in srgb, ${color} 85%, var(--text-primary))` }}
    >
      {initials}
    </span>
  );
}

/** Avatar whose photo comes from the shared employee directory (by id, then code, then unique name). */
function DirectoryAvatar({ name, initials, color, employeeId, employeeCode, matchByName }: {
  name: string; initials: string; color: string; employeeId?: number | null; employeeCode?: string | null; matchByName: boolean;
}) {
  const dir = useEmployeeDirectory();
  const emp = (employeeId ? dir.byId.get(employeeId) : undefined)
    ?? (employeeCode ? dir.byCode.get(employeeCode) : undefined)
    ?? (matchByName ? dir.byName.get(nameKey(name)) : undefined);
  return <AvatarDisc name={name} initials={initials} color={color} photo={emp?.photo ?? null} />;
}

/**
 * For tables that draw their own avatar: shows the employee's profile photo
 * (from the shared employee directory) at `size` px, else the page's own
 * avatar passed as `children`.
 */
export function PersonPhoto({ employeeId, employeeCode, name, size, children }: {
  employeeId?: number | null; employeeCode?: string | null; name?: string; size: number; children: ReactNode;
}) {
  const dir = useEmployeeDirectory();
  const [broken, setBroken] = useState<string | null>(null);
  const emp = (employeeId ? dir.byId.get(employeeId) : undefined)
    ?? (employeeCode ? dir.byCode.get(employeeCode) : undefined)
    ?? (name ? dir.byName.get(nameKey(name)) : undefined);
  const photo = emp?.photo;
  if (!photo || broken === photo) return <>{children}</>;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- photo served by our own API route, arbitrary size
    <img
      src={photo}
      alt=""
      title={name}
      loading="lazy"
      onError={() => setBroken(photo)}
      className="shrink-0 rounded-full object-cover"
      style={{ width: size, height: size, boxShadow: '0 0 0 1px var(--border-main)' }}
    />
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
