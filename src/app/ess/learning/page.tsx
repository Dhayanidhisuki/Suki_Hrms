'use client';

/**
 * Learning home (Online Learning BRD §6; layout "Idea B", 2026-11-28): the
 * employee's start page for online learning. Top to bottom — a welcome strip
 * with the main skill and Pluto's next step; four summary cards (courses,
 * skills, best test score, streak); Continue learning + My schedule; then
 * learning paths, available courses, weekly learning hours and goals from
 * Performance. Data: GET /api/my-learning/home (src/lib/learning/learningHome.ts).
 * The app's menu, header and layout stay as they are (FR-30); the content uses
 * the learning screens' rounded containers and press-down buttons (FR-31).
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Clock, Compass, Route, Target, UserRound } from 'lucide-react';
import { Alert, Button, EmptyState, InfoTip, PageHeader } from '@/components/ui';
import { CourseCard, ProgressRing, coverFromUrl } from '@/components/learning/LearnUI';
import PlutoGuide from '@/components/learning/PlutoGuide';
import { HomeCard, fmtDate, fmtMinutes, type Home } from '@/components/learning/home/HomeParts';
import SummaryCards from '@/components/learning/home/SummaryCards';
import ContinueLearning from '@/components/learning/home/ContinueLearning';
import MySchedule from '@/components/learning/home/MySchedule';
import WeeklyHours from '@/components/learning/home/WeeklyHours';
import '@/components/learning/learning.css';

type LoadState = 'loading' | 'ready' | 'no-employee' | 'failed';

function Skeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <div className="learn-skeleton h-36 rounded-2xl" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="learn-skeleton h-32 rounded-2xl" />)}</div>
      <div className="grid gap-4 lg:grid-cols-2">{[0, 1].map((i) => <div key={i} className="learn-skeleton h-56 rounded-2xl" />)}</div>
    </div>
  );
}

function WelcomeStrip({ data, onGo }: { data: Home; onGo: (enrollmentId: number) => void }) {
  const s = data.mainSkill;
  const gap = data.cards.skillGaps > 0;
  return (
    <section className="learn-enter rounded-2xl border p-4 sm:p-5" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Welcome{data.firstName ? `, ${data.firstName}` : ''}</p>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="text-2xl font-semibold sm:text-3xl" style={{ color: 'var(--text-primary)' }}>Learn something new</h2>
        {s && (
          <Link href="/ess/my-skills" className="inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
            style={gap
              ? { backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning-text)' }
              : { backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success-text)' }}
            title={gap ? 'The skill your job needs most — the biggest gap' : 'Your highest-level skill'}>
            <span className="truncate">{s.name}</span>
            <span aria-hidden>·</span>
            <span className="whitespace-nowrap">{s.level ? `Level ${s.level}${s.levelName ? ` · ${s.levelName}` : ''}` : 'not rated yet'}</span>
          </Link>
        )}
      </div>
      <div className="mt-4">
        {data.nextStep ? (
          <PlutoGuide
            tone={data.nextStep.overdue ? 'warning' : 'info'}
            message={data.nextStep.pct > 0 ? `Continue "${data.nextStep.title}".` : `Start "${data.nextStep.title}".`}
            detail={[data.nextStep.nextLesson ? `Next: ${data.nextStep.nextLesson}` : null, data.nextStep.dueDate ? `due ${fmtDate(data.nextStep.dueDate)}${data.nextStep.overdue ? ' — overdue' : ''}` : null].filter(Boolean).join(' · ')}
            actionLabel={data.nextStep.pct > 0 ? 'Continue' : 'Start'}
            onAction={() => onGo(data.nextStep!.enrollmentId)}
          />
        ) : (
          <PlutoGuide message="You are all caught up. Pick a course below to keep learning." />
        )}
      </div>
    </section>
  );
}

export default function LearningHomePage() {
  const [data, setData] = useState<Home | null>(null);
  const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const router = useRouter();

  const load = useCallback(async () => {
    const res = await fetch('/api/my-learning/home').catch(() => null);
    const body = res ? await res.json().catch(() => ({})) : {};
    if (res?.ok) { setData(body); setState('ready'); return; }
    if (res?.status === 403 && /no linked employee/i.test(body.error ?? '')) { setState('no-employee'); return; }
    setError(body.error ?? 'Could not load your learning');
    setState((s) => (s === 'ready' ? s : 'failed'));
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const join = async (courseId: number) => {
    const res = await fetch('/api/my-courses', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ courseId }) });
    if (!res.ok) { setError((await res.json().catch(() => ({}))).error ?? 'Could not join'); return; }
    setNotice('Joined — the course is in your list.');
    await load();
  };

  const go = (enrollmentId: number) => { router.push(`/ess/my-courses?open=${enrollmentId}`); };

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Services" title="Learning" description={<>Your courses, skills, learning time and what is coming up.<InfoTip text="Courses and learning paths appear here when HR or your manager assigns them. Open a course to watch its lessons and take the tests; finish before the due date." /></>} />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && state === 'ready' && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      {state === 'loading' && <Skeleton />}

      {state === 'no-employee' && (
        <HomeCard>
          <EmptyState icon={<UserRound className="h-8 w-8" style={{ color: 'var(--text-muted)' }} />} title="No employee record for this login"
            description="Learning shows an employee's own courses and skills. This login is not linked to an employee, so there is nothing to show here. HR can link it under Employees." />
        </HomeCard>
      )}

      {state === 'failed' && (
        <HomeCard>
          <EmptyState title="Could not load your learning" description={error ?? 'Please try again in a moment.'}
            action={<Button variant="secondary" onClick={() => { setError(null); setState('loading'); void load(); }}>Try again</Button>} />
        </HomeCard>
      )}

      {state === 'ready' && data && (
        <>
          <WelcomeStrip data={data} onGo={go} />
          <SummaryCards data={data} />

          <div className="grid gap-4 lg:grid-cols-2">
            <ContinueLearning items={data.continueList} />
            <MySchedule rows={data.schedule} />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <div className="min-w-0 space-y-4 lg:col-span-2">
              {data.paths.length > 0 && (
                <HomeCard title="Learning paths" icon={<Route className="h-4 w-4" style={{ color: 'var(--primary)' }} />}>
                  <ul className="grid gap-3 sm:grid-cols-2">
                    {data.paths.map((p) => (
                      <li key={p.id} className="flex items-center gap-3 rounded-xl border p-3" style={{ borderColor: 'var(--border-main)' }}>
                        <ProgressRing value={p.pct} size={52} thickness={6} label={`${p.title} progress`} />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{p.title}</span>
                          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{p.coursesDone} of {p.coursesTotal} courses{p.minutesLeft ? ` · ${fmtMinutes(p.minutesLeft)} left` : ''}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </HomeCard>
              )}

              <HomeCard title="Explore courses" icon={<Compass className="h-4 w-4" style={{ color: 'var(--primary)' }} />}>
                {data.catalogue.length === 0 ? (
                  <p className="py-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>No other courses are open to join right now. New ones will show up here.</p>
                ) : (
                  <div className="grid gap-4 sm:grid-cols-2">
                    {data.catalogue.map((c, i) => (
                      <CourseCard key={c.id} index={i} actionVariant="secondary" actionLabel="Join course" onAction={() => void join(c.id)}
                        c={{ key: c.id, title: c.title, category: c.category, level: c.level, imageUrl: coverFromUrl(c.videoUrl), lessons: c._count.modules, minutes: c.estimatedMinutes, mandatory: c.isMandatory, description: c.description, pct: null }} />
                    ))}
                  </div>
                )}
              </HomeCard>
            </div>

            <div className="min-w-0 space-y-4">
              <HomeCard title="Weekly learning hours" icon={<Clock className="h-4 w-4" style={{ color: 'var(--primary)' }} />}>
                <WeeklyHours weeks={data.weeks} />
                <p className="mt-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>Video actually watched and time in tests.</p>
              </HomeCard>

              <HomeCard title="My goals" icon={<Target className="h-4 w-4" style={{ color: 'var(--primary)' }} />}>
                {!data.goals ? (
                  <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No goal sheet yet.</p>
                ) : (
                  <div className="space-y-2 text-sm">
                    <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{data.goals.cycle ?? 'Current cycle'} · {data.goals.status.replace(/_/g, ' ').toLowerCase()}</div>
                    {data.goals.kras.map((k, i) => (
                      <div key={i}>
                        <div className="font-medium" style={{ color: 'var(--text-primary)' }}>{k.name ?? 'Goal'}</div>
                        <ul className="list-disc pl-5 text-xs" style={{ color: 'var(--text-muted)' }}>
                          {k.kpis.map((p, j) => <li key={j}>{p.description} — target {p.target} {p.unit}</li>)}
                        </ul>
                      </div>
                    ))}
                    <Link href="/performance/my-goals" className="block text-right text-xs" style={{ color: 'var(--primary)' }}>Open my goals →</Link>
                  </div>
                )}
              </HomeCard>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
