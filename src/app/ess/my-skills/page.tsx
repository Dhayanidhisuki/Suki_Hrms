'use client';

/**
 * My Skills (Services) — the employee sees each skill their job needs: their level
 * against the required level, how long a level stays valid, and what is under way
 * to close a gap (an online course with its progress, a classroom training, or a
 * practical check with the supervisor). Ratings are set by HR or the reporting
 * manager in the Skill Matrix, and rise when training is passed.
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Clock, MonitorPlay, Presentation, ShieldCheck, TriangleAlert } from 'lucide-react';
import { Alert, EmptyState, InfoTip, PageHeader, StatusBadge } from '@/components/ui';
import { StatTile } from '@/components/learning/LearnUI';
import '@/components/learning/learning.css';

interface UnderWay { kind: 'ONLINE' | 'CLASSROOM' | 'SIGN_OFF'; title: string; progressPct: number | null; dueDate: string | null; enrollmentId: number | null }
interface Skill {
  skillId: number; name: string; category: string | null; current: number; currentName: string | null; required: number; requiredName: string;
  gap: number; expired: boolean; validUntil: string | null; practical: boolean; underWay: UnderWay[];
}
interface Data { levels: Array<{ id: number; levelNumber: number; name: string }>; skills: Skill[]; otherSkills: Array<{ skillId: number; name: string; category: string | null; current: number; currentName: string | null; expired: boolean; validUntil: string | null }> }

const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }) : null);

/** Level dots: filled up to the current level, the required level ringed. */
function LevelDots({ current, required, max }: { current: number; required: number; max: number }) {
  return (
    <div className="flex items-center gap-1.5" aria-label={`Level ${current} of ${required} needed`}>
      {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
        <span key={n} className="flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold"
          style={{
            backgroundColor: n <= current ? (current >= required ? 'var(--color-success)' : 'var(--primary)') : 'var(--bg-subtle)',
            color: n <= current ? '#fff' : 'var(--text-muted)',
            boxShadow: n === required ? '0 0 0 2px var(--bg-card), 0 0 0 4px var(--color-warning)' : undefined,
          }}>{n}</span>
      ))}
    </div>
  );
}

export default function MySkillsPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/my-skills');
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setError(body.error ?? 'Could not load your skills'); return; }
    setData(body);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const max = Math.max(1, ...(data?.levels.map((l) => l.levelNumber) ?? [1]));
  const met = data?.skills.filter((s) => s.gap <= 0 && !s.expired).length ?? 0;
  const gaps = data?.skills.filter((s) => s.gap > 0).length ?? 0;
  const inTraining = data?.skills.filter((s) => s.underWay.length > 0).length ?? 0;

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Services" title="My Skills" description={<>The skills your job needs, your level in each, and the training that will close a gap. Your supervisor or HR rates your level; passing training raises it.<InfoTip text="Some skills also need your supervisor to watch you do the job before the level goes up. Some levels last only a set time — when one expires, a refresher is due." /></>} />
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}
      {!data ? (
        error ? null : <div className="grid gap-4 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <div key={i} className="learn-skeleton h-36" />)}</div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <StatTile index={0} tone="success" icon={<CheckCircle2 className="h-5 w-5" />} value={met} label="At the level my job needs" />
            <StatTile index={1} tone="warning" icon={<TriangleAlert className="h-5 w-5" />} value={gaps} label="Below the level needed" />
            <StatTile index={2} icon={<MonitorPlay className="h-5 w-5" />} value={inTraining} label="With training under way" />
          </div>

          {data.skills.length === 0 ? (
            <EmptyState title="No skills set for your job yet" description="When HR sets the skills your role needs, they appear here with your level." />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {data.skills.map((s, i) => (
                <article key={s.skillId} className="learn-stagger space-y-3 rounded-2xl border p-4"
                  style={{ borderColor: s.gap > 0 ? 'var(--color-warning)' : 'var(--border-main)', backgroundColor: 'var(--bg-card)', ['--sibling-index' as string]: i + 1 }}>
                  <header className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="font-semibold">{s.name}</h2>
                      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{[s.category, s.practical ? 'needs a practical check' : null].filter(Boolean).join(' · ')}</p>
                    </div>
                    {s.expired ? <StatusBadge tone="danger" dot>Expired — refresher due</StatusBadge>
                      : s.gap > 0 ? <StatusBadge tone="warning" dot>{s.gap} level{s.gap === 1 ? '' : 's'} to go</StatusBadge>
                      : <StatusBadge tone="success" dot>At the level needed</StatusBadge>}
                  </header>
                  <LevelDots current={s.current} required={s.required} max={max} />
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    You: {s.current ? `Level ${s.current} · ${s.currentName}` : 'not rated yet'} — your job needs Level {s.required} · {s.requiredName}
                    {s.validUntil ? ` · valid until ${fmt(s.validUntil)}` : ''}
                  </p>
                  {s.underWay.length > 0 ? (
                    <ul className="space-y-1.5">
                      {s.underWay.map((u, j) => (
                        <li key={j} className="flex items-center gap-2 rounded-xl p-2 text-sm" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                          {u.kind === 'ONLINE' ? <MonitorPlay className="h-4 w-4 shrink-0" style={{ color: 'var(--primary)' }} aria-hidden />
                            : u.kind === 'CLASSROOM' ? <Presentation className="h-4 w-4 shrink-0" style={{ color: 'var(--color-warning)' }} aria-hidden />
                            : <ShieldCheck className="h-4 w-4 shrink-0" style={{ color: 'var(--color-success)' }} aria-hidden />}
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">{u.title}</span>
                            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              {u.kind === 'ONLINE' ? `${Math.round(u.progressPct ?? 0)}% done` : u.kind === 'CLASSROOM' ? 'Classroom — HR will schedule it' : 'Waiting for your supervisor'}
                              {u.dueDate ? ` · due ${fmt(u.dueDate)}` : ''}
                            </span>
                          </span>
                          {u.kind === 'ONLINE' && u.enrollmentId && (
                            <Link href={`/ess/my-courses?open=${u.enrollmentId}`} className="shrink-0 text-xs font-semibold" style={{ color: 'var(--primary)' }}>Continue →</Link>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : s.gap > 0 ? (
                    <p className="inline-flex items-center gap-1 text-xs" style={{ color: 'var(--text-muted)' }}><Clock className="h-3.5 w-3.5" aria-hidden /> No training assigned yet — HR or your supervisor will assign it.</p>
                  ) : null}
                </article>
              ))}
            </div>
          )}

          {data.otherSkills.length > 0 && (
            <section className="rounded-2xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
              <h2 className="mb-2 text-sm font-semibold">Other skills you have</h2>
              <ul className="grid gap-2 sm:grid-cols-2">
                {data.otherSkills.map((o) => (
                  <li key={o.skillId} className="flex items-center justify-between gap-2 rounded-xl p-2 text-sm" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                    <span>{o.name}</span>
                    <span className="text-xs" style={{ color: o.expired ? 'var(--color-danger)' : 'var(--text-muted)' }}>Level {o.current}{o.expired ? ' · expired' : o.validUntil ? ` · until ${fmt(o.validUntil)}` : ''}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
