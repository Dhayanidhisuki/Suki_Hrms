/**
 * Stage guide — shown under the pipeline stepper in Candidate 360°. For the
 * candidate's current stage it explains what happens here, ticks off what is
 * already done (worked out from the 360 data already loaded — no extra API),
 * lists what is still needed before the candidate can move on, and repeats the
 * rules HR most often trips over. The checks mirror the server rules in
 * lib/recruitment/* but are guidance only: the server still enforces them.
 */

'use client';

import { CheckCircle2, Circle, Info } from 'lucide-react';
import { STAGE_STEPS, type StageGroupKey } from './pipelineSteps';

export interface StageGuideData {
  currentStatus?: { statusCode: string; statusName: string } | null;
  callInterviews?: { callOutcome: string }[];
  interviewSchedules?: { status: string; evaluationSummary?: { result: string; overrideStatus?: string | null } | null }[];
  documents?: { status: string }[];
  bgvRecords?: { status: string }[];
  offerLetters?: { status: string; acceptedAt?: string | null }[];
  appointmentOrders?: { status: string }[];
  joining?: { joiningStatus: string; approvalStatus?: string } | null;
  checklistItems?: { status: string }[];
}

interface Check {
  label: string;
  done: boolean;
  /** Shown under a pending item: what to do about it. */
  hint?: string;
}

interface Guide {
  what: string;
  checks: Check[];
  rules: string[];
}

const OPEN_DOC = new Set(['Pending', 'Uploaded', 'Under Verification', 'Rejected', 'Re-upload Required']);
const isAccepted = (o: { status: string; acceptedAt?: string | null }) => o.status === 'Accepted' || (o.status === 'Closed' && !!o.acceptedAt);

function guideFor(stage: StageGroupKey, code: string | undefined, d: StageGuideData): Guide | null {
  const calls = d.callInterviews ?? [];
  const schedules = d.interviewSchedules ?? [];
  const docs = d.documents ?? [];
  const offers = d.offerLetters ?? [];
  const latestOffer = offers[0];
  const appts = (d.appointmentOrders ?? []).filter((a) => a.status !== 'Closed');
  const checklist = d.checklistItems ?? [];

  switch (stage) {
    case 'applied':
    case 'screening':
      return {
        what: 'Call the candidate to check interest, notice period and expected salary before any interview is fixed.',
        checks: [
          { label: 'Screening call recorded', done: calls.length > 0, hint: 'Log the call in Call Interview.' },
          { label: 'Call outcome is “Proceed to Interview”', done: calls.some((c) => c.callOutcome === 'Proceed'), hint: '“Proceed” emails the interview invitation automatically.' },
        ],
        rules: [
          'Duplicate mobile, email or Aadhaar is only a warning — check it before going further.',
          'Not suitable? Use Reject — the candidate gets the rejection email.',
        ],
      };
    case 'interview': {
      const open = schedules.filter((s) => s.status === 'Pending' || s.status === 'Scheduled');
      const latest = schedules.find((s) => s.evaluationSummary);
      const override = schedules.some((s) => s.evaluationSummary?.overrideStatus === 'Pending');
      return {
        what: 'Interview the candidate level by level. Each interviewer scores the scorecard; the result decides the next move.',
        checks: [
          { label: 'Interview scheduled', done: schedules.length > 0, hint: 'Schedule it in Interviews → Scheduling.' },
          { label: 'Every scheduled interview evaluated', done: schedules.length > 0 && open.length === 0, hint: `${open.length} waiting for the interviewer's scorecard.` },
          { label: 'No result waiting for override approval', done: !override, hint: 'Approve or reject it in Approvals → Interview Override.' },
          { label: 'Latest result is Pass', done: latest?.evaluationSummary?.result === 'Pass', hint: 'Fail rejects the candidate; Hold puts them on hold; Re-interview keeps this stage.' },
        ],
        rules: [
          'A level opens only after the earlier mandatory levels are passed.',
          'Only the assigned interviewer can submit the scorecard.',
          'Passing the last mandatory level moves the candidate to document verification.',
        ],
      };
    }
    case 'verification': {
      const pending = docs.filter((x) => OPEN_DOC.has(x.status)).length;
      const bgvOpen = (d.bgvRecords ?? []).filter((b) => b.status !== 'Completed').length;
      return {
        what: 'Collect and verify the candidate’s documents. Background checks run here too.',
        checks: [
          { label: 'Documents uploaded', done: docs.length > 0, hint: 'Upload them in Interviews → Document Verification.' },
          { label: 'All uploaded documents verified', done: docs.length > 0 && pending === 0, hint: `${pending} still to verify or re-upload.` },
          { label: 'Background checks completed', done: bgvOpen === 0, hint: `${bgvOpen} check(s) not completed yet.` },
          { label: 'Status is “Documents Verified”', done: code === 'DOCUMENTS_VERIFIED', hint: 'Set automatically once every mandatory document is verified.' },
        ],
        rules: [
          'Rejecting a document needs a reason; the candidate can re-upload.',
          'Only mandatory document types block the move to final selection.',
        ],
      };
    }
    case 'selection':
      return {
        what: 'Propose salary, joining date and reporting manager. The proposal goes through the approval matrix before any offer.',
        checks: [
          { label: 'Selection proposal raised', done: offers.length > 0, hint: 'Raise it in Offer & Joining → Final Selection.' },
          { label: 'Approved at every level', done: !!latestOffer && latestOffer.status !== 'Draft', hint: 'Waiting in Approvals → Final Selection.' },
        ],
        rules: [
          'Needs documents verified, all mandatory interview levels passed and no pending override.',
          'If rejected, the candidate goes back to Documents Verified for a revised proposal.',
        ],
      };
    case 'offer': {
      const generated = !!latestOffer && ['Generated', 'Sent', 'Accepted', 'Closed'].includes(latestOffer.status);
      const sent = !!latestOffer && ['Sent', 'Accepted'].includes(latestOffer.status);
      const accepted = offers.some(isAccepted);
      return {
        what: 'Generate the offer letter, email it, and record the candidate’s answer. An appointment order is optional.',
        checks: [
          { label: 'Offer letter generated', done: generated, hint: 'Generate it in Offer & Joining → Offer Letter.' },
          { label: 'Offer emailed to the candidate', done: sent || accepted, hint: 'The offer is marked Sent only when the email goes out.' },
          { label: 'Candidate accepted the offer', done: accepted, hint: 'The candidate answers on the portal, or HR records it.' },
          ...(appts.length > 0
            ? [{ label: 'Appointment order accepted', done: appts.some((a) => a.status === 'Accepted'), hint: 'Once issued, it must be accepted before joining.' }]
            : []),
        ],
        rules: [
          'An offer is valid 7 days by default and then expires on its own.',
          'Declined or expired: revise the offer, or close it.',
          'A declined appointment order sends the candidate back to Offer Accepted.',
        ],
      };
    }
    case 'joining': {
      const notReceived = checklist.filter((c) => c.status === 'Not Received').length;
      const approved = d.joining?.approvalStatus === 'Approved' || code === 'JOINING_APPROVED' || code === 'JOINED' || code === 'EMPLOYEE_CREATED';
      return {
        what: 'Collect the joining checklist and statutory forms, get the joining approved, then create the employee record.',
        checks: [
          { label: 'Joining started', done: !!d.joining, hint: 'Start it in Offer & Joining → Joining.' },
          { label: 'Checklist items received', done: !!d.joining && notReceived === 0, hint: `${notReceived} item(s) still “Not Received” — mark them Received or Not Required.` },
          { label: 'Joining approved', done: approved, hint: 'Approved by a Joining Approval Matrix approver.' },
          { label: 'Employee record created', done: code === 'EMPLOYEE_CREATED', hint: 'Use Push to Employee — then set up salary in Payroll.' },
        ],
        rules: [
          'Mandatory checklist items must be received before the joining can be approved.',
          'Rejecting a joining needs a reason.',
          'Push to Employee does not create the salary structure — set it up in Payroll.',
        ],
      };
    }
    default:
      return null;
  }
}

