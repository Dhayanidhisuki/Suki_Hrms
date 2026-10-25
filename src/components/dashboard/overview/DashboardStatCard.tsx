/**
 * Stat card for the home dashboard only — mirrors the clean "label / big
 * number / blue hint" card from the login page's brand preview (HrmsTablet
 * in src/app/login/page.tsx). Deliberately not KPICard: that component is
 * shared across every other module and keeps its multi-tone icon-chip style
 * there, so this stays scoped to the home dashboard rather than reskinning
 * the whole app.
 */

import Link from 'next/link';
import { AnimatedCountUp } from '@/components/ui/AnimatedCountUp';

const CARD_CLASS =
  'relative block overflow-hidden rounded-2xl border p-4 transition-all duration-200 hover:-translate-y-0.5';
const CARD_STYLE = {
  background:
    'linear-gradient(135deg, color-mix(in srgb, var(--primary) 10%, var(--bg-card)) 0%, var(--bg-card) 88%)',
  borderColor: 'color-mix(in srgb, var(--primary) 14%, var(--border-main))',
  boxShadow:
    '0 6px 18px -8px color-mix(in srgb, var(--primary) 38%, transparent), 0 1px 2px rgba(16,24,40,0.05)',
} as const;

export function DashboardStatCard({
  label,
  value,
  count,
  format,
  hint,
  href,
  onClick,
}: {
  label: string;
  value: string | number;
  /** Animate to this number and render it through `format`. */
  count?: number;
  format?: (n: number) => string;
  /** Short highlighted line under the value, e.g. "93% marked". */
  hint?: React.ReactNode;
  /** Where the card drills to on click — the screen owning this KPI's data. */
  href?: string;
  /** Opens a drill-down dialog instead of navigating (takes precedence over href). */
  onClick?: () => void;
}) {
  const accent = (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute right-0 top-0 h-[44px] w-[64px] rounded-bl-[24px]"
      style={{ backgroundColor: 'color-mix(in srgb, var(--primary) 9%, transparent)' }}
    />
  );
  const body = (
    <>
      {accent}
      <p className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
        {label}
      </p>
      <p
        className="mt-1 text-[22px] font-bold leading-tight tabular-nums"
        style={{ color: 'var(--text-primary)' }}
      >
        {count !== undefined ? <AnimatedCountUp value={count} format={format} /> : value}
      </p>
      {hint && (
        <p className="mt-1 truncate text-[11.5px] font-medium" style={{ color: 'var(--primary)' }}>
          {hint}
        </p>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={`Show ${label} details`}
        className={`${CARD_CLASS} w-full cursor-pointer text-left`}
        style={CARD_STYLE}
      >
        {body}
      </button>
    );
  }
  if (href) {
    return (
      <Link
        href={href}
        title={`Open ${label}`}
        className={CARD_CLASS}
        style={CARD_STYLE}
      >
        {body}
      </Link>
    );
  }
  return <div className={CARD_CLASS} style={CARD_STYLE}>{body}</div>;
}
