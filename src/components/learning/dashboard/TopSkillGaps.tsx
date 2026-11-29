'use client';

import Link from 'next/link';
import type { TopGap } from './derive';
import { Bar, CardLink, Chip, DashCard, EmptyLine, SkeletonBlock, TONE_SOLID } from './parts';

/** Skills with the most people below the required level — assign training from the skill grid. */
export default function TopSkillGaps({ rows, loading, available }: { rows: TopGap[]; loading: boolean; available: boolean }) {
  const max = Math.max(1, ...rows.map((r) => r.short));
  return (
    <DashCard
      title="Top skill gaps"
      subtitle="Ranked by people below the required level"
      actions={<CardLink href="/learning/skill-matrix">View all skills</CardLink>}
    >
      {loading && rows.length === 0 ? (
        <SkeletonBlock className="h-56" />
      ) : !available ? (
        <EmptyLine>The skill matrix is not available right now.</EmptyLine>
      ) : rows.length === 0 ? (
        <EmptyLine>No open skill gaps — everyone meets the level their job needs.</EmptyLine>
      ) : (
        <ol className="space-y-4">
          {rows.map((g, i) => (
            <li key={g.skillId}>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold tabular-nums" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>{i + 1}</span>
                  <span className="truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{g.name}</span>
                  <Chip tone="neutral">{g.category}</Chip>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <span className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    {g.short} short
                    {g.critical > 0 && <span title="Two or more levels below the required level" style={{ color: 'var(--color-danger-text)' }}> · {g.critical} critical</span>}
                  </span>
                  <Link href="/learning/skill-grid" className="font-semibold hover:underline" style={{ color: 'var(--primary)' }}>Assign</Link>
                </div>
              </div>
              <Bar className="mt-2 h-2" pct={(g.short / max) * 100} color={g.critical > 0 ? TONE_SOLID.danger : TONE_SOLID.warning} />
            </li>
          ))}
        </ol>
      )}
    </DashCard>
  );
}
