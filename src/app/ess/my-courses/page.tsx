/**
 * My Courses — the employee's e-learning: courses assigned to them (alone or
 * through a learning path) and the catalogue they can join. Opening a course
 * shows its modules in order, and each opens only when the one before it is
 * done (Online Learning BRD FR-9). A video completes on its own once its
 * required % has actually been played (skips don't count) and resumes where
 * the learner stopped; read / open modules are "Mark as done"; quizzes are
 * graded on the server against the pass mark. Finishing every module completes
 * the course (training history, certificate, skill level).
 */

'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Alert, Button, EmptyState, PageHeader, StatusBadge, StatusPillTabs } from '@/components/ui';
import TrackedVideo, { type WatchResponse } from '@/components/learning/TrackedVideo';
import LessonTest from '@/components/learning/LessonTest';
import CourseCelebration from '@/components/learning/CourseCelebration';
import PlutoGuide from '@/components/learning/PlutoGuide';
import { CourseCard, CourseCover, LessonPath, ProgressRing, TYPE_LABEL, coverFromUrl, fmtMinutes, type CourseCardData, type PathLesson } from '@/components/learning/LearnUI';
import { downloadFile } from '@/lib/downloadUrl';
import '@/components/learning/learning.css';

interface LearnerModule {
  id: number; sortOrder: number; title: string; contentType: string; url: string | null; body: string | null;
  passMark: number | null; durationMinutes: number; requiredWatchPct: number | null; hasTest: boolean; questions?: Array<{ question: string; options: string[] }>;
}
interface Enrollment {
  id: number; status: string; source: string; progressPct: number; dueDate: string | null; completedAt: string | null; pathTitle: string | null;
  course: { id: number; code: string; title: string; description: string | null; category: string | null; level: string | null; estimatedMinutes: number; issueCertificate: boolean; isMandatory: boolean; modules: LearnerModule[] };
  progress: Array<{ moduleId: number; completed: boolean; score: number | null; attempts: number; watchPct: number; positionSeconds: number }>;
}
interface CatalogueItem { id: number; code: string; title: string; description: string | null; category: string | null; level: string | null; estimatedMinutes: number; isMandatory: boolean; issueCertificate: boolean; _count: { modules: number }; videoUrl: string | null }

const fmtDay = (d: string) => new Date(d).toLocaleDateString(undefined, { day: '2-digit', month: 'short' });

/** Index of the first unfinished module — it and everything before it are open; later ones are locked. */
function openUpTo(e: Enrollment): number {
  const done = new Set(e.progress.filter((p) => p.completed).map((p) => p.moduleId));
  const i = e.course.modules.findIndex((m) => !done.has(m.id));
  return i === -1 ? e.course.modules.length : i;
}

