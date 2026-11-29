'use client';

/**
 * Employee profile → Training → "Assigned now": everything the person has
 * on their plate that is not finished yet — online courses, classroom
 * sessions they are nominated for, and open training needs — in one place.
 * The history table below it only shows training that is already closed.
 * Read-only: existing GET endpoints.
 */

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ClipboardList, Monitor, Presentation } from 'lucide-react';
import { StatusBadge, type BadgeTone } from '@/components/ui';
import { SectionCard } from '@/components/employees/SectionCard';
import { humanizeStatus } from '@/hooks/useStatusTabs';

interface CourseRow { enrollmentId: number; employee: { id: number } | null; course: { title: string; mandatory: boolean }; status: string; progressPct: number; dueDate: string | null; overdue: boolean }
interface ScheduleRow { id: number; title: string | null; scheduledDate: string | null; startTime: string | null; status: string | null; trainingProgram: { name: string } | null }
interface NominationRow { trainingScheduleId: number; status: string }
interface NeedRow { id: number; status: string; priority: string; skillId: number | null; competencyId: number | null; trainingProgramId: number | null; source: string }
interface Named { id: number; name: string }

const OPEN_NEED = new Set(['DRAFT', 'SUBMITTED', 'PENDING', 'APPROVED', 'RETURNED', 'PLANNED']);
const LIVE_NOMINATION = new Set(['PENDING', 'APPROVED', 'NOMINATED', 'RETURNED']);
const CLOSED_SESSION = new Set(['COMPLETED', 'CANCELLED']);
const TONE: Record<string, BadgeTone> = {
  APPROVED: 'success', NOMINATED: 'success', IN_PROGRESS: 'info', ENROLLED: 'neutral', PENDING: 'warning', SUBMITTED: 'warning',
  RETURNED: 'warning', PLANNED: 'info', DRAFT: 'neutral',
};

const getJson = <T,>(url: string): Promise<T | null> =>
  fetch(url).then((r) => (r.ok ? (r.json() as Promise<T>) : null)).catch(() => null);
