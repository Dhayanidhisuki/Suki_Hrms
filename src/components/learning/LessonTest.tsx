/**
 * LessonTest — the learner's lesson test (Online Learning BRD FR-8, FR-16–24).
 *
 *   Rules first (questions, pass mark, attempts left, time limit), then one
 *   question at a time with one clear Next button, a timer when the lesson has
 *   a time limit (it submits itself at zero), and the result: marks, %, pass
 *   or fail, attempts left — and the correct answers when the settings allow.
 *   Everything is graded on the server; an attempt in progress resumes with
 *   the same questions, deadline, answers and exit count.
 *
 *   Protected screen (FR-11–15): the rules are shown and accepted first; the
 *   test then opens in full screen over the whole page. Switching tab or app
 *   or leaving full screen is warned ("warning 1 of 3") and recorded on the
 *   server; at the limit the server submits the test and flags it for HR.
 *   Copy, cut, paste and right-click are blocked, and Pluto is switched off.
 *   A web page can only detect leaving, not prevent it — phones without full
 *   screen (iPhone) get the same cover and detection, and HR sees
 *   "full screen not available" on the attempt.
 */

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Clock, ClipboardList, ShieldCheck, XCircle } from 'lucide-react';
import { Alert, Button, Checkbox, Spinner, StatusBadge } from '@/components/ui';
import { setTestMode } from '@/lib/learning/testMode';
import PlutoGuide from './PlutoGuide';
import './learning.css';

interface Status {
  questionCount: number; passMarkPct: number; attemptsAllowed: number; attemptsUsed: number; attemptsLeft: number;
  timeLimitMinutes: number | null; screenExitLimit: number; passed: boolean; canStart: boolean; blocked: string | null; inProgressAttemptId: number | null;
  retest: { reason: string; orderedAt: string } | null;
  history: Array<{ attemptNumber: number; round: number; reviewStatus: string; result: string; scorePct: number; marksObtained: number; totalMarks: number; submittedAt: string | null; autoSubmitted: boolean }>;
}
interface PaperQ { id: number; question: string; options: string[]; multiple: boolean; marks: number; negativeMarks: number }
interface Sitting {
  attemptId: number; attemptNumber: number; deadlineAt: string | null; serverNow: string; passMarkPct: number;
  screenExitLimit: number; screenExits: number; savedAnswers: Record<string, number[]>; questions: PaperQ[];
}
interface Result {
  attemptNumber: number; result: 'PASS' | 'FAIL'; marksObtained: number; totalMarks: number; scorePct: number;
  correct: number; wrong: number; unanswered: number; passMarkPct: number; attemptsLeft: number;
  lessonCompleted: boolean; courseCompleted: boolean; autoSubmitted?: boolean;
  answers: Array<{ questionId: number; question: string; correctOptions: string[]; picked: string[]; correctPositions: number[]; explanation: string | null; outcome: string }> | null;
}

interface Props {
  enrollmentId: number;
  moduleId: number;
  /** false while the video still needs watching — the rules show, the start button waits. */
  ready: boolean;
  notReadyText?: string;
  /** The course's final test: a pass completes the course only once HR, an admin or the manager accepts it. */
  final?: boolean;
  onFinished: (r: Result) => void;
  /** Opens the next lesson (Pluto's button after a pass). */
  onNext?: () => void;
}

