'use client';

/**
 * Sessions → "Evaluate": one classroom session's results per attendee —
 * attendance, test, effectiveness and certificate — with the steps of the
 * session on top (marked → tested → closed → evaluated → certified), so HR
 * sees what is left and where to do it. Read-only: existing GET endpoints.
 */

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Check } from 'lucide-react';
import { Button, OverlayModal, Spinner, StatusBadge, type BadgeTone } from '@/components/ui';
import { humanizeStatus } from '@/hooks/useStatusTabs';

interface Session { id: number; title: string | null; scheduledDate: string | null; status: string; trainingProgram: { id: number; name: string } }
interface Attempt { scorePercent: number; result: string; submittedAt: string | null }
interface Row {
  employeeId: number;
  attendance: string | null;
  test: Attempt | null;
  effectiveness: { rating: string | null; postScore: number | null } | null;
  certificate: string | null;
}
interface Results { rows: Row[]; hasTest: boolean; waiting: number }

const CONFIRMED = new Set(['APPROVED', 'NOMINATED']);
const WAITING = new Set(['PENDING', 'RETURNED']);
const ATT_TONE: Record<string, BadgeTone> = { PRESENT: 'success', LATE: 'warning', ABSENT: 'danger', EXCUSED: 'info' };
const RATING_TONE: Record<string, BadgeTone> = { EXCELLENT: 'success', GOOD: 'success', AVERAGE: 'warning', POOR: 'danger' };
const attended = (s: string | null) => s === 'PRESENT' || s === 'LATE';

const getJson = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const dataOf = <T,>(j: unknown): T[] => (Array.isArray((j as { data?: unknown })?.data) ? (j as { data: T[] }).data : []);

type StepState = 'done' | 'now' | 'todo' | 'skip';
function Step({ state, label, detail }: { state: StepState; label: string; detail: string }) {
  const look = {
    done: { bg: 'var(--color-success-bg)', fg: 'var(--color-success-text)', border: 'var(--color-success)' },
    now: { bg: 'var(--primary-light)', fg: 'var(--primary)', border: 'var(--primary)' },
    todo: { bg: 'var(--bg-subtle)', fg: 'var(--text-muted)', border: 'var(--border-main)' },
    skip: { bg: 'var(--bg-subtle)', fg: 'var(--text-muted)', border: 'var(--border-main)' },
  }[state];
  return (
    <li className="min-w-0 flex-1 rounded-lg border px-2.5 py-2" style={{ backgroundColor: look.bg, borderColor: look.border }}>
      <div className="flex items-center gap-1 text-xs font-semibold" style={{ color: look.fg }}>
        {state === 'done' && <Check className="h-3.5 w-3.5" aria-hidden />}
        {label}
        {state === 'now' && <span className="ml-auto text-[10px] font-medium uppercase">Next</span>}
      </div>
      <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>{detail}</div>
    </li>
  );
}