const listOf = <T,>(j: unknown): T[] => (Array.isArray(j) ? j : Array.isArray((j as { data?: unknown })?.data) ? (j as { data: T[] }).data : []) as T[];
const day = (v: string | null) =>
  v ? new Date(`${v.slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Date not set';

interface Assigned {
  courses: CourseRow[];
  sessions: { s: ScheduleRow; status: string }[];
  needs: { n: NeedRow; label: string }[];
}

function Group({ icon, title, count, link, linkLabel, empty, children }: {
  icon: ReactNode; title: string; count: number; link: string; linkLabel: string; empty: string; children: ReactNode;
}) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h4 className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
          {icon}{title} <span style={{ color: 'var(--text-secondary)' }}>({count})</span>
        </h4>
        <Link href={link} className="text-xs font-medium hover:underline" style={{ color: 'var(--primary)' }}>{linkLabel}</Link>
      </div>
      {count === 0 ? <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{empty}</p> : <ul className="space-y-1.5">{children}</ul>}
    </div>
  );
}

function Row({ title, sub, badge }: { title: string; sub: ReactNode; badge: ReactNode }) {
  return (
    <li className="flex items-start justify-between gap-3 rounded-lg border px-3 py-2" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      <div className="min-w-0">
        <div className="truncate text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{title}</div>
        <div className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>{sub}</div>
      </div>
      <div className="shrink-0">{badge}</div>
    </li>
  );
}

export default function EmployeeAssignedTraining({ employeeId }: { employeeId: string }) {
  const [data, setData] = useState<Assigned | null>(null);

  useEffect(() => {
    let alive = true;
    const id = Number(employeeId);
    void Promise.all([
      getJson<{ data: CourseRow[] }>('/api/course-progress-report'),
      getJson(`/api/training-schedules?employeeId=${id}&limit=100`),
      getJson(`/api/training-nominations?employeeId=${id}&limit=100`),
      getJson(`/api/training-needs?employeeId=${id}&limit=100`),
      getJson('/api/training-programs'),
      getJson('/api/skills?limit=500'),
      getJson('/api/competencies?limit=500'),
    ]).then(([report, schedules, nominations, needs, programs, skills, competencies]) => {
      if (!alive) return;
      const name = (list: unknown) => new Map(listOf<Named>(list).map((x) => [x.id, x.name]));
      const programName = name(programs);
      const skillName = name(skills);
      const competencyName = name(competencies);
      const nomStatus = new Map(listOf<NominationRow>(nominations).filter((n) => LIVE_NOMINATION.has(n.status)).map((n) => [n.trainingScheduleId, n.status]));
      setData({
        courses: (report?.data ?? []).filter((r) => r.employee?.id === id && r.status !== 'COMPLETED'),
        sessions: listOf<ScheduleRow>(schedules)
          .filter((s) => nomStatus.has(s.id) && !CLOSED_SESSION.has((s.status ?? '').toUpperCase()))
          .sort((a, b) => (a.scheduledDate ?? '9').localeCompare(b.scheduledDate ?? '9'))
          .map((s) => ({ s, status: nomStatus.get(s.id)! })),
        needs: listOf<NeedRow>(needs)
          .filter((n) => OPEN_NEED.has(n.status))
          .map((n) => ({
            n,
            label: (n.skillId != null && skillName.get(n.skillId))
              || (n.competencyId != null && competencyName.get(n.competencyId))
              || (n.trainingProgramId != null && programName.get(n.trainingProgramId))
              || humanizeStatus(n.source),
          })),
      });
    });
    return () => { alive = false; };
  }, [employeeId]);

  const total = data ? data.courses.length + data.sessions.length + data.needs.length : 0;

  return (
    <SectionCard title={data ? `Assigned now (${total})` : 'Assigned now'} icon={<ClipboardList className="h-4 w-4" aria-hidden />}>
      <div className="p-5">
        {!data ? (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }} role="status">Loading what is assigned…</p>
        ) : (
          <div className="grid gap-5 lg:grid-cols-3">
            <Group icon={<Monitor className="h-3.5 w-3.5" aria-hidden />} title="Online courses" count={data.courses.length}
              link="/learning/course-progress" linkLabel="Course Progress" empty="No online course in progress.">
              {data.courses.map((c) => (
                <Row
                  key={c.enrollmentId}
                  title={c.course.title}
                  sub={
                    <>
                      <span className="mb-1 mt-1 block h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                        <span className="block h-full rounded-full" style={{ width: `${Math.min(100, Math.max(0, c.progressPct))}%`, backgroundColor: 'var(--primary)' }} />
                      </span>
                      {Math.round(c.progressPct)}% done{c.dueDate ? ` · due ${day(c.dueDate)}` : ''}
                      {c.overdue && <span style={{ color: 'var(--color-danger-text)' }}> · overdue</span>}
                    </>
                  }
                  badge={<StatusBadge tone={TONE[c.status] ?? 'neutral'} size="xs">{humanizeStatus(c.status)}</StatusBadge>}
                />
              ))}
            </Group>
            <Group icon={<Presentation className="h-3.5 w-3.5" aria-hidden />} title="Classroom sessions" count={data.sessions.length}
              link="/learning/nominations" linkLabel="Nominations" empty="Not nominated for any upcoming session.">
              {data.sessions.map(({ s, status }) => (
                <Row
                  key={s.id}
                  title={s.title?.trim() || s.trainingProgram?.name || 'Training session'}
                  sub={`${day(s.scheduledDate)}${s.startTime ? `, ${s.startTime.slice(0, 5)}` : ''}`}
                  badge={<StatusBadge tone={TONE[status] ?? 'neutral'} size="xs">{status === 'PENDING' ? 'Awaiting approval' : humanizeStatus(status)}</StatusBadge>}
                />
              ))}
            </Group>
            <Group icon={<ClipboardList className="h-3.5 w-3.5" aria-hidden />} title="Open training needs" count={data.needs.length}
              link="/learning/training-needs" linkLabel="Training Needs" empty="No open training need.">
              {data.needs.map(({ n, label }) => (
                <Row
                  key={n.id}
                  title={label}
                  sub={`${humanizeStatus(n.source)} · ${humanizeStatus(n.priority)} priority`}
                  badge={<StatusBadge tone={TONE[n.status] ?? 'neutral'} size="xs">{humanizeStatus(n.status)}</StatusBadge>}
                />
              ))}
            </Group>
          </div>
        )}
      </div>
    </SectionCard>
  );
}