export default function MyCoursesPage() {
  const [data, setData] = useState<{ enrollments: Enrollment[]; catalogue: CatalogueItem[]; celebrate?: Array<{ enrollmentId: number; title: string }> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [moduleId, setModuleId] = useState<number | null>(null);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);
  const [quizResult, setQuizResult] = useState<{ passed: boolean; score: number | null; correct?: number; total?: number; passMark: number | null } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/my-courses');
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setError(body.error ?? 'Failed to load'); return; }
    setData(body);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const open = data?.enrollments.find((e) => e.id === openId) ?? null;
  const mod = open?.course.modules.find((m) => m.id === moduleId) ?? null;
  const doneSet = new Set(open?.progress.filter((p) => p.completed).map((p) => p.moduleId) ?? []);
  const nextModule = open && mod ? open.course.modules[open.course.modules.findIndex((m) => m.id === mod.id) + 1] ?? null : null;

  const openCourse = (e: Enrollment) => {
    setOpenId(e.id);
    const done = new Set(e.progress.filter((p) => p.completed).map((p) => p.moduleId));
    const next = e.course.modules.find((m) => !done.has(m.id)) ?? e.course.modules[0];
    setModuleId(next?.id ?? null);
    setAnswers({});
    setQuizResult(null);
  };

  // Deep link from the learning home: /ess/my-courses?open=<enrolment id> opens that course once.
  const deepLinked = useRef(false);
  useEffect(() => {
    if (!data || deepLinked.current) return;
    deepLinked.current = true;
    const id = Number(new URLSearchParams(window.location.search).get('open'));
    const e = id ? data.enrollments.find((x) => x.id === id) : null;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (e) openCourse(e);
  }, [data]);

  const finishModule = async () => {
    if (!open || !mod) return;
    setBusy(true);
    setError(null);
    try {
      const payload = mod.contentType === 'QUIZ'
        ? { answers: (mod.questions ?? []).map((_, i) => (answers[i] ?? null)) }
        : {};
      const res = await fetch(`/api/my-courses/${open.id}/modules/${mod.id}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Could not save');
      if (mod.contentType === 'QUIZ') setQuizResult(body);
      if (body.courseCompleted) setNotice(`Course completed — "${open.course.title}" is in your training history${open.course.issueCertificate ? ', and your certificate has been issued' : ''}.`);
      await load();
      if (mod.contentType !== 'QUIZ' || body.passed) {
        const idx = open.course.modules.findIndex((m) => m.id === mod.id);
        const next = open.course.modules[idx + 1];
        if (next && mod.contentType !== 'QUIZ') { setModuleId(next.id); setAnswers({}); setQuizResult(null); }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  };

  const join = async (courseId: number) => {
    const res = await fetch('/api/my-courses', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ courseId }) });
    if (!res.ok) { setError((await res.json().catch(() => ({}))).error ?? 'Could not enrol'); return; }
    setNotice('Enrolled — the course is now in your list.');
    await load();
  };

  // Videos whose required % was reached in this visit (the test below opens without a reload).
  const [reached, setReached] = useState<Set<number>>(new Set());
  /** The lesson video is playing — Pluto stays quiet. */
  const [playing, setPlaying] = useState(false);
  const onWatch = useCallback((moduleId: number, r: WatchResponse & { reachedWatch?: boolean; hasTest?: boolean }) => {
    if (r.courseCompleted) setNotice('Course completed — it is now in your training history.');
    else if (r.justCompleted) setNotice('Video watched — the next lesson is open.');
    else if (r.reachedWatch && r.hasTest) setReached((s) => (s.has(moduleId) ? s : new Set(s).add(moduleId)));
    if (r.justCompleted) void load();
  }, [load]);

  const onTestFinished = useCallback((r: { result: string; lessonCompleted: boolean; courseCompleted: boolean }) => {
    if (r.courseCompleted) setNotice('Course completed — it is now in your training history.');
    else if (r.result === 'PASS' && r.lessonCompleted) setNotice('Well done! The next lesson is open.');
    void load();
  }, [load]);

  const goNext = () => {
    if (nextModule) { setModuleId(nextModule.id); setAnswers({}); setQuizResult(null); setPlaying(false); }
  };

  /** Pluto's one message for the step the learner is on (BRD §6), or null between messages. */
  const guide = (() => {
    if (!open || !mod || playing || open.status === 'COMPLETED') return null;
    const p = open.progress.find((x) => x.moduleId === mod.id);
    const nothingYet = open.progress.every((x) => !x.completed && !x.attempts && !x.watchPct);
    if (nothingYet && mod.id === open.course.modules[0]?.id) return { message: 'Here is your course. Start with lesson 1.' };
    if (mod.contentType === 'VIDEO' && !doneSet.has(mod.id) && (p?.watchPct ?? 0) < (mod.requiredWatchPct ?? 90) && !reached.has(mod.id)) {
      return { message: mod.hasTest ? 'Watch the full video. The questions open after it.' : 'Watch the full video. The next lesson opens after it.' };
    }
    if (mod.contentType === 'FINAL_TEST' && !doneSet.has(mod.id) && !(p?.attempts)) return { message: 'All lessons passed. The final test is open.' };
    return null;
  })();

  const renderContent = (m: LearnerModule) => {
    if (m.contentType === 'VIDEO' && m.url && open) {
      const p = open.progress.find((x) => x.moduleId === m.id);
      const watched = reached.has(m.id) || (p?.watchPct ?? 0) >= (m.requiredWatchPct ?? 90);
      return (
        <div className="space-y-4">
        <TrackedVideo
          key={`${open.id}-${m.id}`}
          endpoint={`/api/my-courses/${open.id}/modules/${m.id}/watch`}
          url={m.url}
          title={m.title}
          startAt={p?.positionSeconds ?? 0}
          initialPct={p?.watchPct ?? 0}
          requiredPct={m.requiredWatchPct ?? 90}
          onReport={(r) => onWatch(m.id, r)}
          onError={setError}
          onPlayingChange={setPlaying}
        />
        {m.hasTest && (
          <LessonTest enrollmentId={open.id} moduleId={m.id} ready={watched} onFinished={onTestFinished} onNext={goNext}
            notReadyText={`Watch at least ${m.requiredWatchPct ?? 90}% of the video — the questions open after it.`} />
        )}
        </div>
      );
    }
    if ((m.contentType === 'DOCUMENT' || m.contentType === 'LINK') && m.url) {
      return (
        <a href={m.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-2xl border-2 px-4 py-3 text-sm font-semibold" style={{ borderColor: 'var(--primary)', color: 'var(--primary)' }}>
          <ExternalLink className="h-4 w-4" /> Open {m.contentType === 'DOCUMENT' ? 'document' : 'link'} in a new tab
        </a>
      );
    }
    if ((m.contentType === 'QUIZ' || m.contentType === 'FINAL_TEST') && m.hasTest && open) {
      return <LessonTest enrollmentId={open.id} moduleId={m.id} ready final={m.contentType === 'FINAL_TEST'} onFinished={onTestFinished} onNext={goNext} />;
    }
    if (m.contentType === 'QUIZ') {
      return (
        <div className="space-y-3">
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Pass mark {m.passMark ?? 70}%. You can retry.</p>
          {(m.questions ?? []).map((q, i) => (
            <div key={i} className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
              <div className="mb-2 text-sm font-medium">{i + 1}. {q.question}</div>
              <div className="space-y-1">
                {q.options.map((o, oi) => (
                  <label key={oi} className="flex cursor-pointer items-center gap-2 text-sm">
                    <input type="radio" name={`q${i}`} checked={answers[i] === oi} onChange={() => setAnswers((a) => ({ ...a, [i]: oi }))} /> {o}
                  </label>
                ))}
              </div>
            </div>
          ))}
          {quizResult && (
            <Alert tone={quizResult.passed ? 'success' : 'warning'}>
              {quizResult.correct}/{quizResult.total} correct — {quizResult.score}% {quizResult.passed ? '— passed.' : `— below the ${quizResult.passMark}% pass mark. Review and try again.`}
            </Alert>
          )}
        </div>
      );
    }
    return null;
  };

  const [tab, setTab] = useState<'IN_PROGRESS' | 'NOT_STARTED' | 'COMPLETED' | 'EXPLORE'>('IN_PROGRESS');
  const buckets = useMemo(() => {
    const list = data?.enrollments ?? [];
    return {
      IN_PROGRESS: list.filter((e) => e.status !== 'COMPLETED' && e.progressPct > 0),
      NOT_STARTED: list.filter((e) => e.status !== 'COMPLETED' && e.progressPct === 0),
      COMPLETED: list.filter((e) => e.status === 'COMPLETED'),
    };
  }, [data]);
  // Land on the first tab that has something in it.
  const shownTab = tab !== 'EXPLORE' && buckets[tab].length === 0
    ? (['IN_PROGRESS', 'NOT_STARTED', 'COMPLETED'] as const).find((k) => buckets[k].length) ?? (data?.catalogue.length ? 'EXPLORE' : tab)
    : tab;

  const today = new Date().toISOString().slice(0, 10);
  const cardOf = (e: Enrollment): CourseCardData => {
    const done = new Set(e.progress.filter((p) => p.completed).map((p) => p.moduleId));
    const overdue = !!e.dueDate && e.status !== 'COMPLETED' && e.dueDate.slice(0, 10) < today;
    return {
      key: e.id,
      title: e.course.title,
      category: e.course.category,
      level: e.course.level,
      imageUrl: coverFromUrl(e.course.modules.find((m) => m.contentType === 'VIDEO')?.url),
      lessons: e.course.modules.length,
      minutes: e.course.estimatedMinutes,
      pct: e.progressPct,
      overdue,
      mandatory: e.course.isMandatory,
      pathTitle: e.pathTitle,
      nextLesson: e.course.modules.find((m) => !done.has(m.id))?.title ?? null,
      dueLabel: e.status === 'COMPLETED' ? `Completed ${e.completedAt ? fmtDay(e.completedAt) : ''}`.trim() : e.dueDate ? `${overdue ? 'Overdue' : 'Due'} ${fmtDay(e.dueDate)}` : null,
    };
  };

  /* ── Course player ── */
  const renderPlayer = (o: Enrollment) => {
    const upTo = openUpTo(o);
    const doneCount = o.course.modules.filter((m) => doneSet.has(m.id)).length;
    const minutesLeft = o.course.modules.filter((m) => !doneSet.has(m.id)).reduce((t, m) => t + (m.durationMinutes || 0), 0);
    const waitingAccept = o.progressPct >= 100 && o.status !== 'COMPLETED';
    const lessons: PathLesson[] = o.course.modules.map((m, i) => {
      const p = o.progress.find((x) => x.moduleId === m.id);
      const state = doneSet.has(m.id) ? 'done' : i === upTo ? 'current' : i < upTo ? 'open' : 'locked';
      const detail = m.contentType === 'VIDEO' && !doneSet.has(m.id) && p?.watchPct ? `${Math.floor(p.watchPct)}% watched`
        : p?.score != null && m.contentType !== 'VIDEO' ? `best ${p.score}%` : null;
      return { id: m.id, title: m.title, type: m.contentType, minutes: m.durationMinutes, state, selected: m.id === moduleId, detail };
    });
    const nextIndex = mod ? o.course.modules.findIndex((m) => m.id === mod.id) + 1 : -1;
    const nextLocked = nextModule ? nextIndex > upTo : true;
    return (
      <div className="space-y-4">
        <div className="learn-enter overflow-hidden rounded-3xl border" style={{ borderColor: 'var(--border-main)' }}>
          <CourseCover title={o.course.title} category={o.course.category} imageUrl={coverFromUrl(o.course.modules.find((m) => m.contentType === 'VIDEO')?.url)} className="h-40 sm:h-44">
            <div className="absolute inset-0" style={{ background: 'linear-gradient(90deg, rgba(0,0,0,.65) 0%, rgba(0,0,0,.2) 70%)' }} aria-hidden />
            <div className="absolute inset-0 flex items-end justify-between gap-4 p-4 sm:p-6">
              <div className="min-w-0 text-white">
                <div className="mb-1 flex flex-wrap gap-1.5">
                  {o.pathTitle && <span className="learn-chip">{o.pathTitle}</span>}
                  {o.course.isMandatory && <span className="learn-chip">Mandatory</span>}
                  {o.course.category && <span className="learn-chip">{o.course.category}</span>}
                </div>
                <h2 className="text-xl font-bold leading-tight sm:text-2xl">{o.course.title}</h2>
                <p className="mt-1 text-xs opacity-90 sm:text-sm">
                  {doneCount} of {o.course.modules.length} lessons{minutesLeft ? ` · ${fmtMinutes(minutesLeft)} left` : ''}{o.dueDate ? ` · due ${fmtDay(o.dueDate)}` : ''}
                </p>
              </div>
              <div className="hidden shrink-0 rounded-full p-1 sm:block" style={{ backgroundColor: 'var(--bg-card)' }}>
                <ProgressRing value={o.progressPct} size={72} thickness={7} label="Course progress" />
              </div>
            </div>
          </CourseCover>
          {waitingAccept && (
            <p className="px-4 py-2 text-xs" style={{ backgroundColor: 'color-mix(in srgb, var(--color-warning) 12%, var(--bg-card))' }}>
              Final test passed — the course completes once HR, an admin or your manager accepts it.
            </p>
          )}
        </div>

        <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
          <section className="rounded-3xl border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
            <h3 className="px-2 pb-2 pt-1 text-sm font-semibold">Lessons</h3>
            <LessonPath lessons={lessons} onSelect={(id) => { setModuleId(id); setAnswers({}); setQuizResult(null); setPlaying(false); }} />
          </section>

          <section className="rounded-3xl border p-4 sm:p-6" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
            {!mod ? (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Choose a lesson.</p>
            ) : (
              <div key={mod.id} className="learn-enter space-y-4">
                <header className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--primary)' }}>
                      Lesson {o.course.modules.findIndex((m) => m.id === mod.id) + 1} · {TYPE_LABEL[mod.contentType] ?? mod.contentType}{mod.durationMinutes ? ` · ${mod.durationMinutes} min` : ''}
                    </span>
                    <h3 className="text-lg font-bold leading-snug sm:text-xl">{mod.title}</h3>
                  </div>
                  {doneSet.has(mod.id) && <StatusBadge tone="success" dot>Done</StatusBadge>}
                </header>
                {guide && <PlutoGuide message={guide.message} />}
                {/* A test lesson's note introduces the test, so it goes first; other lessons show their content, then the text. */}
                {(mod.contentType === 'QUIZ' || mod.contentType === 'FINAL_TEST') && mod.body && <p className="text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>{mod.body}</p>}
                {renderContent(mod)}
                {mod.contentType !== 'QUIZ' && mod.contentType !== 'FINAL_TEST' && mod.body && <div className="whitespace-pre-wrap rounded-2xl p-4 text-sm leading-relaxed" style={{ backgroundColor: 'var(--bg-subtle)' }}>{mod.body}</div>}
                {/* A reading / link / document lesson with a test: read first, then the questions (the test's pass completes the lesson). */}
                {(mod.contentType === 'DOCUMENT' || mod.contentType === 'LINK' || mod.contentType === 'TEXT') && mod.hasTest && (
                  <LessonTest enrollmentId={o.id} moduleId={mod.id} ready onFinished={onTestFinished} onNext={goNext} />
                )}
                <div className="flex flex-wrap gap-2">
                  {mod.contentType === 'QUIZ' && !mod.hasTest ? (
                    <Button variant="primary" className="learn-press rounded-xl" disabled={busy || Object.keys(answers).length < (mod.questions?.length ?? 0)} onClick={() => void finishModule()}>
                      {busy ? 'Checking…' : 'Submit answers'}
                    </Button>
                  ) : (mod.contentType === 'DOCUMENT' || mod.contentType === 'LINK' || mod.contentType === 'TEXT') && !mod.hasTest && !doneSet.has(mod.id) ? (
                    <Button variant="primary" className="learn-press rounded-xl" disabled={busy} onClick={() => void finishModule()}>{busy ? 'Saving…' : 'Mark as done & next'}</Button>
                  ) : null}
                </div>
                {nextModule && (
                  <div className="flex items-center justify-between gap-3 rounded-2xl border p-3" style={{ borderColor: 'var(--border-main)' }}>
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Up next</div>
                      <div className="truncate text-sm font-semibold">{nextModule.title}</div>
                    </div>
                    <Button variant={nextLocked ? 'secondary' : 'primary'} className={`shrink-0 rounded-xl${nextLocked ? '' : ' learn-press'}`} disabled={nextLocked} onClick={goNext}>
                      {nextLocked ? 'Locked' : 'Next lesson'}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    );
  };

  const tabItems = [
    { value: 'IN_PROGRESS' as const, label: 'In progress', count: buckets.IN_PROGRESS.length },
    { value: 'NOT_STARTED' as const, label: 'Not started', count: buckets.NOT_STARTED.length },
    { value: 'COMPLETED' as const, label: 'Completed', count: buckets.COMPLETED.length, tone: 'success' as const },
    { value: 'EXPLORE' as const, label: 'Explore', count: data?.catalogue.length ?? 0 },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Services"
        title={open ? 'My Courses' : 'My Courses'}
        description={open ? undefined : 'Your assigned courses and learning paths, and courses you can join.'}
        actions={open ? (
          <>
            {open.status === 'COMPLETED' && open.course.issueCertificate && (
              <Button
                variant="primary"
                onClick={() => {
                  setError(null);
                  downloadFile(`/api/training-certificates/pdf?enrollmentId=${open.id}`).catch((err) =>
                    setError(err instanceof Error ? err.message : 'Download failed'),
                  );
                }}
              >
                Download certificate
              </Button>
            )}
            <Button variant="ghost" onClick={() => setOpenId(null)}>← All my courses</Button>
          </>
        ) : undefined}
      />
      {data?.celebrate?.[0] && (
        <CourseCelebration
          key={data.celebrate[0].enrollmentId}
          enrollmentId={data.celebrate[0].enrollmentId}
          title={data.celebrate[0].title}
          onClose={() => setData((d) => (d ? { ...d, celebrate: d.celebrate?.slice(1) } : d))}
        />
      )}
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      {!data ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true" aria-label="Loading your courses">
          {[0, 1, 2].map((i) => <div key={i} className="learn-skeleton h-72" />)}
        </div>
      ) : open ? (
        renderPlayer(open)
      ) : (
        <>
          <StatusPillTabs items={tabItems} value={shownTab} onChange={setTab} />
          {shownTab === 'EXPLORE' ? (
            data.catalogue.length === 0 ? <EmptyState title="Nothing new to join" description="Every published course is already in your list." /> : (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {data.catalogue.map((c, i) => (
                  <CourseCard key={c.id} index={i} actionVariant="secondary" actionLabel="Join course" onAction={() => void join(c.id)}
                    c={{ key: c.id, title: c.title, category: c.category, level: c.level, imageUrl: coverFromUrl(c.videoUrl), lessons: c._count.modules, minutes: c.estimatedMinutes, mandatory: c.isMandatory, description: c.description, pct: null }} />
                ))}
              </div>
            )
          ) : buckets[shownTab].length === 0 ? (
            <EmptyState title="No courses yet" description="Courses HR assigns to you appear here. You can also join one under Explore." />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {buckets[shownTab].map((e, i) => (
                <CourseCard key={e.id} index={i} c={cardOf(e)}
                  actionVariant={e.status === 'COMPLETED' ? 'secondary' : 'primary'}
                  actionLabel={e.status === 'COMPLETED' ? 'Review' : e.progressPct > 0 ? 'Continue' : 'Start course'}
                  onAction={() => openCourse(e)} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
