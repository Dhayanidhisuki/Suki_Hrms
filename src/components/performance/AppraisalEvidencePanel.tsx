'use client';

/**
 * Appraisal evidence (2026-12-08; Learning 2026-12-12) — the system-worked score parts beside
 * the lead's rating form: Attendance & Conduct (Time Office + Discipline
 * Register, with the days and incidents behind each figure) and 360 feedback
 * (averages per question, comments; the lead / HR also see and manage who
 * was asked). Data: GET /api/performance/goal-assignment/[id]/evidence.
 * Shown on Team Assessment, HR Finalisation and (read-only, no rater names)
 * My Assessment. The Learning part shows courses on time, test scores and skills met
 * from the Learning module. Hidden when the cycle gives all three parts weight 0.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, ChevronDown, ChevronRight, GraduationCap, Users } from 'lucide-react';
import { Button, InfoTip, MultiSelect, Spinner, StatusBadge, useConfirm, useToast, type BadgeTone } from '@/components/ui';
import { fetchEmployeeRefs, type EmployeeRef } from '@/lib/employee-form-fields';
import { empId } from '@/lib/employeeId';
import { formatDate } from '@/lib/format-date';

interface Line { key: string; label: string; detail: string; points: number }
interface Facts {
  from: string; to: string; lateDays: number; lateMinutes: number; earlyDays: number; earlyMinutes: number;
  absentDays: number; lopDays: number; hoursPct: number | null; daysRecorded: number;
  flaggedDays?: Array<{ date: string; status: string; lateMinutes: number; earlyMinutes: number; workedMinutes: number }>;
  incidents: Array<{ id: number; date: string; type: string; severity: string; description: string; actionTaken: string; status: string }>;
}
interface Evidence {
  weights: { kpi: number; competency: number; attendance: number; feedback: number; learning?: number };
  learning?: {
    score: number | null; frozen: boolean;
    lines: Array<{ key: string; label: string; detail: string; score: number | null; weight: number }>;
    facts: { from: string; to: string; coursesCompleted: number; certificatesInPeriod: number };
  } | null;
  attendance: { score: number | null; lines: Line[]; facts: Facts; frozen: boolean } | null;
  feedback: {
    weightPct: number; minResponses: number; asked: number; responses: number; score: number | null;
    perQuestion: Array<{ code: string; text: string; answers: number; average: number | null }>;
    comments: string[];
    requests: Array<{ id: number; raterEmployeeId: number; rater: string; relation: string; status: string; dueDate: string | null; declineReason: string | null }>;
  } | null;
  canManageFeedback: boolean;
}

const tone = (score: number | null): BadgeTone => (score == null ? 'neutral' : score >= 85 ? 'success' : score >= 60 ? 'warning' : 'danger');
const hm = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`);
const REQ_TONE: Record<string, BadgeTone> = { PENDING: 'warning', SUBMITTED: 'success', DECLINED: 'neutral' };
const RELATIONS = [
  { value: 'PEER', label: 'Peer' }, { value: 'JUNIOR', label: 'Junior' },
  { value: 'SENIOR', label: 'Senior' }, { value: 'OTHER_DEPT', label: 'Other department' },
];

export default function AppraisalEvidencePanel({ goalSetId, employeeId }: { goalSetId: number; employeeId: number }) {
  const toast = useToast();
  const { confirm } = useConfirm();
  const [data, setData] = useState<Evidence | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [employees, setEmployees] = useState<EmployeeRef[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [relation, setRelation] = useState('PEER');
  const [due, setDue] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/performance/goal-assignment/${goalSetId}/evidence`);
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.error ?? 'Could not load the appraisal evidence');
      setData(b as Evidence);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [goalSetId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (asking && !employees.length) fetchEmployeeRefs().then(setEmployees); }, [asking, employees.length]);

  const askedIds = useMemo(() => new Set((data?.feedback?.requests ?? []).filter((r) => r.status !== 'CANCELLED').map((r) => r.raterEmployeeId)), [data]);
  const options = useMemo(() => employees
    .filter((e) => e.id !== employeeId && !askedIds.has(e.id))
    .map((e) => ({ value: String(e.id), label: `${e.firstName} ${e.lastName} (${empId(e)})` })), [employees, employeeId, askedIds]);

  if (error) return <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{error}</p>;
  if (!data) return <div className="flex justify-center py-3"><Spinner /></div>;
  const { weights, attendance, feedback, learning } = data;
  const learningW = weights.learning ?? 0;
  if (weights.attendance <= 0 && weights.feedback <= 0 && learningW <= 0) return null;

  const ask = async () => {
    if (!picked.length) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/performance/goal-assignment/${goalSetId}/feedback-requests`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ raters: picked.map((id) => ({ employeeId: Number(id), relation })), dueDate: due || null }),
      });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.error ?? 'Could not ask for feedback');
      toast.success(`Asked ${b.asked} colleague${b.asked === 1 ? '' : 's'} for feedback.`);
      setPicked([]); setAsking(false);
      void load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (id: number, rater: string) => {
    if (!(await confirm({ title: 'Cancel request', message: `Stop asking ${rater} for feedback?`, confirmLabel: 'Cancel request', tone: 'danger' }))) return;
    const r = await fetch(`/api/performance/goal-assignment/${goalSetId}/feedback-requests?requestId=${id}`, { method: 'DELETE' });
    const b = await r.json().catch(() => ({}));
    if (!r.ok) { toast.error(b.error ?? 'Could not cancel'); return; }
    void load();
  };

  const f = attendance?.facts;
  const days = (key: string) => (f?.flaggedDays ?? []).filter((d) =>
    key === 'LATE' ? d.lateMinutes > 0 : key === 'EARLY' ? d.earlyMinutes > 0 : key === 'ABSENT' ? ['Absent', 'LOP', 'HalfDay'].includes(d.status) : false);

  return (
    <div className="space-y-3">
      {weights.attendance > 0 && (
        <div className="rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b p-2.5" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
            <div className="flex items-center gap-2 font-medium">
              <CalendarClock className="h-4 w-4" aria-hidden style={{ color: 'var(--primary)' }} />
              Attendance &amp; conduct
              <InfoTip text="Worked out by the system from Time Office and the Discipline Register for the appraisal period. Starts at 100; each line below takes points off. It is part of the final score — the lead does not enter it." />
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {f && <span style={{ color: 'var(--text-muted)' }}>{formatDate(f.from)} – {formatDate(f.to)}{attendance?.frozen ? ' · frozen at final score' : ''}</span>}
              <StatusBadge tone="neutral">Weight {weights.attendance}%</StatusBadge>
              <StatusBadge tone={tone(attendance?.score ?? null)}>Score {attendance?.score == null ? '—' : attendance.score}</StatusBadge>
            </div>
          </div>
          {!attendance || attendance.score == null ? (
            <p className="p-2.5 text-sm" style={{ color: 'var(--text-muted)' }}>No attendance recorded in the appraisal period yet — this part is left out of the score.</p>
          ) : (
            <table className="w-full text-sm">
              <tbody>
                {attendance.lines.map((l) => {
                  const list = l.key === 'DISCIPLINE' ? f?.incidents ?? [] : days(l.key);
                  const canOpen = list.length > 0 && l.key !== 'HOURS';
                  return (
                    <FragmentRow key={l.key}>
                      <tr className="border-t first:border-t-0" style={{ borderColor: 'var(--border-main)' }}>
                        <td className="px-2.5 py-1.5">
                          {canOpen ? (
                            <button type="button" className="inline-flex items-center gap-1 font-medium" onClick={() => setOpen(open === l.key ? null : l.key)}>
                              {open === l.key ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}{l.label}
                            </button>
                          ) : <span className="pl-[18px]">{l.label}</span>}
                        </td>
                        <td className="px-2.5 py-1.5" style={{ color: 'var(--text-muted)' }}>
                          {l.detail}
                          {l.key === 'LATE' && f && f.lateMinutes > 0 ? ` · ${hm(f.lateMinutes)} in all` : ''}
                          {l.key === 'EARLY' && f && f.earlyMinutes > 0 ? ` · ${hm(f.earlyMinutes)} in all` : ''}
                        </td>
                        <td className="w-20 px-2.5 py-1.5 text-right font-medium tabular-nums" style={{ color: l.points > 0 ? 'var(--danger)' : 'var(--text-muted)' }}>
                          {l.points > 0 ? `−${l.points}` : '0'}
                        </td>
                      </tr>
                      {open === l.key && (
                        <tr><td colSpan={3} className="px-2.5 pb-2">
                          <div className="max-h-48 overflow-y-auto rounded border text-xs" style={{ borderColor: 'var(--border-main)' }}>
                            {l.key === 'DISCIPLINE'
                              ? (f?.incidents ?? []).map((i) => (
                                  <div key={i.id} className="flex gap-2 border-b px-2 py-1 last:border-b-0" style={{ borderColor: 'var(--border-main)' }}>
                                    <span className="w-20 shrink-0">{formatDate(i.date)}</span>
                                    <StatusBadge tone={i.severity === 'SEVERE' ? 'danger' : i.severity === 'MAJOR' ? 'warning' : 'info'}>{i.severity}</StatusBadge>
                                    <span className="flex-1">{i.description}</span>
                                    <span style={{ color: 'var(--text-muted)' }}>{i.status === 'WITHDRAWN' ? 'withdrawn — not counted' : i.actionTaken.replace(/_/g, ' ').toLowerCase()}</span>
                                  </div>
                                ))
                              : days(l.key).map((d) => (
                                  <div key={d.date} className="flex gap-3 border-b px-2 py-1 last:border-b-0" style={{ borderColor: 'var(--border-main)' }}>
                                    <span className="w-20 shrink-0">{formatDate(d.date)}</span>
                                    <span className="w-20">{d.status}</span>
                                    {d.lateMinutes > 0 && <span>late {hm(d.lateMinutes)}</span>}
                                    {d.earlyMinutes > 0 && <span>early {hm(d.earlyMinutes)}</span>}
                                    {d.workedMinutes > 0 && <span style={{ color: 'var(--text-muted)' }}>worked {hm(d.workedMinutes)}</span>}
                                  </div>
                                ))}
                          </div>
                        </td></tr>
                      )}
                    </FragmentRow>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {learningW > 0 && (
        <div className="rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b p-2.5" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
            <div className="flex items-center gap-2 font-medium">
              <GraduationCap className="h-4 w-4" aria-hidden style={{ color: 'var(--primary)' }} />
              Learning
              <InfoTip text="Worked out by the system from the Learning module for the appraisal period: courses finished on time, test scores and skills at the level the job needs. A piece with nothing to measure is left out. It is part of the final score — the lead does not enter it." />
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {learning?.facts && <span style={{ color: 'var(--text-muted)' }}>{formatDate(learning.facts.from)} – {formatDate(learning.facts.to)}{learning.frozen ? ' · frozen at final score' : ''}</span>}
              <StatusBadge tone="neutral">Weight {learningW}%</StatusBadge>
              <StatusBadge tone={tone(learning?.score ?? null)}>Score {learning?.score == null ? '—' : learning.score}</StatusBadge>
            </div>
          </div>
          {!learning || learning.score == null ? (
            <p className="p-2.5 text-sm" style={{ color: 'var(--text-muted)' }}>Nothing to measure from Learning in the appraisal period yet — this part is left out of the score.</p>
          ) : (
            <table className="w-full text-sm">
              <tbody>
                {learning.lines.map((l) => (
                  <tr key={l.key} className="border-t first:border-t-0" style={{ borderColor: 'var(--border-main)' }}>
                    <td className="px-2.5 py-1.5 font-medium">{l.label}</td>
                    <td className="px-2.5 py-1.5" style={{ color: 'var(--text-muted)' }}>{l.detail}{l.score != null ? ` · share ${l.weight}` : ' · left out'}</td>
                    <td className="w-20 px-2.5 py-1.5 text-right font-medium tabular-nums">{l.score == null ? '—' : l.score}</td>
                  </tr>
                ))}
                <tr className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                  <td colSpan={3} className="px-2.5 py-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                    {learning.facts.coursesCompleted} course(s) completed and {learning.facts.certificatesInPeriod} certificate(s) issued in the period.
                  </td>
                </tr>
              </tbody>
            </table>
          )}
        </div>
      )}

      {weights.feedback > 0 && feedback && (
        <div className="rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b p-2.5" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
            <div className="flex items-center gap-2 font-medium">
              <Users className="h-4 w-4" aria-hidden style={{ color: 'var(--primary)' }} />
              360 feedback
              <InfoTip text={`Colleagues rate the employee's behaviour from 1 to 5. Score = average ÷ 5 × 100. Needs at least ${feedback.minResponses} answers, otherwise this part is left out of the score. The employee never sees who answered.`} />
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span style={{ color: 'var(--text-muted)' }}>{feedback.responses} of {feedback.asked} answered</span>
              <StatusBadge tone="neutral">Weight {weights.feedback}%</StatusBadge>
              <StatusBadge tone={tone(feedback.score)}>Score {feedback.score == null ? '—' : feedback.score}</StatusBadge>
            </div>
          </div>
          <div className="space-y-3 p-2.5 text-sm">
            {feedback.responses === 0 ? (
              <p style={{ color: 'var(--text-muted)' }}>{feedback.asked ? 'No answers yet.' : 'No colleagues asked yet.'}</p>
            ) : (
              <div className="grid gap-x-6 gap-y-1 md:grid-cols-2">
                {feedback.perQuestion.map((q) => (
                  <div key={q.code} className="flex items-center justify-between gap-2">
                    <span>{q.text}</span>
                    <span className="font-medium tabular-nums">{q.average == null ? '—' : `${q.average} / 5`}</span>
                  </div>
                ))}
              </div>
            )}
            {feedback.comments.length > 0 && (
              <ul className="list-disc space-y-0.5 pl-5 text-xs" style={{ color: 'var(--text-muted)' }}>
                {feedback.comments.map((c, i) => <li key={i}>{c}</li>)}
              </ul>
            )}
            {feedback.requests.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {feedback.requests.filter((r) => r.status !== 'CANCELLED').map((r) => (
                  <span key={r.id} className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs" style={{ borderColor: 'var(--border-main)' }} title={r.declineReason ?? undefined}>
                    {r.rater} · {RELATIONS.find((x) => x.value === r.relation)?.label ?? r.relation}
                    <StatusBadge tone={REQ_TONE[r.status] ?? 'neutral'}>{r.status.toLowerCase()}</StatusBadge>
                    {data.canManageFeedback && r.status === 'PENDING' && (
                      <button type="button" className="ml-0.5" aria-label={`Cancel request to ${r.rater}`} onClick={() => void cancel(r.id, r.rater)}>×</button>
                    )}
                  </span>
                ))}
              </div>
            )}
            {data.canManageFeedback && (asking ? (
              <div className="grid gap-2 rounded-lg border p-2.5 md:grid-cols-[1fr_160px_150px_auto]" style={{ borderColor: 'var(--border-main)' }}>
                <MultiSelect values={picked} options={options} onChange={setPicked} placeholder="Pick 3–5 colleagues…" loading={!employees.length} />
                <select className="form-control" value={relation} onChange={(e) => setRelation(e.target.value)} aria-label="Relation">
                  {RELATIONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
                <input type="date" className="form-control" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Answer by" />
                <div className="flex gap-1.5">
                  <Button size="sm" variant="primary" disabled={!picked.length || busy} onClick={() => void ask()}>Ask</Button>
                  <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>Cancel</Button>
                </div>
              </div>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => setAsking(true)}>+ Ask colleagues for feedback</Button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