export default function SessionResults({ session, nameOf, onClose }: {
  session: Session;
  nameOf: (employeeId: number) => string;
  onClose: () => void;
}) {
  const [data, setData] = useState<Results | null>(null);

  useEffect(() => {
    let alive = true;
    const id = session.id;
    const programId = session.trainingProgram.id;
    void (async () => {
      const [noms, att, bySession, byProgram, eff, certs] = await Promise.all([
        getJson(`/api/training-nominations?scheduleId=${id}&limit=500`),
        getJson(`/api/training-attendance?scheduleId=${id}`),
        getJson(`/api/assessments?scheduleId=${id}&limit=100`),
        getJson(`/api/assessments?programId=${programId}&limit=100`),
        getJson(`/api/training-effectiveness?scheduleId=${id}&limit=500`),
        getJson(`/api/training-certificates?programId=${programId}&limit=500`),
      ]);
      const nomList = dataOf<{ employeeId: number; status: string }>(noms);
      const attBy = new Map(dataOf<{ employeeId: number; status: string }>(att).map((a) => [a.employeeId, a.status]));
      // The session's own test; otherwise the program's (a test is often set up once per program). Pre-tests don't count.
      const own = dataOf<{ id: number; assessmentType: string }>(bySession).filter((a) => a.assessmentType !== 'PRE');
      const tests = own.length ? own : dataOf<{ id: number; assessmentType: string }>(byProgram).filter((a) => a.assessmentType !== 'PRE');
      const people = nomList.filter((n) => CONFIRMED.has(n.status)).map((n) => n.employeeId);
      // Latest submitted attempt per person across those tests (attempts are looked up per test and person).
      const attemptLists = await Promise.all(
        people.flatMap((emp) => tests.map((t) => getJson(`/api/assessment-attempts?assessmentId=${t.id}&employeeId=${emp}`).then((j) => ({ emp, list: (j?.attempts ?? []) as Attempt[] })))),
      );
      const latest = new Map<number, Attempt>();
      for (const { emp, list } of attemptLists) {
        for (const a of list) {
          if (!a.submittedAt) continue;
          const cur = latest.get(emp);
          if (!cur || (cur.submittedAt ?? '') < a.submittedAt) latest.set(emp, a);
        }
      }
      const effBy = new Map<number, { rating: string | null; postScore: number | null }>();
      for (const e of dataOf<{ employeeId: number; effectivenessRating: string | null; postScore: number | null }>(eff)) {
        effBy.set(e.employeeId, { rating: e.effectivenessRating, postScore: e.postScore });
      }
      const certBy = new Map(
        dataOf<{ employeeId: number; trainingScheduleId: number | null; certificateNumber: string }>(certs)
          .filter((c) => c.trainingScheduleId === id)
          .map((c) => [c.employeeId, c.certificateNumber]),
      );
      if (!alive) return;
      setData({
        hasTest: tests.length > 0,
        waiting: nomList.filter((n) => WAITING.has(n.status)).length,
        rows: people.map((emp) => ({
          employeeId: emp,
          attendance: attBy.get(emp) ?? null,
          test: latest.get(emp) ?? null,
          effectiveness: effBy.get(emp) ?? null,
          certificate: certBy.get(emp) ?? null,
        })).sort((a, b) => nameOf(a.employeeId).localeCompare(nameOf(b.employeeId))),
      });
    })();
    return () => { alive = false; };
  }, [session.id, session.trainingProgram.id, nameOf]);

  const rows = data?.rows ?? [];
  const came = rows.filter((r) => attended(r.attendance));
  const marked = rows.filter((r) => r.attendance).length;
  const tested = came.filter((r) => r.test).length;
  const passed = came.filter((r) => r.test?.result === 'PASS').length;
  const evaluated = came.filter((r) => r.effectiveness).length;
  const certified = rows.filter((r) => r.certificate).length;
  const closed = session.status === 'COMPLETED';

  // Steps in order; the first one not done is "Next".
  const raw: [boolean | null, string, string][] = [
    [rows.length > 0 && marked === rows.length, 'Attendance', `${marked} of ${rows.length} marked`],
    [data?.hasTest ? tested === came.length && came.length > 0 : null, 'Test', data?.hasTest ? `${tested} of ${came.length} took it · ${passed} passed` : 'No test set up'],
    [closed, 'Session closed', closed ? 'History written' : 'Close it in the list'],
    [came.length > 0 && evaluated === came.length, 'Effectiveness', `${evaluated} of ${came.length} evaluated`],
    [certified > 0, 'Certificates', `${certified} issued`],
  ];
  let nextGiven = false;
  const steps = raw.map(([done, label, detail]) => {
    let state: StepState = done === null ? 'skip' : done ? 'done' : 'todo';
    if (state === 'todo' && !nextGiven) { state = 'now'; nextGiven = true; }
    return { state, label, detail };
  });

  const cell = (v: ReactNode) => <td className="py-2 pr-3 align-top">{v}</td>;
  const muted = (t: string) => <span style={{ color: 'var(--text-muted)' }}>{t}</span>;
  const absentees = rows.filter((r) => r.attendance === 'ABSENT').length;

  return (
    <OverlayModal
      open
      size="5xl"
      title="Evaluate attendees"
      subtitle={`${session.title || session.trainingProgram.name} — ${session.scheduledDate ? new Date(`${session.scheduledDate.slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'no date'}`}
      onClose={onClose}
      footer={
        <>
          {absentees > 0 && (
            <Link href={`/learning/nominations`} className="mr-auto text-sm font-medium hover:underline" style={{ color: 'var(--primary)' }}>
              Nominate the {absentees} absent {absentees === 1 ? 'person' : 'people'} to another session
            </Link>
          )}
          <Button variant="secondary" onClick={onClose}>Close</Button>
        </>
      }
    >
      {!data ? (
        <div className="flex justify-center py-8"><Spinner size={28} /></div>
      ) : (
        <div className="space-y-4">
          <ol className="flex flex-col gap-2 sm:flex-row" aria-label="Session steps">
            {steps.map((s) => <Step key={s.label} {...s} />)}
          </ol>

          {data.waiting > 0 && (
            <p className="text-xs" style={{ color: 'var(--color-warning-text)' }}>
              {data.waiting} more nominated but never approved — they are not part of this session.
            </p>
          )}

          {rows.length === 0 ? (
            <p className="py-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>No approved nominees for this session.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    <th className="py-1.5 pr-3 font-medium">Employee</th>
                    <th className="py-1.5 pr-3 font-medium">Attendance</th>
                    <th className="py-1.5 pr-3 font-medium">Test</th>
                    <th className="py-1.5 pr-3 font-medium">Effectiveness</th>
                    <th className="py-1.5 pr-3 font-medium">Certificate</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const here = attended(r.attendance);
                    return (
                      <tr key={r.employeeId} className="border-t" style={{ borderColor: 'var(--border-main)', opacity: r.attendance && !here ? 0.7 : 1 }}>
                        {cell(<span className="font-medium" style={{ color: 'var(--text-primary)' }}>{nameOf(r.employeeId)}</span>)}
                        {cell(r.attendance
                          ? <StatusBadge tone={ATT_TONE[r.attendance] ?? 'neutral'} size="xs">{humanizeStatus(r.attendance)}</StatusBadge>
                          : <span style={{ color: 'var(--color-warning-text)' }}>Not marked</span>)}
                        {cell(!here ? muted('—') : !data.hasTest ? muted('No test') : r.test
                          ? <span className="inline-flex items-center gap-1.5"><b className="tabular-nums">{r.test.scorePercent}%</b><StatusBadge tone={r.test.result === 'PASS' ? 'success' : r.test.result === 'FAIL' ? 'danger' : 'warning'} size="xs">{humanizeStatus(r.test.result)}</StatusBadge></span>
                          : muted('Not taken'))}
                        {cell(!here ? muted('—') : r.effectiveness
                          ? (r.effectiveness.rating
                            ? <StatusBadge tone={RATING_TONE[r.effectiveness.rating] ?? 'neutral'} size="xs">{humanizeStatus(r.effectiveness.rating)}</StatusBadge>
                            : muted('Entered'))
                          : closed
                            ? <Link href={`/learning/effectiveness?scheduleId=${session.id}&employeeId=${r.employeeId}`} className="text-xs font-medium hover:underline" style={{ color: 'var(--primary)' }}>Evaluate →</Link>
                            : muted('After closing'))}
                        {cell(r.certificate ? <span className="text-xs tabular-nums">{r.certificate}</span> : muted(here ? (closed ? 'Not issued' : 'After closing') : '—'))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Absent people get no history, test or certificate from this session — nominate them to another batch.
            Tests are set up in <Link href="/learning/assessments" className="underline">Tests</Link>; passing raises the level through the score bands.
          </p>
        </div>
      )}
    </OverlayModal>
  );
}
