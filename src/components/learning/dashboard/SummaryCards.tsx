'use client';

import type { ReactNode } from 'react';
import { ClipboardCheck, MonitorPlay, Target, Users } from 'lucide-react';
import { Chip, SkeletonBlock } from './parts';

export interface SummaryData {
  skillsMetPct: number;
  skillGapsOpen: number;
  skillPairs: number;
  activeLearners: number;
  completionsByWeek: number[];
  enrolOverdue: number;
  classroomNominees: number;
  classroomAttended: number;
  classroomAbsent: number;
  avgTestScore: number | null;
  testReviewsPending: number;
  signOffsPending: number;
}

function Card({ icon, label, value, children }: { icon: ReactNode; label: string; value: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex min-h-[132px] flex-col rounded-2xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      <div className="flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
        <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>{icon}</span>
        {label}
      </div>
      <div className="mt-2 text-[26px] font-semibold leading-tight tabular-nums" style={{ color: 'var(--text-primary)' }}>{value}</div>
      <div className="mt-auto pt-2">{children}</div>
    </div>
  );
}

/** Four-bar sparkline: course completions per week, oldest first. */
function WeekBars({ values }: { values: number[] }) {
  const max = Math.max(1, ...values);
  return (
    <div className="flex h-7 items-end gap-1" aria-label={`Completions per week: ${values.join(', ')}`}>
      {values.map((v, i) => (
        <span
          key={i}
          title={`${i === values.length - 1 ? 'This week' : `${values.length - 1 - i} week${values.length - 1 - i > 1 ? 's' : ''} ago`}: ${v} completed`}
          className="w-2.5 rounded-sm"
          style={{ height: `${Math.max(12, (v / max) * 100)}%`, backgroundColor: v ? 'var(--primary)' : 'var(--border-main)' }}
        />
      ))}
    </div>
  );
}

/** The four summary cards above the tabs (replace the old KPI hero row). */
export default function SummaryCards({ data, loading }: { data: SummaryData | null; loading: boolean }) {
  if (loading && !data) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <SkeletonBlock key={i} className="h-[132px]" />)}
      </div>
    );
  }
  const d = data;
  const met = d?.skillsMetPct ?? 0;
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Card icon={<Target size={14} />} label="At job level" value={d && d.skillPairs ? `${met}%` : '—'}>
        <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
          <div className="h-full rounded-full" style={{ width: `${met}%`, backgroundColor: 'var(--color-success)' }} />
        </div>
        <p className="mt-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>{d?.skillGapsOpen ?? 0} open skill gaps</p>
      </Card>

      <Card icon={<MonitorPlay size={14} />} label="On online courses" value={d?.activeLearners ?? '—'}>
        <div className="flex items-end justify-between gap-2">
          <WeekBars values={d?.completionsByWeek ?? [0, 0, 0, 0]} />
          <Chip tone={d?.enrolOverdue ? 'danger' : 'neutral'}>{d?.enrolOverdue ?? 0} overdue</Chip>
        </div>
        <p className="mt-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>Completions, last 4 weeks</p>
      </Card>

      <Card icon={<Users size={14} />} label="Classroom nominees · this month" value={d?.classroomNominees ?? '—'}>
        <div className="flex flex-wrap gap-1.5">
          <Chip tone="success">{d?.classroomAttended ?? 0} attended</Chip>
          <Chip tone={d?.classroomAbsent ? 'danger' : 'neutral'}>{d?.classroomAbsent ?? 0} absent</Chip>
        </div>
      </Card>

      <Card icon={<ClipboardCheck size={14} />} label="Avg test score · this month" value={d?.avgTestScore != null ? `${d.avgTestScore}%` : '—'}>
        <div className="flex flex-wrap gap-1.5">
          <Chip tone={d?.testReviewsPending ? 'warning' : 'neutral'}>{d?.testReviewsPending ?? 0} to review</Chip>
          <Chip tone={d?.signOffsPending ? 'warning' : 'neutral'}>{d?.signOffsPending ?? 0} sign-offs</Chip>
        </div>
      </Card>
    </div>
  );
}
