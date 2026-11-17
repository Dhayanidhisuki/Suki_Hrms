/**
 * My Courses — the employee's e-learning: courses assigned to them (alone or
 * through a learning path) and the catalogue they can join. Opening a course
 * shows its modules in order: watch / read / open, then "Mark as done"; quizzes
 * are graded on the server against the pass mark. Finishing every module
 * completes the course (training history, certificate, skill level).
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Circle, ExternalLink, FileText, HelpCircle, Link2, PlayCircle } from 'lucide-react';
import { Alert, Button, EmptyState, PageHeader, SectionCard, Spinner, StatusBadge, type BadgeTone } from '@/components/ui';

interface LearnerModule {
  id: number; sortOrder: number; title: string; contentType: string; url: string | null; body: string | null;
  passMark: number | null; durationMinutes: number; questions?: Array<{ question: string; options: string[] }>;
}
interface Enrollment {
  id: number; status: string; source: string; progressPct: number; dueDate: string | null; completedAt: string | null; pathTitle: string | null;
  course: { id: number; code: string; title: string; description: string | null; category: string | null; level: string | null; estimatedMinutes: number; issueCertificate: boolean; isMandatory: boolean; modules: LearnerModule[] };
  progress: Array<{ moduleId: number; completed: boolean; score: number | null; attempts: number }>;
}
interface CatalogueItem { id: number; code: string; title: string; description: string | null; category: string | null; level: string | null; estimatedMinutes: number; isMandatory: boolean; issueCertificate: boolean; _count: { modules: number } }

const TONE: Record<string, BadgeTone> = { ENROLLED: 'neutral', IN_PROGRESS: 'info', COMPLETED: 'success' };
const ICON: Record<string, typeof PlayCircle> = { VIDEO: PlayCircle, DOCUMENT: FileText, LINK: Link2, TEXT: FileText, QUIZ: HelpCircle };

/** YouTube watch / short URLs → embeddable URL; anything else is played as a file. */
function youTubeEmbed(url: string): string | null {
  const m = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([\w-]{6,})/i);
  return m ? `https://www.youtube-nocookie.com/embed/${m[1]}` : null;
}

