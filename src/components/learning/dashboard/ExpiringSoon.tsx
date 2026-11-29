'use client';

import { useState } from 'react';
import type { ExpiringLevel } from './derive';
import { CardLink, Chip, DashCard, EmptyLine, Initials, SkeletonBlock } from './parts';

const TOP = 5;

const dateLabel = (d: Date) => d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });

/** Required skill levels whose validity runs out in the next 30 days. */
export default function ExpiringSoon({ rows, loading, available }: { rows: ExpiringLevel[]; loading: boolean; available: boolean }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, TOP);
  return (
    <DashCard
      title="Expiring soon (next 30 days)"
      subtitle="Skill levels nearing the end of their validity"
      actions={rows.length > 0 ? <Chip tone="danger">{rows.length} expiring</Chip> : undefined}
      footer={available && rows.length > 0 ? (
        <>
          {rows.length > TOP ? (
            <button type="button" onClick={() => setAll((v) => !v)} className="cursor-pointer text-xs font-semibold hover:underline" style={{ color: 'var(--primary)' }}>
              {all ? `Show first ${TOP}` : `Show all ${rows.length}`}
            </button>
          ) : <span>Validity counts from the day the level was reached</span>}
          <CardLink href="/learning/skill-grid">Open skill matrix</CardLink>
        </>
      ) : undefined}
    >
      {loading && rows.length === 0 ? (
        <SkeletonBlock className="h-56" />
      ) : !available ? (
        <EmptyLine>Skill level validity is not available right now.</EmptyLine>
      ) : rows.length === 0 ? (
        <EmptyLine>No skill levels expire in the next 30 days.</EmptyLine>
      ) : (
        <ul className="divide-y" style={{ borderColor: 'var(--border-main)' }}>
          {shown.map((r) => (
            <li key={r.key} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2.5 first:pt-0 last:pb-0" style={{ borderColor: 'var(--border-main)' }}>
              <div className="flex min-w-0 items-center gap-3">
                <Initials name={r.employeeName} />
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {r.employeeName}
                    {r.employeeCode && <span className="font-normal" style={{ color: 'var(--text-muted)' }}> · {r.employeeCode}</span>}
                  </div>
                  <div className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                    {r.skillName}
                    {r.levelName && <> · <span style={{ color: 'var(--text-secondary)' }}>{r.levelName}</span></>}
                  </div>
                </div>
              </div>
              <Chip tone={r.daysLeft <= 7 ? 'danger' : r.daysLeft <= 14 ? 'warning' : 'neutral'} title={`Valid until ${r.until.toLocaleDateString('en-IN')}`}>
                {r.daysLeft === 0 ? 'Today' : `${r.daysLeft} ${r.daysLeft === 1 ? 'day' : 'days'}`} ({dateLabel(r.until)})
              </Chip>
            </li>
          ))}
        </ul>
      )}
    </DashCard>
  );
}