const CLOSED_TEXT: Record<string, string> = {
  REJECTED: 'This candidate was rejected and has left the pipeline.',
  ON_HOLD: 'This candidate is on hold — nothing moves until the stage is changed.',
  WITHDRAWN: 'The candidate withdrew from the process.',
  CANCELLED: 'This application was cancelled.',
};

export default function StageGuide({ stage, data }: { stage: StageGroupKey; data: StageGuideData }) {
  const code = data.currentStatus?.statusCode;

  if (stage === 'closed') {
    return (
      <div className="mt-3 flex items-start gap-2 rounded-lg px-3 py-2.5 text-sm" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
        <Info size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span>{CLOSED_TEXT[code ?? ''] ?? 'This candidate is out of the active pipeline.'} To bring them back, pick an earlier stage in “Change stage”.</span>
      </div>
    );
  }

  const guide = guideFor(stage, code, data);
  if (!guide) return null;
  const idx = STAGE_STEPS.findIndex((g) => g.key === stage);
  const nextStage = STAGE_STEPS[idx + 1]?.label ?? null;
  const doneCount = guide.checks.filter((c) => c.done).length;
  const finished = code === 'EMPLOYEE_CREATED';

  return (
    <div className="mt-4 grid gap-4 rounded-xl border p-4 md:grid-cols-[1fr_minmax(0,0.9fr)]" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--primary)' }}>
          {STAGE_STEPS[idx]?.label ?? 'Stage'} stage
        </p>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-primary)' }}>{guide.what}</p>

        <div className="mt-3 flex items-center justify-between gap-2">
          <p className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
            {finished ? 'All done' : nextStage ? `Before moving to ${nextStage}` : 'To finish'}
          </p>
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{doneCount} of {guide.checks.length} done</span>
        </div>
        <ul className="mt-2 space-y-2">
          {guide.checks.map((c) => (
            <li key={c.label} className="flex items-start gap-2 text-sm">
              {c.done ? (
                <CheckCircle2 size={16} className="mt-0.5 shrink-0" style={{ color: 'var(--color-success)' }} aria-label="Done" />
              ) : (
                <Circle size={16} className="mt-0.5 shrink-0" style={{ color: 'var(--text-muted)' }} aria-label="Not done yet" />
              )}
              <span>
                <span style={{ color: c.done ? 'var(--text-secondary)' : 'var(--text-primary)' }}>{c.label}</span>
                {!c.done && c.hint && <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>{c.hint}</span>}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="border-t pt-3 md:border-l md:border-t-0 md:pl-4 md:pt-0" style={{ borderColor: 'var(--border-main)' }}>
        <p className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
          <Info size={14} aria-hidden="true" /> Rules for this stage
        </p>
        <ul className="mt-2 list-disc space-y-1.5 pl-4 text-xs" style={{ color: 'var(--text-secondary)' }}>
          {guide.rules.map((r) => <li key={r}>{r}</li>)}
        </ul>
      </div>
    </div>
  );
}
