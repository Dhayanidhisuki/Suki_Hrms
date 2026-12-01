/**
 * Employee Self Service — My Trainings (BRD §36).
 *
 * Self-service view for the logged-in employee (resolved server-side from
 * Employee.userId via /api/my-trainings — never a picker of "which employee").
 * Shows upcoming trainings they're nominated for, pending nominations,
 * completed training history, and lets them submit feedback on completed
 * sessions.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { Alert, Button, Checkbox, DataTable, FormModal, InfoTip, OverlayModal, PageHeader, SearchableSelect, SectionCard, StatusBadge, StatusFilterTabs, statusTone, type BadgeTone, type Column, type FieldDef } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { downloadFile } from '@/lib/downloadUrl';

interface ScheduleLite {
  id: number;
  title: string | null;
  scheduledDate: string | null;
  startTime: string | null;
  endTime: string | null;
  method: string | null;
  status: string;
  trainingProgram: { name: string } | null;
}

interface NominationRow {
  id: number;
  trainingScheduleId: number;
  status: string;
  reason: string | null;
  priority: string;
  schedule: ScheduleLite | null;
  /** This employee's own check-in for the session, if any. */
  attendance?: { status: string; markedAt: string | null } | null;
  /** True once this employee has submitted feedback for the session. */
  feedbackGiven?: boolean;
}

interface HistoryRow {
  id: number;
  programName: string;
  scheduledDate: string | null;
  method: string | null;
  attendanceStatus: string;
  attendancePercent: number | null;
  result: string;
  certificateNumber?: string | null;
}

interface TrainingRequest {
  id: number;
  source: string;
  reason: string | null;
  priority: string;
  status: string;
  competencyName: string | null;
  programName: string | null;
  createdAt: string;
}

// §4/§17: schedules the caller mentors — they evaluate mentees here.
interface MentoringGroup {
  schedule: ScheduleLite;
  mentees: { employeeId: number; employeeName: string; evaluated: boolean }[];
}

interface MyTrainings {
  nominations: NominationRow[];
  upcoming: NominationRow[];
  history: HistoryRow[];
  pendingFeedback: NominationRow[];
  mandatoryPending: NominationRow[];
  myRequests: TrainingRequest[];
  mentoring?: MentoringGroup[];
  ratingScale?: { value: number; label: string }[];
}

// §23: employee induction checklist + confirmation.
interface InductionAssignment {
  id: number;
  status: string;
  employeeConfirmed: boolean;
  checklistJson: string | null;
  assignedDate: string;
  targetDate: string | null;
  program: { id: number; name: string; durationDays: number | null; topicsJson: string | null; description: string | null } | null;
}
interface ChecklistTopic { topic?: string; done?: boolean; date?: string | null; }

// §24/§26: assessments the employee can take from ESS.
interface AssessmentRow {
  id: number;
  title: string;
  assessmentType: string;
  passingScore: number;
  durationMinutes: number | null;
  maxAttempts: number;
  questionCount: number;
  latestAttempt: { id: number; result: string; scorePercent: number; submittedAt: string | null } | null;
  attemptCount: number;
}
interface TakeQuestion {
  id: number;
  question: string;
  questionType: string;
  options: string | null;
  maxScore: number;
}
interface TakeState {
  assessment: { id: number; title: string; assessmentType: string; passingScore: number; durationMinutes: number | null };
  questions: TakeQuestion[];
  attempt: { id: number; startedAt: string } | null;
  latestAttempt: { id: number; result: string; scorePercent: number } | null;
  attemptCount: number;
}

const STATUS_TONE: Record<string, BadgeTone> = {
  PENDING: 'warning',
  NOMINATED: 'warning',
  SUBMITTED: 'warning',
  DRAFT: 'neutral',
  RETURNED: 'warning',
  PLANNED: 'info',
  RESOLVED: 'success',
  APPROVED: 'success',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
  COMPLETED: 'success',
  SCHEDULED: 'info',
};

const NOMINATION_STATUSES = ['PENDING', 'NOMINATED', 'APPROVED', 'RETURNED', 'REJECTED', 'CANCELLED'];
const TRAINING_REQUEST_STATUSES = ['SUBMITTED', 'RETURNED', 'PLANNED', 'APPROVED', 'REJECTED'];
// Pill tones are looked up by the lower-cased status; match the row badges.
const TRAINING_PILL_TONES = { nominated: 'warning', returned: 'warning', planned: 'default', cancelled: 'neutral' } as const;
const getTrainingStatus = (r: { status: string }) => r.status;

