/**
 * Panel chrome shared by every tile on the overview dashboard: the card, its
 * title/caption row, and the empty state a panel falls back to when its slice
 * of /api/dashboard/overview came back with nothing in it.
 *
 * The empty state is deliberate — panels show "no data yet" rather than
 * sample figures, so a demo never puts numbers on screen the database can't
 * back up.
 */

export function Panel({
  title,
  caption,
  action,
  children,
  className = '',
  bare = false,
}: {
  title: string;
  caption?: string;
  /** Optional control on the header row (e.g. a date picker). */
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  /** No card of its own — for a panel placed inside a shared container. */
  bare?: boolean;
}) {
  return (
    <section className={`${bare ? '' : 'card p-5 '}flex flex-col ${className}`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
          {title}
        </h2>
        <div className="flex items-center gap-3">
          {caption && (
            <span className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              {caption}
            </span>
          )}
          {action}
        </div>
      </div>
      {children}
    </section>
  );
}

import Link from 'next/link';

export function PanelEmpty({
  message,
  href,
  linkLabel,
}: {
  message: string;
  /** Optional destination — turns the dead-end empty box into a way forward. */
  href?: string;
  linkLabel?: string;
}) {
  return (
    <div
      className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-dashed px-4 py-10 text-center text-[12.5px]"
      style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}
    >
      <span>{message}</span>
      {href ? (
        <Link
          href={href}
          className="font-semibold transition-colors hover:underline"
          style={{ color: 'var(--primary)' }}
        >
          {linkLabel ?? 'Open'} →
        </Link>
      ) : null}
    </div>
  );
}

export function Row({
  label,
  value,
  muted = false,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  muted?: boolean;
}) {
  return (
    <div
      className="flex items-center justify-between gap-3 border-b py-2.5 text-[12.5px] last:border-b-0"
      style={{ borderColor: 'var(--border-main)' }}
    >
      <span style={{ color: muted ? 'var(--text-muted)' : 'var(--text-muted)' }}>{label}</span>
      <span className="font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
        {value}
      </span>
    </div>
  );
}
