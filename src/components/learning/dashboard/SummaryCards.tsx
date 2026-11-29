'use client';

import Link from 'next/link';
import { CircleCheck, Clock, Hourglass, ListChecks, Target, TriangleAlert } from 'lucide-react';
import type { ActivitySeries } from '@/lib/learning/dashboardExtras';
import { Bar, Chip, KpiTile, SERIES, SkeletonBlock, TONE_SOLID } from './parts';

export interface SummaryData {
  skillsMetPct: number;
  skillGapsOpen: number;
  skillPairs: number;
  activeLearners: number;
  coursesCompletedThisMonth: number;
  avgTestScore: number | null;
  testsSubmittedThisMonth: number;
  testReviewsPending: number;
  signOffsPending: number;
  skillLevelsExpiringSoon: number;
  skillLevelsExpired: number;
  activity: ActivitySeries | null;
}

/** Where the open gaps sit — from the skill matrix, when it has loaded. */
export interface GapSpread { departments: number; top: { name: string; total: number } | null }

const fmt = (n: number) => (Math.round(n * 10) / 10).toLocaleString('en-IN');
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;
const GRID = 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6';

function Dot({ color }: { color: string }) {
  return <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden />;
}

/** The six KPI tiles above the tabs. */
export default function SummaryCards({ data, loading, gapSpread }: { data: SummaryData | null; loading: boolean; gapSpread?: GapSpread | null }) {
  if (loading && !data) {
    return (
      <div className={GRID}>
        {[0, 1, 2, 3, 4, 5].map((i) => <SkeletonBlock key={i} className="h-[176px]" />)}
      </div>
    );
  }
  const d = data;
  const met = d?.skillsMetPct ?? 0;
  const metTone = met >= 80 ? 'success' : met >= 50 ? 'warning' : 'danger';
  const metCount = d ? Math.max(0, d.skillPairs - d.skillGapsOpen) : 0;
  const gaps = d?.skillGapsOpen ?? 0;
  const month = d?.activity?.month.at(-1) ?? null;
  const monthLabel = month?.label ?? new Date().toLocaleString('en-IN', { month: 'short' });
  const online = month?.online ?? 0;
  const classroom = month?.classroom ?? 0;
  const tests = d?.testReviewsPending ?? 0;
  const checks = d?.signOffsPending ?? 0;
  const expiring = d?.skillLevelsExpiringSoon ?? 0;
  const expired = d?.skillLevelsExpired ?? 0;

  return (
    <div className={GRID}>
      <KpiTile
        label="Skill requirements met"
        icon={<Target />}
        tone={d?.skillPairs ? metTone : 'accent'}
        value={d?.skillPairs ? `${met}%` : '—'}
        footer={d?.skillPairs ? `${metCount.toLocaleString('en-IN')} of ${plural(d.skillPairs, 'requirement')} at job level` : 'No skill requirements set yet'}
      >
        <Bar pct={met} color={TONE_SOLID[metTone]} />
      </KpiTile>

      <KpiTile
        label="Open skill gaps"
        icon={<TriangleAlert />}
        tone={gaps ? 'warning' : 'success'}
        value={d ? gaps.toLocaleString('en-IN') : '—'}
        footer={gaps === 0 ? 'Every requirement met' : gapSpread?.top ? `Most in ${gapSpread.top.name} (${gapSpread.top.total})` : undefined}
      >
        {gaps > 0 && gapSpread && gapSpread.departments > 0 && (
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Across {plural(gapSpread.departments, 'department')}</p>
        )}
      </KpiTile>

      <KpiTile
        label={`Training hours (${monthLabel})`}
        icon={<Clock />}
        tone="info"
        value={month ? fmt(online + classroom) : '—'}
        suffix="hrs"
        footer="Online learning time + classroom attendance"
      >
        <div className="flex flex-wrap gap-1.5">
          <span className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-semibold tabular-nums" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
            <Dot color={SERIES.online} />Online {fmt(online)}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-semibold tabular-nums" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
            <Dot color={SERIES.classroom} />Classroom {fmt(classroom)}
          </span>
        </div>
      </KpiTile>

      <KpiTile
        label={`Courses completed (${monthLabel})`}
        icon={<CircleCheck />}
        tone="success"
        value={d ? d.coursesCompletedThisMonth.toLocaleString('en-IN') : '—'}
        footer={d?.avgTestScore != null ? `Avg test score ${d.avgTestScore}% · ${plural(d.testsSubmittedThisMonth, 'test')}` : 'No tests submitted this month'}
      >
        <Chip tone="accent">{plural(d?.activeLearners ?? 0, 'learner')} on courses</Chip>
      </KpiTile>

      <KpiTile
        label="Pending reviews"
        icon={<ListChecks />}
        tone="accent"
        footer={tests + checks ? `${(tests + checks).toLocaleString('en-IN')} total to process` : 'Nothing waiting'}
        footerTone={tests + checks ? 'accent' : undefined}
      >
        <div className="space-y-2 pt-1">
          {([
            ['Tests waiting review', tests, '/approvals/learning/test-review'],
            ['Practical checks', checks, '/approvals/learning/practical-signoff'],
          ] as const).map(([label, n, href]) => (
            <Link key={href} href={href} className="group flex items-center justify-between gap-2 text-xs">
              <span className="group-hover:underline" style={{ color: 'var(--text-secondary)' }}>{label}</span>
              <span
                className="inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 text-xs font-bold tabular-nums"
                style={{ backgroundColor: n ? 'var(--primary-light)' : 'var(--bg-subtle)', color: n ? 'var(--primary)' : 'var(--text-muted)' }}
              >
                {n}
              </span>
            </Link>
          ))}
        </div>
      </KpiTile>

      <KpiTile
        label="Levels expiring"
        icon={<Hourglass />}
        tone={expiring ? 'warning' : 'success'}
        corner={expiring ? <Chip tone="warning">Action needed</Chip> : undefined}
        value={d ? expiring.toLocaleString('en-IN') : '—'}
        footer={expired ? <><TriangleAlert aria-hidden />{plural(expired, 'level')} already expired</> : 'None expired'}
        footerTone={expired ? 'danger' : undefined}
      >
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Due within 30 days</p>
      </KpiTile>
    </div>
  );
}
