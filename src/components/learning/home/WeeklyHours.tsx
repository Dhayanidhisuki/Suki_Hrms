/**
 * Weekly online learning hours, last 8 weeks — one series, so no legend (the
 * card title names it). Hover shows the value; a table carries it for screen readers.
 */

'use client';

import { fmtDate, type Home } from './HomeParts';

export default function WeeklyHours({ weeks }: { weeks: Home['weeks'] }) {
  const max = Math.max(1, ...weeks.map((w) => w.hours));
  return (
    <div>
      <div className="flex h-32 items-end gap-1.5" role="img" aria-label="Online learning hours per week, last 8 weeks">
        {weeks.map((w, i) => (
          <div key={w.weekOf} className="group relative flex h-full flex-1 flex-col justify-end">
            <span className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold opacity-0 transition-opacity duration-150 group-hover:opacity-100"
              style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-card)' }}>
              {w.hours} h
            </span>
            <div className="w-full rounded-t-[4px]"
              style={{ height: `${(w.hours / max) * 100}%`, minHeight: w.hours > 0 ? 3 : 0, backgroundColor: i === weeks.length - 1 ? 'var(--primary)' : 'color-mix(in srgb, var(--primary) 45%, var(--bg-card))' }} />
          </div>
        ))}
      </div>
      <div className="mt-1 h-px w-full" style={{ backgroundColor: 'var(--border-main)' }} />
      <div className="mt-1 flex gap-1.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>
        {weeks.map((w, i) => <span key={w.weekOf} className="flex-1 truncate text-center">{i === weeks.length - 1 ? 'This wk' : fmtDate(w.weekOf)}</span>)}
      </div>
      <table className="sr-only">
        <caption>Online learning hours per week</caption>
        <thead><tr><th>Week of</th><th>Hours</th></tr></thead>
        <tbody>{weeks.map((w) => <tr key={w.weekOf}><td>{fmtDate(w.weekOf)}</td><td>{w.hours}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