const NOMINATION_FILTER_DEFS: FilterDef<NominationRow>[] = [
  { key: 'program', label: 'Programs', get: (r) => r.schedule?.trainingProgram?.name ?? r.schedule?.title },
  { key: 'method', label: 'Methods', get: (r) => r.schedule?.method },
  { key: 'month', label: 'Months', get: (r) => monthKey(r.schedule?.scheduledDate), format: formatMonthKey, sort: 'desc' },
];
const REQUEST_FILTER_DEFS: FilterDef<TrainingRequest>[] = [
  { key: 'priority', label: 'Priorities', get: (r) => r.priority },
  { key: 'month', label: 'Months', get: (r) => monthKey(r.createdAt), format: formatMonthKey, sort: 'desc' },
];
const HISTORY_FILTER_DEFS: FilterDef<HistoryRow>[] = [
  { key: 'program', label: 'Programs', get: (r) => r.programName },
  { key: 'method', label: 'Methods', get: (r) => r.method },
  { key: 'month', label: 'Months', get: (r) => monthKey(r.scheduledDate), format: formatMonthKey, sort: 'desc' },
  { key: 'result', label: 'Results', get: (r) => r.result },
];

function TrainingStatusBadge({ status }: { status: string }) {
  return <StatusBadge tone={STATUS_TONE[status] ?? statusTone(status)} dot>{status}</StatusBadge>;
}

