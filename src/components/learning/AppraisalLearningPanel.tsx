'use client';

/**
 * Learning in the appraisal (Phase 7): the employee's courses, classroom training,
 * skills against their job's levels, open training needs, and the learning KPI
 * (courses due in the period finished on time). Read-only — shown on Team
 * Assessment, HR Finalisation and (employeeId 'self') My Assessment, over the
 * cycle's period, so a rating can take training into account.
 */

import { useEffect, useState } from 'react';
import { GraduationCap } from 'lucide-react';
import { InfoTip, Spinner, StatusBadge } from '@/components/ui';

interface Summary {
  learningKpi: number | null;
  courses: Array<{ courseId: number; title: string; status: string; progressPct: number; dueDate: string | null; completedAt: string | null; finalScore: number | null; overdue: boolean }>;
  classroom: Array<{ program: string; date: string | null; result: string | null; score: number | null }>;
  skills: Array<{ skillId: number; skill: string; current: number; currentName: string | null; required: number; requiredName: string; gap: number; expired: boolean }>;
  openNeeds: Array<{ id: number; source: string; status: string; reason: string | null }>;
}

const day = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

export default function AppraisalLearningPanel({ employeeId, from, to }: { employeeId: number | 'self'; from?: string | null; to?: string | null }) {
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const q = new URLSearchParams({ employeeId: String(employeeId) });
    if (from) q.set('from', from.slice(0, 10));
    if (to) q.set('to', to.slice(0, 10));
    fetch(`/api/learning-summary?${q}`)
      .then(async (r) => { const b = await r.json().catch(() => ({})); if (!r.ok) throw new Error(b.error ?? 'Could not load learning'); return b as Summary; })
      .then((b) => { if (live) { setData(b); setError(null); } })
      .catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [employeeId, from, to]);

  const done = data?.courses.filter((c) => c.status === 'COMPLETED').length ?? 0;
  const short = data?.skills.filter((s) => s.gap > 0) ?? [];

  return (
    <div className="rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b p-2.5" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
        <div className="flex items-center gap-2 font-medium">
          <GraduationCap className="h-4 w-4" aria-hidden style={{ color: 'var(--primary)' }} />
          Learning this cycle
          <InfoTip text="Training the employee did in the appraisal period — online courses, classroom sessions, and skills against the levels their job needs. For information when rating. When the cycle gives Learning a weight, its score is worked out separately (see the Learning part above)." />
        </div>
        {data && (
          <div className="flex flex-wrap gap-1.5">
            <StatusBadge tone={data.learningKpi == null ? 'neutral' : data.learningKpi >= 80 ? 'success' : data.learningKpi >= 50 ? 'warning' : 'danger'}>
              On-time courses {data.learningKpi == null ? '—' : `${data.learningKpi}%`}
            </StatusBadge>
            <StatusBadge tone={short.length ? 'warning' : 'success'}>{short.length ? `${short.length} skill${short.length === 1 ? '' : 's'} below job level` : 'Skills at job level'}</StatusBadge>
          </div>
        )}
      </div>
      <div className="p-2.5 text-sm">
        {error ? (
          <p style={{ color: 'var(--text-muted)' }}>{error}</p>
        ) : !data ? (
          <div className="flex justify-center py-3"><Spinner /></div>
        ) : (
          <div className="grid gap-3 md:grid-cols-3">
            <section>
              <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Online courses · {done} done</h4>
              {data.courses.length === 0 ? <p className="text-xs" style={{ color: 'var(--text-muted)' }}>No courses assigned.</p> : (
                <ul className="space-y-1">
                  {data.courses.slice(0, 6).map((c) => (
                    <li key={c.courseId} className="flex items-start justify-between gap-2 text-xs">
                      <span className="min-w-0 truncate">{c.title}</span>
                      <span className="shrink-0" style={{ color: c.overdue ? 'var(--color-danger)' : 'var(--text-muted)' }}>
                        {c.status === 'COMPLETED' ? `Done ${day(c.completedAt)}${c.finalScore != null ? ` · ${c.finalScore}%` : ''}` : c.overdue ? `Overdue · ${Math.round(c.progressPct)}%` : `${Math.round(c.progressPct)}%`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section>
              <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Classroom · {data.classroom.length}</h4>
              {data.classroom.length === 0 ? <p className="text-xs" style={{ color: 'var(--text-muted)' }}>No classroom training in this period.</p> : (
                <ul className="space-y-1">
                  {data.classroom.slice(0, 6).map((h, i) => (
                    <li key={i} className="flex items-start justify-between gap-2 text-xs">
                      <span className="min-w-0 truncate">{h.program}</span>
                      <span className="shrink-0" style={{ color: 'var(--text-muted)' }}>{day(h.date)}{h.result ? ` · ${h.result}` : ''}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section>
              <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Skills (have / job needs)</h4>
              {data.skills.length === 0 ? <p className="text-xs" style={{ color: 'var(--text-muted)' }}>No skill levels set for this job.</p> : (
                <ul className="space-y-1">
                  {data.skills.map((s) => (
                    <li key={s.skillId} className="flex items-start justify-between gap-2 text-xs">
                      <span className="min-w-0 truncate">{s.skill}{s.expired ? ' (expired)' : ''}</span>
                      <span className="shrink-0 font-medium" style={{ color: s.gap > 0 ? 'var(--color-warning)' : 'var(--color-success)' }}>{s.current} / {s.required}</span>
                    </li>
                  ))}
                </ul>
              )}
              {data.openNeeds.length > 0 && (
                <p className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>{data.openNeeds.length} open training need{data.openNeeds.length === 1 ? '' : 's'}.</p>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
