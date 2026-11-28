'use client';

import Link from 'next/link';
import { DashCard, EmptyLine } from './parts';

export interface CourseProgressRow { courseId: number; title: string; learners: number; avgProgressPct: number }

const tone = (pct: number) => (pct >= 60 ? 'var(--color-success)' : pct >= 30 ? 'var(--color-warning)' : 'var(--color-danger)');

/** Top published courses by learners, with their average progress. */
export default function CourseProgress({ rows }: { rows: CourseProgressRow[] }) {
  return (
    <DashCard
      title="Course progress"
      subtitle="Published courses with the most learners"
      actions={<Link href="/learning/course-progress" className="text-xs font-semibold" style={{ color: 'var(--primary)' }}>View all</Link>}
    >
      {rows.length === 0 ? (
        <EmptyLine>No learners on published courses yet.</EmptyLine>
      ) : (
        <ul className="divide-y" style={{ borderColor: 'var(--border-main)' }}>
          {rows.map((c) => (
            <li key={c.courseId} style={{ borderColor: 'var(--border-main)' }}>
              <Link href="/learning/course-progress" className="group grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 py-2.5">
                <span className="truncate text-sm font-medium group-hover:underline" style={{ color: 'var(--text-primary)' }}>{c.title}</span>
                <span className="text-xs font-semibold tabular-nums" style={{ color: tone(c.avgProgressPct) }}>{c.avgProgressPct}%</span>
                <span className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                  <span className="block h-full rounded-full" style={{ width: `${c.avgProgressPct}%`, backgroundColor: tone(c.avgProgressPct) }} />
                </span>
                <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>{c.learners} {c.learners === 1 ? 'learner' : 'learners'}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </DashCard>
  );
}