export default function MyTrainingsPage() {
  const [data, setData] = useState<MyTrainings>({ nominations: [], upcoming: [], history: [], pendingFeedback: [], mandatoryPending: [], myRequests: [] });
  const [loading, setLoading] = useState(true);
  const nominationTabs = useStatusTabs(data.nominations, getTrainingStatus, { statuses: NOMINATION_STATUSES, tones: TRAINING_PILL_TONES });
  const requestTabs = useStatusTabs(data.myRequests, getTrainingStatus, { statuses: TRAINING_REQUEST_STATUSES, tones: TRAINING_PILL_TONES });
  const nominationFilters = useTableFilters(nominationTabs.filtered, NOMINATION_FILTER_DEFS);
  const requestFilters = useTableFilters(requestTabs.filtered, REQUEST_FILTER_DEFS);
  const historyFilters = useTableFilters(data.history, HISTORY_FILTER_DEFS);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [checkingIn, setCheckingIn] = useState<number | null>(null);
  const [feedbackModal, setFeedbackModal] = useState<number | null>(null); // trainingScheduleId
  const [requestModal, setRequestModal] = useState(false);
  const [inductions, setInductions] = useState<InductionAssignment[]>([]);
  // Materials and policies of the employee's own trainings, and papers addressed to them.
  const [documents, setDocuments] = useState<{ id: number; title: string; docType: string; createdAt: string }[]>([]);
  const [competencyOpts, setCompetencyOpts] = useState<{ id: number; name: string }[]>([]);
  const [programOpts, setProgramOpts] = useState<{ id: number; name: string }[]>([]);
  // §24/§26: take-test state.
  const [assessments, setAssessments] = useState<AssessmentRow[]>([]);
  const [take, setTake] = useState<TakeState | null>(null);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [testResult, setTestResult] = useState<{ result: string; scorePercent: number } | null>(null);
  // §4/§17: mentor evaluation modal — which mentee of which schedule.
  const [evalTarget, setEvalTarget] = useState<{ scheduleId: number; employeeId: number; employeeName: string } | null>(null);

  // §47: rating scale from the Training Rating master (fallback 1–5).
  const [ratingOpts, setRatingOpts] = useState<{ value: number; label: string }[]>(
    [1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n) }))
  );

  // Load competency + program options once for the request form.
  useEffect(() => {
    const load = async () => {
      const [c, p] = await Promise.all([fetch('/api/competencies'), fetch('/api/training-programs')]);
      if (c.ok) {
        const j = await c.json();
        setCompetencyOpts(j.data ?? j);
      }
      if (p.ok) {
        const j = await p.json();
        setProgramOpts(j.data ?? j);
      }
    };
    void load();
  }, []);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, iRes, aRes, dRes] = await Promise.all([
        fetch('/api/my-trainings'),
        fetch('/api/my-trainings/induction'),
        fetch('/api/my-trainings/assessments'),
        fetch('/api/training-documents?mine=1'),
      ]);
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to fetch');
      const json: { data: MyTrainings } = await res.json();
      setData(json.data);
      // §47: rating scale shipped with the payload (Training Rating master).
      if (json.data.ratingScale?.length) setRatingOpts(json.data.ratingScale);
      if (iRes.ok) {
        const iJson = await iRes.json();
        setInductions(iJson.data ?? []);
      }
      if (aRes.ok) {
        const aJson = await aRes.json();
        setAssessments(aJson.data ?? []);
      }
      if (dRes.ok) setDocuments((await dRes.json()).data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, []);

  // §23: induction self-service actions.
  const inductionAction = useCallback(async (assignmentId: number, action: string, index?: number) => {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/my-trainings/induction', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignmentId, action, index }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Action failed');
      await fetchData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    }
  }, [fetchData]);

  const checkIn = useCallback(async (scheduleId: number) => {
    setCheckingIn(scheduleId);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/training-schedules/${scheduleId}/check-in`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Check-in failed');
      setNotice(json.message ?? 'Checked in');
      await fetchData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Check-in failed');
    } finally {
      setCheckingIn(null);
    }
  }, [fetchData]);

  // §24/§26: start/resume an attempt, then load the sanitized question paper.
  const openTake = useCallback(async (assessmentId: number) => {
    setError(null);
    setTestResult(null);
    try {
      const start = await fetch('/api/assessment-attempts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assessmentId }),
      });
      const startJson = await start.json();
      if (!start.ok && start.status !== 400) throw new Error(startJson.error ?? 'Could not start attempt');
      const res = await fetch(`/api/my-trainings/assessments?assessmentId=${assessmentId}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not load assessment');
      setTake(json.data as TakeState);
      setAnswers({});
      setSecondsLeft(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open assessment');
    }
  }, []);

  const submitTake = useCallback(async () => {
    if (!take || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const answersJson = JSON.stringify(
        take.questions.map((q) => ({ questionId: q.id, answer: answers[q.id] ?? '' }))
      );
      const res = await fetch('/api/assessment-attempts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assessmentId: take.assessment.id, answersJson }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Submit failed');
      setTestResult({ result: json.result, scorePercent: json.scorePercent });
      setTake(null);
      setSecondsLeft(null);
      await fetchData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submit failed');
    } finally {
      setSubmitting(false);
    }
  }, [take, answers, submitting, fetchData]);

  // §26: countdown timer — auto-submits when the allowed time expires.
  useEffect(() => {
    if (!take?.attempt?.startedAt || !take.assessment.durationMinutes) return;
    const deadline = new Date(take.attempt.startedAt).getTime() + take.assessment.durationMinutes * 60_000;
    const tick = () => {
      const left = Math.max(0, Math.round((deadline - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left === 0) void submitTake();
    };
    const t = setInterval(tick, 1000);
    const first = setTimeout(tick, 0);
    return () => { clearInterval(t); clearTimeout(first); };
  }, [take, submitTake]);

  useEffect(() => {
    const t = setTimeout(() => void fetchData(), 0);
    return () => clearTimeout(t);
  }, [fetchData]);

  // QR check-in landing: /ess/my-trainings?checkin=<scheduleId>
  useEffect(() => {
    const param = new URLSearchParams(window.location.search).get('checkin');
    if (!param) return;
    const scheduleId = Number(param);
    if (!scheduleId) return;
    window.history.replaceState({}, '', window.location.pathname);
    const t = setTimeout(() => void checkIn(scheduleId), 0);
    return () => clearTimeout(t);
  }, [checkIn]);

  const feedbackFields: FieldDef[] = [
    { name: 'trainerRating', label: 'Trainer Rating (1–5)', type: 'select', required: true, options: ratingOpts },
    { name: 'contentRating', label: 'Content Rating (1–5)', type: 'select', required: true, options: ratingOpts },
    { name: 'materialRating', label: 'Material Quality (1–5)', type: 'select', options: ratingOpts, info: 'How useful the handouts, slides or videos were. 1 = poor, 5 = excellent.' },
    { name: 'durationRating', label: 'Duration (1–5)', type: 'select', options: ratingOpts, info: 'Was the training the right length? 5 = just right; low if it was far too short or too long.' },
    { name: 'relevanceRating', label: 'Job Relevance (1–5)', type: 'select', options: ratingOpts, info: 'How much the training helps in your daily job. Example: 5 if you will use it on your machine every day.' },
    { name: 'learningOutcomeRating', label: 'Learning Outcome (1–5)', type: 'select', options: ratingOpts, info: 'How much new you learned. 1 = nothing new, 5 = a lot.' },
    { name: 'venueRating', label: 'Venue Rating (1–5)', type: 'select', options: ratingOpts },
    { name: 'overallRating', label: 'Overall Rating (1–5)', type: 'select', required: true, options: ratingOpts },
    { name: 'comments', label: 'Comments', type: 'textarea', placeholder: 'What did you like? What could improve?' },
  ];

  const handleFeedbackSubmit = async (values: Record<string, string | number | boolean>) => {
    if (!feedbackModal) return;
    const res = await fetch('/api/training-feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trainingScheduleId: feedbackModal,
        ...values,
      }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Feedback submission failed');
    }
    setFeedbackModal(null);
    await fetchData();
  };

  // Overall verdict when the mentor leaves it empty: the average of the 1–5 ratings given
  // (the API can only derive one from pre/post test scores, which this form does not ask for).
  const overallFromRatings = (v: Record<string, string | number | boolean>): string | null => {
    const r = ['applicationOfLearning', 'behavioralChange', 'skillImprovement', 'productivityImprovement', 'qualityImprovement']
      .map((k) => Number(v[k])).filter((n) => Number.isFinite(n) && n >= 1 && n <= 5);
    if (!r.length) return null;
    const avg = r.reduce((a, b) => a + b, 0) / r.length;
    return avg >= 4.5 ? 'EXCELLENT' : avg >= 3.5 ? 'GOOD' : avg >= 2.5 ? 'AVERAGE' : 'POOR';
  };

  // §4/§28: mentor submits the post-training effectiveness evaluation.
  const evalFields: FieldDef[] = [
    { name: 'evaluationStage', label: 'Evaluation Stage', type: 'select', required: true, options: ['IMMEDIATE', 'D30', 'D60', 'D90'].map((v) => ({ value: v, label: v === 'IMMEDIATE' ? 'Immediate' : `${v.slice(1)}-Day Review` })), info: 'When this review is done after the training. Immediate = right after it; 30 / 60 / 90-Day Review = that many days later, to see if the learning stuck.' },
    { name: 'applicationOfLearning', label: 'Application of Learning (1–5)', type: 'select', required: true, options: ratingOpts, info: 'How well the trainee uses what they learned on the job. 1 = not at all, 5 = every time.' },
    { name: 'behavioralChange', label: 'Behavioral Change (1–5)', type: 'select', required: true, options: ratingOpts, info: 'Has the way they work changed? Example: 5 if they now follow the safety steps without reminders.' },
    { name: 'skillImprovement', label: 'Skill Improvement (1–5)', type: 'select', required: true, options: ratingOpts, info: 'How much better they do the task than before the training. 1 = no change, 5 = much better.' },
    { name: 'productivityImprovement', label: 'Productivity Improvement (1–5)', type: 'select', options: ratingOpts, info: 'Do they get more done? Example: faster setups or fewer stoppages. Leave empty if it cannot be seen yet.' },
    { name: 'qualityImprovement', label: 'Quality Improvement (1–5)', type: 'select', options: ratingOpts, info: 'Is their work of better quality? Example: fewer rejects or rework. Leave empty if it cannot be seen yet.' },
    { name: 'effectivenessRating', label: 'Overall Effectiveness', type: 'select', options: ['EXCELLENT', 'GOOD', 'AVERAGE', 'POOR'].map((v) => ({ value: v, label: v })), info: 'Your overall verdict on whether the training worked for this trainee. Leave it empty and it is worked out from the 1–5 ratings above (average 4.5+ Excellent, 3.5+ Good, 2.5+ Average, else Poor).' },
    { name: 'evaluationDate', label: 'Evaluation Date', type: 'date' },
    { name: 'remarks', label: 'Comments', type: 'textarea' },
  ];

  const handleEvalSubmit = async (values: Record<string, string | number | boolean>) => {
    if (!evalTarget) return;
    const res = await fetch('/api/training-effectiveness', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trainingScheduleId: evalTarget.scheduleId,
        employeeId: evalTarget.employeeId,
        ...values,
        evaluationDate: values.evaluationDate || null,
        effectivenessRating: values.effectivenessRating || overallFromRatings(values),
      }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Evaluation failed');
    }
    setEvalTarget(null);
    setNotice(`Evaluation submitted for ${evalTarget.employeeName}.`);
    await fetchData();
  };

  const requestFields: FieldDef[] = [
    { name: 'competencyId', label: 'Competency', type: 'select', options: [{ value: 0, label: '— Select —' }, ...competencyOpts.map((c) => ({ value: c.id, label: c.name }))], info: 'The ability you want to build. Choose this or a training program below — one is enough.' },
    { name: 'trainingProgramId', label: 'or Training Program', type: 'select', options: [{ value: 0, label: '— Select —' }, ...programOpts.map((p) => ({ value: p.id, label: p.name }))], info: 'A specific training you want to attend, if you know it. Example: Forklift safety. Leave as Select if you chose a competency.' },
    { name: 'priority', label: 'Priority', type: 'select', defaultValue: 'MEDIUM', options: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((v) => ({ value: v, label: v })), info: 'How soon you need it. High or Critical for something needed for your current job or a safety rule.' },
    { name: 'reason', label: 'Why do you need this training?', type: 'textarea', required: true },
  ];

  const handleRequestSubmit = async (values: Record<string, string | number | boolean>) => {
    const res = await fetch('/api/my-trainings/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        competencyId: Number(values.competencyId) || null,
        trainingProgramId: Number(values.trainingProgramId) || null,
        priority: values.priority,
        reason: values.reason,
      }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Request failed');
    }
    setRequestModal(false);
    setNotice('Training request submitted for approval.');
    await fetchData();
  };

  const requestColumns: Column<TrainingRequest>[] = [
    { key: 'programName', label: 'Requested', render: (r) => r.programName ?? r.competencyName ?? '—' },
    { key: 'reason', label: 'Reason', render: (r) => r.reason ?? '—' },
    { key: 'priority', label: 'Priority' },
    { key: 'status', label: 'Status', render: (r) => <TrainingStatusBadge status={r.status} /> },
    { key: 'createdAt', label: 'Requested On', render: (r) => r.createdAt?.slice(0, 10) ?? '—' },
  ];

  // Sessions that have taken place and still need this employee's feedback (server decides).
  const feedbackPendingIds = new Set(data.pendingFeedback.map((n) => n.trainingScheduleId));

  const nominationColumns: Column<NominationRow>[] = [
    {
      key: 'program',
      label: 'Program',
      render: (r) => r.schedule?.trainingProgram?.name ?? r.schedule?.title ?? '—',
    },
    {
      key: 'date',
      label: 'Date & Time',
      render: (r) => r.schedule?.scheduledDate
        ? `${r.schedule.scheduledDate.slice(0, 10)} ${r.schedule.startTime ?? ''}`.trim()
        : '—',
    },
    { key: 'method', label: 'Method', render: (r) => r.schedule?.method ?? '—' },
    { key: 'reason', label: 'Reason', render: (r) => r.reason ?? '—' },
    { key: 'status', label: 'Status', render: (r) => <TrainingStatusBadge status={r.status} /> },
    {
      key: 'checkin',
      label: 'Check-in',
      render: (r) => {
        // Already checked in (by the employee, or attendance marked by HR / the trainer).
        if (r.attendance) {
          const at = r.attendance.markedAt
            ? new Date(r.attendance.markedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
            : null;
          const label = r.attendance.status.charAt(0) + r.attendance.status.slice(1).toLowerCase();
          return (
            <span className="text-xs font-medium" style={{ color: r.attendance.status === 'ABSENT' ? 'var(--color-danger)' : 'var(--color-success)' }}>
              {r.attendance.status === 'ABSENT' ? 'Absent' : `✓ Checked in${at ? ` ${at}` : ''} · ${label}`}
            </span>
          );
        }
        const today = new Date().toISOString().slice(0, 10);
        const isToday = r.schedule?.scheduledDate?.slice(0, 10) === today;
        const canCheckIn = isToday && ['APPROVED', 'NOMINATED'].includes(r.status) && ['SCHEDULED', 'IN_PROGRESS'].includes(r.schedule?.status ?? '');
        return canCheckIn ? (
          <Button
            size="xs"
            variant="success"
            onClick={() => checkIn(r.trainingScheduleId)}
            loading={checkingIn === r.trainingScheduleId}
          >
            {checkingIn === r.trainingScheduleId ? 'Checking…' : 'Check In'}
          </Button>
        ) : '—';
      },
    },
    {
      key: 'feedback',
      label: 'Feedback',
      render: (r) =>
        feedbackPendingIds.has(r.trainingScheduleId) ? (
          <Button size="xs" variant="primary" onClick={() => setFeedbackModal(r.trainingScheduleId)}>
            Give Feedback
          </Button>
        ) : r.feedbackGiven ? (
          <span className="text-xs font-medium" style={{ color: 'var(--color-success)' }}>✓ Given</span>
        ) : '—',
    },
  ];

  const historyColumns: Column<HistoryRow>[] = [
    { key: 'programName', label: 'Program' },
    { key: 'scheduledDate', label: 'Date', render: (r) => (r.scheduledDate ? r.scheduledDate.slice(0, 10) : '—') },
    { key: 'method', label: 'Method', render: (r) => r.method ?? '—' },
    { key: 'attendanceStatus', label: 'Attendance' },
    { key: 'attendancePercent', label: 'Attendance %', render: (r) => (r.attendancePercent != null ? `${r.attendancePercent}%` : '—') },
    { key: 'result', label: 'Result' },
    {
      key: 'certificateNumber',
      label: 'Certificate',
      render: (r) =>
        r.certificateNumber ? (
          <button
            type="button"
            className="text-sm font-semibold hover:underline"
            style={{ color: 'var(--primary)' }}
            onClick={() => {
              setError(null);
              downloadFile(`/api/training-certificates/pdf?number=${encodeURIComponent(r.certificateNumber ?? '')}`).catch((err) =>
                setError(err instanceof Error ? err.message : 'Download failed'),
              );
            }}
          >
            Download PDF
          </button>
        ) : '—',
    },
  ];

  const assessmentColumns: Column<AssessmentRow>[] = [
    { key: 'title', label: 'Assessment', render: (a) => <span className="font-medium">{a.title}</span> },
    {
      key: 'details',
      label: 'Details',
      render: (a) => (
        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
          {a.assessmentType} · {a.questionCount} questions · pass {a.passingScore}%{a.durationMinutes ? ` · ${a.durationMinutes} min` : ''}
        </span>
      ),
    },
    { key: 'attempts', label: 'Attempts', render: (a) => <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{a.attemptCount}/{a.maxAttempts} attempts</span> },
    {
      key: 'result',
      label: 'Result',
      render: (a) => {
        const submitted = a.latestAttempt?.submittedAt;
        const result = a.latestAttempt?.result;
        return submitted && result ? (
          <>
            <TrainingStatusBadge status={result === 'GRADING_PENDING' ? 'PENDING' : result} />
            {result !== 'GRADING_PENDING' && (
              <span className="ml-2 text-xs" style={{ color: 'var(--text-muted)' }}>{a.latestAttempt?.scorePercent}%</span>
            )}
          </>
        ) : '—';
      },
    },
    {
      key: 'action',
      label: '',
      render: (a) => {
        const submitted = a.latestAttempt?.submittedAt;
        // attemptCount counts submitted attempts only (the server allows a new
        // one while it is below maxAttempts). An unsubmitted attempt resumes; a
        // failed one can be retaken while attempts remain; a pass, or one still
        // being graded, can't.
        const inProgress = !!a.latestAttempt && !submitted;
        const grading = a.latestAttempt?.result === 'GRADING_PENDING';
        const passed = !!submitted && a.latestAttempt?.result === 'PASS';
        const canTake = inProgress || (!grading && !passed && a.attemptCount < a.maxAttempts);
        return (
          <div className="text-right">
            {canTake ? (
              <Button size="xs" variant="primary" onClick={() => void openTake(a.id)}>
                {inProgress ? 'Resume' : a.attemptCount > 0 ? 'Retake Test' : 'Take Test'}
              </Button>
            ) : grading ? (
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Awaiting grading</span>
            ) : null}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Services"
        title="My Trainings"
        description={<>Your nominations, upcoming sessions, assessments, induction and training history. Need a training? Use Request Training — it goes for approval as a training need.<InfoTip text="After a session, give your feedback here. Tests set for your training are under My Assessments. Online courses are under My Courses." /></>}
        actions={
          <Button variant="primary" onClick={() => setRequestModal(true)}>
            + Request Training
          </Button>
        }
      />

      {error && <Alert tone="danger">{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}

      {data.mandatoryPending.length > 0 && (
        <section className="rounded-xl border p-4" style={{ borderColor: 'var(--color-danger)', backgroundColor: 'var(--color-danger-bg)' }}>
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--color-danger)' }}>
            Mandatory Trainings Due
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold text-white" style={{ backgroundColor: 'var(--color-danger)' }}>
              {data.mandatoryPending.length}
            </span>
          </h2>
          <DataTable
            variant="card"
            columns={nominationColumns}
            data={data.mandatoryPending}
            loading={loading}
            emptyMessage="No mandatory trainings pending."
          />
        </section>
      )}

      {inductions.length > 0 && (
        <SectionCard title="My Induction" count={inductions.length}>
          <div className="space-y-3">
            {inductions.map((a) => {
              let items: ChecklistTopic[] = [];
              try { items = JSON.parse(a.checklistJson ?? '[]'); } catch { /* ignore */ }
              return (
                <div key={a.id} className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
                  <div className="mb-2 flex items-center justify-between">
                    <div>
                      <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                        {a.program?.name ?? `Induction #${a.id}`}
                      </span>
                      <em className="ml-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                        {a.program?.durationDays ? `${a.program.durationDays}d` : ''} {a.targetDate ? `· due ${a.targetDate.slice(0, 10)}` : ''}
                      </em>
                    </div>
                    <TrainingStatusBadge status={a.status} />
                  </div>
                  {items.length > 0 && (
                    <div className="mb-2 space-y-1">
                      {items.map((it, i) => (
                        <label key={i} className="flex items-center gap-2 text-sm" style={{ color: 'var(--text-primary)' }}>
                          <Checkbox
                            checked={!!it.done}
                            disabled={a.status === 'COMPLETED' || a.status === 'CANCELLED'}
                            onChange={() => void inductionAction(a.id, 'CHECK_ITEM', i)}
                          />
                          <span style={{ textDecoration: it.done ? 'line-through' : 'none', color: it.done ? 'var(--text-muted)' : 'var(--text-primary)' }}>
                            {it.topic ?? `Item ${i + 1}`}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                  <div className="flex gap-2">
                    {a.status === 'PENDING' && (
                      <Button size="xs" variant="primary" onClick={() => void inductionAction(a.id, 'START')}>
                        Start Induction
                      </Button>
                    )}
                    {a.status !== 'COMPLETED' && a.status !== 'CANCELLED' && !a.employeeConfirmed && (
                      <Button size="xs" variant="success" onClick={() => void inductionAction(a.id, 'CONFIRM')}>
                        Confirm Completed
                      </Button>
                    )}
                    {a.employeeConfirmed && <span className="text-xs" style={{ color: 'var(--color-success)' }}>✓ Confirmed</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </SectionCard>
      )}

      {assessments.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>My Assessments</h2>
          <DataTable
            variant="card"
            columns={assessmentColumns}
            data={assessments}
            loading={loading}
            emptyMessage="No assessments assigned."
          />
        </section>
      )}

      {(data.mentoring?.length ?? 0) > 0 && (
        <SectionCard title="My Mentoring — Sessions I Mentor">
          <div className="space-y-3">
            {(data.mentoring ?? []).map((m) => (
              <div key={m.schedule.id} className="rounded-xl border p-3" style={{ borderColor: 'var(--border-main)' }}>
                <div className="mb-2 flex items-center justify-between">
                  <div>
                    <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                      {m.schedule.trainingProgram?.name ?? m.schedule.title ?? `Session #${m.schedule.id}`}
                    </span>
                    <em className="ml-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                      {m.schedule.scheduledDate?.slice(0, 10) ?? ''}
                    </em>
                  </div>
                  <TrainingStatusBadge status={m.schedule.status} />
                </div>
                {m.mentees.length === 0 ? (
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>No mentees nominated yet.</p>
                ) : (
                  <div className="space-y-1">
                    {m.mentees.map((e) => (
                      <div key={e.employeeId} className="flex items-center justify-between text-sm">
                        <span style={{ color: 'var(--text-primary)' }}>{e.employeeName}</span>
                        {e.evaluated ? (
                          <span className="text-xs" style={{ color: 'var(--color-success)' }}>✓ Evaluated</span>
                        ) : (
                          <Button
                            size="xs"
                            variant="primary"
                            onClick={() => setEvalTarget({ scheduleId: m.schedule.id, employeeId: e.employeeId, employeeName: e.employeeName })}
                          >
                            Evaluate
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      <section>
        <h2 className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Upcoming & Pending</h2>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <StatusFilterTabs tabs={nominationTabs} className="" />
          {nominationFilters.controls}
        </div>
        <DataTable
          variant="card"
          columns={nominationColumns}
          data={nominationFilters.filtered}
          loading={loading}
          emptyMessage={nominationTabs.value ? `No ${nominationTabs.value} nominations.` : 'No training nominations yet.'}
        />
      </section>

      {data.myRequests.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>My Training Requests</h2>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <StatusFilterTabs tabs={requestTabs} className="" />
            {requestFilters.controls}
          </div>
          <DataTable
            variant="card"
            columns={requestColumns}
            data={requestFilters.filtered}
            loading={loading}
            emptyMessage={requestTabs.value ? `No ${requestTabs.value} requests.` : 'No requests yet.'}
          />
        </section>
      )}

      <section>
        <h2 className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Training History</h2>
        {data.history.length > 0 && <div className="mb-3 flex flex-wrap items-center gap-2">{historyFilters.controls}</div>}
        <DataTable
          variant="card"
          columns={historyColumns}
          data={historyFilters.filtered}
          loading={loading}
          emptyMessage="No completed trainings yet."
        />
      </section>

      {documents.length > 0 && (
        <SectionCard title="Training Documents" count={documents.length}>
          <ul className="divide-y" style={{ borderColor: 'var(--border-main)' }}>
            {documents.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3 py-2 text-sm" style={{ borderColor: 'var(--border-main)' }}>
                <span style={{ color: 'var(--text-primary)' }}>
                  {d.title}
                  <span className="ml-2 text-xs" style={{ color: 'var(--text-muted)' }}>{d.docType.replace(/_/g, ' ').toLowerCase()} · {d.createdAt.slice(0, 10)}</span>
                </span>
                <button
                  type="button"
                  className="shrink-0 text-sm font-semibold hover:underline"
                  style={{ color: 'var(--primary)' }}
                  onClick={() => {
                    setError(null);
                    downloadFile(`/api/training-documents/${d.id}?download=1`).catch((err) => setError(err instanceof Error ? err.message : 'Download failed'));
                  }}
                >
                  Download
                </button>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      <FormModal
        title="Training Feedback"
        fields={feedbackFields}
        isOpen={feedbackModal !== null}
        onClose={() => setFeedbackModal(null)}
        onSubmit={handleFeedbackSubmit}
        submitLabel="Submit Feedback"
      />

      <FormModal
        title="Request Training"
        fields={requestFields}
        isOpen={requestModal}
        onClose={() => setRequestModal(false)}
        onSubmit={handleRequestSubmit}
        submitLabel="Submit Request"
      />

      <FormModal
        title={evalTarget ? `Evaluate — ${evalTarget.employeeName}` : 'Evaluate'}
        fields={evalFields}
        isOpen={evalTarget !== null}
        onClose={() => setEvalTarget(null)}
        onSubmit={handleEvalSubmit}
        submitLabel="Submit Evaluation"
      />

      {/* §26: result banner after a submitted attempt. */}
      {testResult && (
        <div className="fixed inset-x-0 bottom-4 z-50 mx-auto w-fit rounded-lg px-4 py-2 text-sm font-medium text-white shadow-lg" style={{ backgroundColor: testResult.result === 'PASS' ? 'var(--color-success)' : testResult.result === 'FAIL' ? 'var(--color-danger)' : 'var(--color-info)' }}>
          {testResult.result === 'GRADING_PENDING'
            ? 'Submitted — awaiting trainer grading'
            : `${testResult.result} — ${testResult.scorePercent}%`}
          <Button size="xs" variant="ghost" className="ml-3 underline" style={{ color: '#fff' }} onClick={() => setTestResult(null)}>Dismiss</Button>
        </div>
      )}

      {/* §24/§26: take-test modal — questions rendered per type, countdown timer. */}
      <OverlayModal
        open={take !== null}
        title={take?.assessment.title ?? ''}
        subtitle={take ? `${take.assessment.assessmentType} · ${take.questions.length} questions · pass ${take.assessment.passingScore}%` : undefined}
        onClose={() => { setTake(null); setSecondsLeft(null); }}
        size="lg"
        headerAction={
          secondsLeft != null ? (
            <span className="rounded-lg px-3 py-1 font-mono text-sm font-bold" style={{ backgroundColor: secondsLeft < 60 ? 'var(--color-danger-bg)' : 'var(--bg-subtle)', color: secondsLeft < 60 ? 'var(--color-danger)' : 'var(--text-primary)' }}>
              {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}
            </span>
          ) : undefined
        }
        footer={
          <div className="flex w-full justify-end gap-2">
            <Button variant="secondary" onClick={() => { setTake(null); setSecondsLeft(null); }}>
              Close
            </Button>
            <Button variant="success" onClick={() => void submitTake()} loading={submitting}>
              {submitting ? 'Submitting…' : 'Submit Test'}
            </Button>
          </div>
        }
      >
        {take && (
          <div className="space-y-4 pb-4">
            {take.questions.map((q, i) => {
              const type = (q.questionType ?? 'MCQ').toUpperCase();
              let opts: string[] = [];
              try { opts = JSON.parse(q.options ?? '[]'); } catch { /* ignore */ }
              const val = answers[q.id] ?? '';
              const set = (v: string) => setAnswers((prev) => ({ ...prev, [q.id]: v }));
              return (
                <div key={q.id} className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
                  <p className="mb-2 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                    {i + 1}. {q.question} <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>({q.maxScore} mark{q.maxScore > 1 ? 's' : ''})</span>
                  </p>
                  {(type === 'MCQ' || type === 'MULTI_SELECT' || type === 'MULTIPLE_SELECT') && (
                    <div className="space-y-1">
                      {opts.map((o) => {
                        const multi = type !== 'MCQ';
                        const checked = multi ? val.split(',').map((s) => s.trim()).includes(o) : val === o;
                        return (
                          <label key={o} className="flex items-center gap-2 text-sm" style={{ color: 'var(--text-primary)' }}>
                            <input
                              type={multi ? 'checkbox' : 'radio'}
                              name={`q${q.id}`}
                              checked={checked}
                              onChange={() => {
                                if (!multi) { set(o); return; }
                                const cur = val ? val.split(',').map((s) => s.trim()).filter(Boolean) : [];
                                set(checked ? cur.filter((x) => x !== o).join(',') : [...cur, o].join(','));
                              }}
                              style={{ accentColor: 'var(--primary)' }}
                            />
                            {o}
                          </label>
                        );
                      })}
                    </div>
                  )}
                  {type === 'TRUE_FALSE' && (
                    <div className="flex gap-4">
                      {['True', 'False'].map((o) => (
                        <label key={o} className="flex items-center gap-2 text-sm" style={{ color: 'var(--text-primary)' }}>
                          <input type="radio" name={`q${q.id}`} checked={val === o} onChange={() => set(o)} style={{ accentColor: 'var(--primary)' }} />
                          {o}
                        </label>
                      ))}
                    </div>
                  )}
                  {type === 'RATING' && (
                    <div className="w-40">
                      <SearchableSelect
                        value={val}
                        options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n) }))}
                        onChange={(v) => { if (v !== '') set(String(v)); }}
                        placeholder="— Rate —"
                      />
                    </div>
                  )}
                  {(type === 'FILL_BLANK' || type === 'SHORT_ANSWER') && (
                    <input
                      value={val}
                      onChange={(e) => set(e.target.value)}
                      className="form-control"
                      placeholder="Your answer"
                    />
                  )}
                  {(type === 'DESCRIPTIVE' || type === 'SCENARIO' || type === 'PRACTICAL' || !['MCQ', 'MULTI_SELECT', 'MULTIPLE_SELECT', 'TRUE_FALSE', 'RATING', 'FILL_BLANK', 'SHORT_ANSWER'].includes(type)) && (
                    <textarea
                      value={val}
                      onChange={(e) => set(e.target.value)}
                      rows={3}
                      className="form-control"
                      placeholder="Your answer (graded by trainer)"
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </OverlayModal>
    </div>
  );
}
