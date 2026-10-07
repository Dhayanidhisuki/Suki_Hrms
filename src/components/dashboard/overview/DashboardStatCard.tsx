/**
 * Stat card for the home dashboard only — mirrors the clean "label / big
 * number / blue hint" card from the login page's brand preview (HrmsTablet
 * in src/app/login/page.tsx). Deliberately not KPICard: that component is
 * shared across every other module and keeps its multi-tone icon-chip style
 * there, so this stays scoped to the home dashboard rather than reskinning
 * the whole app.
 */

import { AnimatedCountUp } from '@/components/ui/AnimatedCountUp';

export function DashboardStatCard({
  label,
  value,
  count,
  format,
  hint,
}: {
  label: string;
  value: string | number;
  /** Animate to this number and render it through `format`. */
  count?: number;
  format?: (n: number) => string;
  /** Short highlighted line under the value, e.g. "93% marked". */
  hint?: React.ReactNode;
}) {
  return (
    <div className="card p-4">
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
    </div>
  );
}
