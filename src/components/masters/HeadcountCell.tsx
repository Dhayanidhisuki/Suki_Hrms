/** "current / sanctioned" with a short / over / Full badge — the same cell on Departments and Sub Departments. */
export default function HeadcountCell({ current, sanctioned }: { current: number; sanctioned: number | null }) {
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