export default function MyCoursesPage() {
  const [data, setData] = useState<{ enrollments: Enrollment[]; catalogue: CatalogueItem[] } | null>(null);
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

  const openCourse = (e: Enrollment) => {
    setOpenId(e.id);
    const done = new Set(e.progress.filter((p) => p.completed).map((p) => p.moduleId));
    const next = e.course.modules.find((m) => !done.has(m.id)) ?? e.course.modules[0];
    setModuleId(next?.id ?? null);
    setAnswers({});
    setQuizResult(null);
  };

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

  const renderContent = (m: LearnerModule) => {
    if (m.contentType === 'VIDEO' && m.url) {
      const yt = youTubeEmbed(m.url);
      return yt
        ? <div className="aspect-video w-full overflow-hidden rounded-lg"><iframe src={yt} title={m.title} className="h-full w-full" allow="accelerometer; encrypted-media; picture-in-picture" allowFullScreen /></div>
        : <video src={m.url} controls className="w-full rounded-lg" />;
    }
    if ((m.contentType === 'DOCUMENT' || m.contentType === 'LINK') && m.url) {
      return (
        <a href={m.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold" style={{ borderColor: 'var(--border-main)', color: 'var(--primary)' }}>
          <ExternalLink className="h-4 w-4" /> Open {m.contentType === 'DOCUMENT' ? 'document' : 'link'} in a new tab
        </a>
      );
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

  const groups = useMemo(() => {
    const out = new Map<string, Enrollment[]>();
    for (const e of data?.enrollments ?? []) {
      const k = e.pathTitle ? `Path: ${e.pathTitle}` : 'Courses';
      out.set(k, [...(out.get(k) ?? []), e]);
    }
    return [...out.entries()];
  }, [data]);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Services"
        title="My Courses"
        description="Your e-learning — assigned courses and learning paths, plus courses you can join."
        actions={open ? <Button variant="ghost" onClick={() => setOpenId(null)}>Back to my courses</Button> : undefined}
      />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      {!data ? (
        <div className="flex justify-center p-8"><Spinner /></div>
      ) : open ? (
        <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
          <SectionCard title={open.course.title} description={`${open.progressPct}% done`}>
            <div className="mb-3 h-2 w-full overflow-hidden rounded" style={{ backgroundColor: 'var(--bg-subtle)' }}>
              <div className="h-full" style={{ width: `${open.progressPct}%`, backgroundColor: 'var(--color-success)' }} />
            </div>
            <ol className="space-y-1">
              {open.course.modules.map((m, i) => {
                const Icon = ICON[m.contentType] ?? FileText;
                const done = doneSet.has(m.id);
                return (
                  <li key={m.id}>
                    <button type="button" onClick={() => { setModuleId(m.id); setAnswers({}); setQuizResult(null); }}
                      className="flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-left text-sm"
                      style={{ backgroundColor: m.id === moduleId ? 'var(--primary-light)' : undefined }}>
                      {done ? <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--color-success)' }} /> : <Circle className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />}
                      <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                      <span className="flex-1">{i + 1}. {m.title}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </SectionCard>
          <SectionCard
            title={mod ? mod.title : 'Choose a module'}
            description={mod ? `${mod.contentType.toLowerCase()}${mod.durationMinutes ? ` · ${mod.durationMinutes} min` : ''}` : undefined}
            actions={mod && doneSet.has(mod.id) ? <StatusBadge tone="success" dot>Done</StatusBadge> : undefined}
          >
            {mod && (
              <div className="space-y-3">
                {renderContent(mod)}
                {mod.body && <div className="whitespace-pre-wrap text-sm leading-relaxed">{mod.body}</div>}
                <div className="flex flex-wrap gap-2 pt-2">
                  {mod.contentType === 'QUIZ' ? (
                    <Button variant="primary" disabled={busy || Object.keys(answers).length < (mod.questions?.length ?? 0)} onClick={() => void finishModule()}>
                      {busy ? 'Checking…' : 'Submit answers'}
                    </Button>
                  ) : !doneSet.has(mod.id) ? (
                    <Button variant="primary" disabled={busy} onClick={() => void finishModule()}>{busy ? 'Saving…' : 'Mark as done & next'}</Button>
                  ) : null}
                </div>
              </div>
            )}
          </SectionCard>
        </div>
      ) : (
        <>
          {data.enrollments.length === 0 && <EmptyState title="No courses yet" description="Courses HR assigns to you appear here. You can also join one from the catalogue below." />}
          {groups.map(([label, list]) => (
            <SectionCard key={label} title={label} count={list.length}>
              <div className="grid gap-3 md:grid-cols-2">
                {list.map((e) => (
                  <div key={e.id} className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-medium">{e.course.title}</div>
                        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {e.course.modules.length} modules · {e.course.estimatedMinutes} min{e.dueDate ? ` · due ${e.dueDate.slice(0, 10)}` : ''}{e.course.isMandatory ? ' · mandatory' : ''}
                        </div>
                      </div>
                      <StatusBadge tone={TONE[e.status] ?? 'neutral'} dot>{e.status.replace('_', ' ')}</StatusBadge>
                    </div>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                      <div className="h-full" style={{ width: `${e.progressPct}%`, backgroundColor: 'var(--color-success)' }} />
                    </div>
                    <div className="mt-2 flex items-center justify-between text-xs">
                      <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>{e.progressPct}%</span>
                      <Button size="xs" variant={e.status === 'COMPLETED' ? 'secondary' : 'primary'} onClick={() => openCourse(e)}>
                        {e.status === 'COMPLETED' ? 'Review' : e.progressPct > 0 ? 'Continue' : 'Start'}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </SectionCard>
          ))}
          {data.catalogue.length > 0 && (
            <SectionCard title="Course catalogue" description="Published courses you can join yourself." count={data.catalogue.length}>
              <div className="grid gap-3 md:grid-cols-2">
                {data.catalogue.map((c) => (
                  <div key={c.id} className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
                    <div className="font-medium">{c.title}</div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{[c.category, c.level?.toLowerCase(), `${c._count.modules} modules`, `${c.estimatedMinutes} min`].filter(Boolean).join(' · ')}</div>
                    {c.description && <p className="mt-1 line-clamp-2 text-xs">{c.description}</p>}
                    <Button className="mt-2" size="xs" variant="secondary" onClick={() => void join(c.id)}>Join course</Button>
                  </div>
                ))}
              </div>
            </SectionCard>
          )}
        </>
      )}
    </div>
  );
}
