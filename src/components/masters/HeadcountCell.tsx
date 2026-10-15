/**
 * Staffing against the sanctioned headcount. Two looks, same data:
 * - variant="count" (default): "current / sanctioned" with a short / over / Full badge —
 *   Designations and Sub Departments.
 * - variant="progress": a percentage with a slim progress bar (62% ▬▬▬▬▭) — Departments. The bar
 *   is the theme accent while positions are open, green when full, red when over-staffed; the exact
 *   figures and the short/over note are in the tooltip and the muted count beside the bar.
 */
export default function HeadcountCell({
  current,
  sanctioned,
  variant = 'count',
}: {
  current: number;
  sanctioned: number | null;
  variant?: 'count' | 'progress';
}) {
  if (variant === 'count') return <CountCell current={current} sanctioned={sanctioned} />;
  // Nothing sanctioned to measure against (unset, or a zero budget): no percentage to draw.
  if (sanctioned == null || sanctioned <= 0) {
    return (
      <span className="tabular-nums" style={{ color: 'var(--text-primary)' }} title={sanctioned === 0 ? 'Sanctioned headcount is 0' : 'No sanctioned headcount set'}>
        {current} / {sanctioned ?? '—'}
      </span>
    );
  }

  const percent = Math.round((current / sanctioned) * 100);
  const shortBy = sanctioned - current;
  const state = shortBy < 0 ? 'over' : shortBy === 0 ? 'full' : 'open';
  const fill = state === 'over' ? 'var(--color-danger)' : state === 'full' ? 'var(--color-success)' : 'var(--primary)';
  const note =
    state === 'over'
      ? `${-shortBy} over the sanctioned headcount`
      : state === 'full'
        ? 'Fully staffed'
        : current === 0
          ? `Fully vacant — ${shortBy} position${shortBy === 1 ? '' : 's'} open`
          : `${shortBy} position${shortBy === 1 ? '' : 's'} still open`;

  return (
    <div className="flex items-center gap-3" title={`${current} of ${sanctioned} sanctioned — ${note}`}>
      {/* Fixed-width, equal-width digits so every bar starts at the same x. */}
      <span className="w-10 shrink-0 text-sm tabular-nums" style={{ color: state === 'over' ? 'var(--color-danger-text)' : 'var(--text-primary)' }}>
        {percent}%
      </span>
      <span
        className="h-1.5 w-24 shrink-0 overflow-hidden rounded-full"
        style={{ backgroundColor: 'var(--bg-hover)' }}
        role="progressbar"
        aria-valuenow={Math.min(percent, 100)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`Headcount ${current} of ${sanctioned}`}
      >
        <span className="block h-full rounded-full transition-[width] duration-500 ease-out" style={{ width: `${Math.min(percent, 100)}%`, backgroundColor: fill }} />
      </span>
      <span className="whitespace-nowrap text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
        {current}/{sanctioned}
      </span>
    </div>
  );
}

/** "current / sanctioned" with a short / over / Full badge. */
function CountCell({ current, sanctioned }: { current: number; sanctioned: number | null }) {
  if (sanctioned == null) {
    return (
      <span className="tabular-nums" style={{ color: 'var(--text-primary)' }}>
        {current} / —
      </span>
    );
  }
  const shortBy = sanctioned - current;
  const badge =
    current === 0 && shortBy > 0
      ? {
          text: `${shortBy} short — vacant`,
          bg: 'var(--color-danger-bg)',
          fg: 'var(--color-danger-text)',
          title: `Fully vacant — no one currently staffed against the sanctioned headcount of ${sanctioned}`,
        }
      : shortBy > 0
      ? {
          text: `${shortBy} short`,
          bg: 'var(--color-warning-bg)',
          fg: 'var(--color-warning-text)',
          title: `${shortBy} position${shortBy === 1 ? '' : 's'} still open against the sanctioned headcount`,
        }
      : shortBy < 0
        ? {
            text: `${-shortBy} over`,
            bg: 'var(--color-danger-bg)',
            fg: 'var(--color-danger-text)',
            title: 'Currently staffed above the sanctioned headcount',
          }
        : { text: 'Full', bg: 'var(--color-success-bg)', fg: 'var(--color-success-text)', title: undefined };

  return (
    <div className="flex items-center gap-2">
      {/* Fixed-width, equal-width digits so the badge starts at the same x on every row. */}
      <span className="inline-block min-w-[5rem] whitespace-nowrap tabular-nums" style={{ color: 'var(--text-primary)' }}>
        {current} / {sanctioned}
      </span>
      <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: badge.bg, color: badge.fg }} title={badge.title}>
        {badge.text}
      </span>
    </div>
  );
}