/** Ends the protected mode: Pluto back, full screen off. */
function leaveProtected() {
  setTestMode(false);
  if (typeof document !== 'undefined' && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
}

const fmtClock = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s % 60)).padStart(2, '0')}`;

export default function LessonTest({ enrollmentId, moduleId, ready, notReadyText, final, onFinished, onNext }: Props) {
  const base = `/api/my-courses/${enrollmentId}/modules/${moduleId}/test`;
  const [status, setStatus] = useState<Status | null>(null);
  const [sitting, setSitting] = useState<Sitting | null>(null);
  const [answers, setAnswers] = useState<Record<number, number[]>>({});
  const [index, setIndex] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState<number | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [exits, setExits] = useState(0);
  /** Warning shown after a counted exit: "warning N of limit". */
  const [warning, setWarning] = useState<number | null>(null);
  const [exitNotice, setExitNotice] = useState<string | null>(null);
  const submitted = useRef(false);
  const answersRef = useRef(answers);
  useEffect(() => { answersRef.current = answers; }, [answers]);

  const loadStatus = useCallback(async () => {
    const res = await fetch(base);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setError(body.error ?? 'Could not load the test'); return; }
    setStatus(body);
  }, [base]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void loadStatus(); }, [loadStatus, ready]);

  const fullscreenOk = useRef(false);
  const start = async () => {
    setBusy(true);
    setError(null);
    // Full screen must be asked for inside the click itself, before any await.
    fullscreenOk.current = false;
    const fs = document.fullscreenEnabled && !document.fullscreenElement
      // Some browsers / embedded views never settle this promise — don't let the test hang on "Opening…".
      ? Promise.race([
          document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => { fullscreenOk.current = true; }, () => {}),
          new Promise<void>((r) => window.setTimeout(r, 1500)),
        ])
      : Promise.resolve();
    try {
      const res = await fetch(base, { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Could not start the test');
      await fs;
      submitted.current = false;
      const saved: Record<number, number[]> = {};
      for (const [k, v] of Object.entries((body.savedAnswers ?? {}) as Record<string, number[]>)) saved[Number(k)] = v;
      setAnswers(saved);
      setExits(body.screenExits ?? 0);
      setWarning(null);
      setExitNotice(null);
      setIndex(0);
      setResult(null);
      setSitting(body);
      if (!fullscreenOk.current) void sendEvent(body.attemptId, { kind: 'EXIT', reason: 'NO_FULLSCREEN' });
    } catch (err) {
      await fs;
      leaveProtected();
      setError(err instanceof Error ? err.message : 'Could not start the test');
      void loadStatus();
    } finally {
      setBusy(false);
    }
  };

  const finish = useCallback((r: Result) => {
    submitted.current = true;
    leaveProtected();
    setResult(r);
    setSitting(null);
    setWarning(null);
    onFinished(r);
    void loadStatus();
  }, [onFinished, loadStatus]);

  /** Save answers / report an exit. A response with `submitted` means the server closed the test. */
  const sendEvent = useCallback(async (attemptId: number, ev: { kind: 'SAVE' | 'EXIT'; reason?: string }) => {
    try {
      const res = await fetch(`${base}/${attemptId}/event`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
        body: JSON.stringify({ ...ev, answers: answersRef.current }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return null;
      return body as { screenExits: number; screenExitLimit: number; counted: boolean; submitted: Result | null };
    } catch {
      return null;
    }
  }, [base]);

  const submit = useCallback(async (auto = false) => {
    if (!sitting || submitted.current) return;
    submitted.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${base}/${sitting.attemptId}/submit`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ answers, auto }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Could not submit');
      finish(body);
    } catch (err) {
      submitted.current = false;
      setError(err instanceof Error ? err.message : 'Could not submit');
    } finally {
      setBusy(false);
    }
  }, [sitting, base, answers, finish]);

  // Timer: server deadline, corrected for the gap between the server's clock and this device's.
  useEffect(() => {
    if (!sitting?.deadlineAt) return;
    const skew = new Date(sitting.serverNow).getTime() - Date.now();
    const end = new Date(sitting.deadlineAt).getTime();
    const tick = () => {
      const s = Math.max(0, Math.round((end - (Date.now() + skew)) / 1000));
      setLeft(s);
      if (s === 0) void submit(true);
    };
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [sitting, submit]);

  // Protected mode while answering: Pluto off, exits detected and reported.
  const attemptId = sitting?.attemptId ?? null;
  useEffect(() => {
    if (attemptId == null) return;
    setTestMode(true);
    // Ignore signals in the first moment (the full-screen switch itself can blur the window).
    const armedAt = Date.now() + 1500;
    let last = 0;
    const exit = async (reason: string) => {
      if (submitted.current || Date.now() < armedAt || Date.now() - last < 1500) return;
      last = Date.now();
      const r = await sendEvent(attemptId, { kind: 'EXIT', reason });
      if (!r || submitted.current) return;
      setExits(r.screenExits);
      if (r.submitted) {
        setExitNotice(`The test was submitted for you because you left the test screen ${r.screenExits} times. HR and your manager have been told.`);
        finish(r.submitted);
      } else if (r.counted) {
        setWarning(r.screenExits);
      }
    };
    const onVisibility = () => { if (document.visibilityState === 'hidden') void exit('TAB_HIDDEN'); };
    const onBlur = () => void exit('WINDOW_BLUR');
    const onFullscreen = () => { if (fullscreenOk.current && !document.fullscreenElement) void exit('FULLSCREEN_EXIT'); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    document.addEventListener('fullscreenchange', onFullscreen);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('fullscreenchange', onFullscreen);
    };
  }, [attemptId, sendEvent, finish]);

  // Leaving the page (or unmounting) ends protected mode.
  useEffect(() => () => leaveProtected(), []);

  // Save answers shortly after each change, so a resume or an auto-submit keeps them.
  useEffect(() => {
    if (attemptId == null || submitted.current) return;
    const t = window.setTimeout(() => { void sendEvent(attemptId, { kind: 'SAVE' }); }, 1500);
    return () => window.clearTimeout(t);
  }, [answers, attemptId, sendEvent]);

  const backToTest = () => {
    setWarning(null);
    if (fullscreenOk.current && document.fullscreenEnabled && !document.fullscreenElement) {
      void document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    }
  };

  const block = (e: React.SyntheticEvent) => e.preventDefault();

  const pick = (q: PaperQ, pos: number) => setAnswers((a) => {
    const cur = a[q.id] ?? [];
    if (!q.multiple) return { ...a, [q.id]: [pos] };
    return { ...a, [q.id]: cur.includes(pos) ? cur.filter((x) => x !== pos) : [...cur, pos].sort() };
  });

  if (error && !status) return <Alert tone="danger">{error}</Alert>;
  if (!status) return <div className="flex justify-center p-4"><Spinner /></div>;

  /* ── Taking the test ── */
  if (sitting) {
    const q = sitting.questions[index]!;
    const last = index === sitting.questions.length - 1;
    const answered = Object.values(answers).filter((x) => x.length).length;
    // Portalled to <body>: the lesson card animates with a transform, which would trap a
    // `fixed` layer inside the card instead of covering the screen.
    return createPortal(
      <div
        className="fixed inset-0 z-[200] overflow-y-auto select-none"
        style={{ backgroundColor: 'var(--bg-app)', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}
        onCopy={block} onCut={block} onPaste={block} onContextMenu={block} onDragStart={block}
        role="dialog" aria-modal="true" aria-label="Lesson test"
      >
      <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col justify-center px-4 py-6">
      <div className="space-y-4 rounded-2xl border p-4 sm:p-6" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
        <div className="flex items-center justify-between gap-3 text-xs" style={{ color: 'var(--text-muted)' }}>
          <span>Question {index + 1} of {sitting.questions.length} · attempt {sitting.attemptNumber}{exits > 0 ? ` · left the screen ${exits} of ${sitting.screenExitLimit}` : ''}</span>
          {sitting.deadlineAt && left != null && (
            <span className="inline-flex items-center gap-1 font-semibold tabular-nums" style={{ color: left < 60 ? 'var(--color-danger)' : 'var(--text-primary)' }}>
              <Clock className="h-3.5 w-3.5" /> {fmtClock(left)}
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Questions">
          {sitting.questions.map((qq, i) => {
            const done = (answers[qq.id] ?? []).length > 0;
            const here = i === index;
            return (
              <button key={qq.id} type="button" role="tab" aria-selected={here} aria-label={`Question ${i + 1}${done ? ', answered' : ''}`}
                onClick={() => setIndex(i)}
                className="h-7 w-7 rounded-full border-2 text-[11px] font-semibold tabular-nums transition-colors duration-200 motion-reduce:transition-none"
                style={{ borderColor: here ? 'var(--primary)' : done ? 'var(--primary)' : 'var(--border-main)', backgroundColor: done ? 'var(--primary)' : here ? 'var(--primary-light)' : 'transparent', color: done ? '#fff' : here ? 'var(--primary)' : 'var(--text-muted)' }}>
                {i + 1}
              </button>
            );
          })}
        </div>
        <div key={q.id} className="learn-enter">
          <p className="text-base font-semibold leading-snug">{q.question}</p>
          <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
            {q.multiple ? 'Pick every correct answer. ' : ''}{q.marks} mark{q.marks === 1 ? '' : 's'}{q.negativeMarks ? ` · −${q.negativeMarks} if wrong` : ''}
          </p>
        </div>
        <div className="space-y-2">
          {q.options.map((o, pos) => {
            const on = (answers[q.id] ?? []).includes(pos);
            return (
              <button key={pos} type="button" onClick={() => pick(q, pos)}
                role={q.multiple ? 'checkbox' : 'radio'} aria-checked={on}
                className="flex w-full cursor-pointer items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left text-sm font-medium transition-colors duration-200 motion-reduce:transition-none"
                style={{ borderColor: on ? 'var(--primary)' : 'var(--border-main)', backgroundColor: on ? 'var(--primary-light)' : 'transparent' }}>
                <span className="learn-letter" aria-hidden
                  style={{ borderColor: on ? 'var(--primary)' : 'var(--border-main)', backgroundColor: on ? 'var(--primary)' : 'transparent', color: on ? '#fff' : 'var(--text-muted)' }}>
                  {String.fromCharCode(65 + pos)}
                </span>
                {o}
              </button>
            );
          })}
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="flex items-center justify-between gap-2 pt-1">
          <Button variant="ghost" disabled={index === 0 || busy} onClick={() => setIndex((i) => i - 1)}>Back</Button>
          {last ? (
            <Button variant="primary" size="md" className="learn-press rounded-xl" disabled={busy} onClick={() => void submit()}>
              {busy ? 'Submitting…' : `Submit (${answered}/${sitting.questions.length} answered)`}
            </Button>
          ) : (
            <Button variant="primary" size="md" className="learn-press rounded-xl px-8" onClick={() => setIndex((i) => i + 1)}>Next</Button>
          )}
        </div>
      </div>
      </div>
      {warning != null && (
        <div className="fixed inset-0 z-[210] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.55)' }} role="alertdialog" aria-modal="true">
          <div className="w-full max-w-sm space-y-3 rounded-2xl p-5 text-center" style={{ backgroundColor: 'var(--bg-card)' }}>
            <AlertTriangle className="mx-auto h-8 w-8" style={{ color: 'var(--color-warning)' }} />
            <p className="text-base font-semibold">Please stay here.</p>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              This is warning {warning} of {sitting.screenExitLimit}. At {sitting.screenExitLimit} the test is submitted for you and HR / admin is told.
            </p>
            <Button variant="primary" size="md" className="w-full" onClick={backToTest}>Back to the test</Button>
          </div>
        </div>
      )}
      </div>,
      document.body,
    );
  }

  /* ── Rules, history and last result ── */
  return (
    <div className="learn-enter space-y-4 rounded-2xl border p-4 sm:p-5" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>
            <ClipboardList className="h-4 w-4" aria-hidden />
          </span>
          {final ? 'About the test' : 'Questions for this lesson'}
        </div>
        {status.passed ? <StatusBadge tone="success" dot>Passed</StatusBadge>
          : status.history.length ? <StatusBadge tone="warning" dot>Not passed yet</StatusBadge> : null}
      </div>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ['Questions', String(status.questionCount)],
          ['Pass mark', `${status.passMarkPct}%`],
          ['Attempts left', `${status.attemptsLeft} of ${status.attemptsAllowed}`],
          ['Time', status.timeLimitMinutes ? `${status.timeLimitMinutes} min` : 'No limit'],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl px-3 py-2" style={{ backgroundColor: 'var(--bg-subtle)' }}>
            <dt className="text-[11px] font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>{k}</dt>
            <dd className="text-base font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>

      {(() => {
        // Pluto's one message for this moment (BRD §6) — numbers from the lesson settings.
        if (exitNotice) return <Alert tone="danger">{exitNotice}</Alert>;
        if (result) {
          const detail = `${result.marksObtained} of ${result.totalMarks} marks (${result.scorePct}%), pass mark ${result.passMarkPct}% · ${result.correct} right, ${result.wrong} wrong, ${result.unanswered} not answered`;
          if (result.result === 'PASS') {
            return <PlutoGuide tone="success" detail={detail}
              message={final ? 'Well done! HR, an admin or your manager will now accept your result — the course completes then.' : result.lessonCompleted ? 'Well done! The next lesson is open.' : 'Well done! You passed.'}
              actionLabel={!final && result.lessonCompleted && onNext ? 'Next lesson' : undefined} onAction={onNext} />;
          }
          return <PlutoGuide tone="warning" detail={detail}
            message={result.attemptsLeft > 0
              ? `Not this time. You have ${result.attemptsLeft} attempt${result.attemptsLeft === 1 ? '' : 's'} left.`
              : 'Not this time. HR, an admin or your manager will review and tell you about a retest.'} />;
        }
        if (status.retest && !status.passed) {
          return <PlutoGuide tone="warning" detail={`Reason: ${status.retest.reason}. Your attempts start afresh.`}
            message={final ? 'Pass the lessons you were sent back to, then retake this test.' : 'Watch the video again, then retake the test.'} />;
        }
        if (!status.passed && ready && !status.blocked && !status.history.length) {
          return <PlutoGuide message={`${status.questionCount} question${status.questionCount === 1 ? '' : 's'}. You need ${status.passMarkPct}%. Please stay on this screen.`} />;
        }
        return null;
      })()}
      {result?.answers && <AnswerReview result={result} />}

      {status.history.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Your attempts</div>
          {status.history.map((h) => {
            const pass = h.result === 'PASS';
            return (
              <div key={`${h.round}-${h.attemptNumber}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-3 py-2 text-sm" style={{ borderColor: 'var(--border-main)' }}>
                {pass ? <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--color-success)' }} aria-hidden /> : <XCircle className="h-4 w-4 shrink-0" style={{ color: 'var(--color-danger)' }} aria-hidden />}
                <span className="font-medium">Attempt {h.attemptNumber}{h.round ? ` · retest ${h.round}` : ''}</span>
                <span className="font-semibold tabular-nums" style={{ color: pass ? 'var(--color-success)' : 'var(--color-danger)' }}>{h.scorePct}%</span>
                <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>{h.marksObtained} of {h.totalMarks} marks</span>
                {h.reviewStatus === 'ACCEPTED' && <StatusBadge tone="success">Accepted</StatusBadge>}
                {h.reviewStatus === 'RETEST_ORDERED' && <StatusBadge tone="warning">Retest ordered</StatusBadge>}
                {h.autoSubmitted && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Submitted for you (time up or left the screen)</span>}
              </div>
            );
          })}
        </div>
      )}

      {error && <Alert tone="danger">{error}</Alert>}
      {!status.passed && (
        !ready ? (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{notReadyText ?? 'The test opens after the video.'}</p>
        ) : status.blocked && !status.inProgressAttemptId ? (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{status.blocked}</p>
        ) : (
          <div className="space-y-3">
          <div className="rounded-xl border p-3 text-sm" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
            <div className="mb-1 flex items-center gap-2 font-semibold"><ShieldCheck className="h-4 w-4" style={{ color: 'var(--primary)' }} /> Before you start</div>
            <ul className="list-disc space-y-0.5 pl-5 text-xs" style={{ color: 'var(--text-muted)' }}>
              <li>The test opens in full screen. Stay on it until you submit.</li>
              <li>Switching to another tab or app, or leaving full screen, is recorded. After {status.screenExitLimit} times the test is submitted for you and HR / admin is told.</li>
              <li>Copy, paste and right-click are off during the test.</li>
              {status.timeLimitMinutes ? <li>You have {status.timeLimitMinutes} minutes; the test submits itself when time is up.</li> : null}
            </ul>
            <div className="mt-2.5">
              <Checkbox checked={agreed} onChange={setAgreed} label="I understand" />
            </div>
          </div>
          <Button variant="primary" size="md" className="learn-press rounded-xl" disabled={busy || !status.canStart || !agreed} onClick={() => void start()}>
            {busy ? 'Opening…' : status.inProgressAttemptId ? 'Continue the test' : status.history.length ? 'Try again' : 'Start the test'}
          </Button>
          </div>
        )
      )}
    </div>
  );
}

function AnswerReview({ result }: { result: Result }) {
  const list = result.answers ?? [];
  if (!list.length) return null;
  const tone = (o: string) => (o === 'CORRECT' ? 'var(--color-success)' : o === 'WRONG' ? 'var(--color-danger)' : 'var(--text-muted)');
  return (
    <details className="rounded-lg border p-3 text-sm" style={{ borderColor: 'var(--border-main)' }}>
      <summary className="cursor-pointer font-semibold">See the answers</summary>
      <ol className="mt-2 space-y-3">
        {list.map((a, i) => (
          <li key={a.questionId}>
            <div className="font-medium">{i + 1}. {a.question}</div>
            <div className="text-xs">
              <span style={{ color: tone(a.outcome) }}>{a.outcome === 'UNANSWERED' ? 'Not answered' : a.outcome === 'CORRECT' ? 'Right' : `Your answer: ${a.picked.join(', ')}`}</span>
              {a.outcome !== 'CORRECT' && <> · Correct: <strong>{a.correctOptions.join(', ')}</strong></>}
            </div>
            {a.explanation && <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{a.explanation}</div>}
          </li>
        ))}
      </ol>
    </details>
  );
}
