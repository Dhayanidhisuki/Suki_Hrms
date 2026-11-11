/**
 * Candidate 360° tab — with no ?candidateId= in the URL it lists every candidate;
 * clicking one opens everything about them. The header shows the stage, the one next action and what this role may
 * do (Admin alone can delete, reopen or set a stage by hand); the sub-tabs hold
 * the detail.
 */

'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, CalendarPlus, PauseCircle, Pencil, RotateCcw, Trash2, XCircle } from 'lucide-react';
import { Alert, Button, StatusBadge, Stepper, statusTone, useConfirm, useToast } from '@/components/ui';
import CandidatePicker from './CandidatePicker';
import { useStageActions } from './useStageActions';
import FileActions from './FileActions';
import ApplicantFormDialog, { type ApplicantInitial } from './ApplicantFormDialog';
import { AddFollowUpDialog } from './FollowUpDialog';
import NextActionCell from './NextActionCell';
import { useRecruitmentAccess } from './useRecruitmentAccess';
import { MANUAL_STAGES } from '@/lib/recruitment/status-flow';
import { completedFlowStages, flowStage, flowSteps, type CandidateFlow } from '@/lib/recruitment/flow';

interface Candidate360 extends ApplicantInitial {
  flow: CandidateFlow | null;
  followUps?: { id: number; dueDate: string; dueTime: string | null; type: string; notes: string | null; status: string; outcome: string | null; assignedTo?: { firstName: string; lastName: string } | null }[];
  id: number;
  applicationNo: string;
  firstName: string;
  lastName: string;
  fullName: string;
  mobile: string;
  email: string;
  dateOfBirth: string | null;
  aadhaar: string | null;
  title: string | null;
  departmentId: number | null;
  designationId: number | null;
  currentStatusId: number | null;
  createdAt: string;
  department?: { id: number; name: string; code: string };
  designation?: { id: number; name: string; code: string };
  currentStatus?: { id: number; statusCode: string; statusName: string; color: string | null; stageCategory: string };
  jobPosting?: { id: number; title: string };
  sourceChannel?: { id: number; channelName: string };
  detail?: { gender?: string | null; bloodGroup?: string | null; maritalStatus?: string | null; nationality?: string | null; languages?: string | null; spouseName?: string | null };
  documents?: { id: number; documentType?: { documentName: string }; fileName: string; filePath: string; fileUrl?: string | null; storagePath?: string | null; status: string; remarks?: string | null; uploadedAt: string; verifiedAt?: string | null }[];
  otherDocuments?: { id: number; documentName: string; fileName: string | null; filePath: string | null; verificationStatus: string; otherDocType?: { docName: string } }[];
  activityLogs?: { id: number; action: string; fromStatus?: string | null; toStatus?: string | null; remarks?: string | null; createdAt: string }[];
  callInterviews?: { id: number; callOutcome: string; callDate: string; callTime: string | null; expectedSalary?: number | string | null; noticePeriod?: string | null; availableJoiningDate?: string | null; remarks?: string | null; nextAction?: string | null }[];
  interviewSchedules?: { id: number; interviewLevel?: { levelName: string }; interviewType?: { typeName: string }; scheduledDate: string; startTime?: string; mode: string; locationOrLink?: string | null; status: string; interviewer?: { firstName: string; lastName: string }; evaluationSummary?: { weightedScore: number | string; result: string; recommendation?: string | null } | null }[];
  bgvRecords?: { id: number; bgvStep?: { stepName: string }; status: string; remarks?: string | null }[];
  checklistItems?: { id: number; checklistMaster?: { itemName: string }; status: string }[];
  offerLetters?: { id: number; offerNo: string; status: string; proposedSalary?: number | null; generatedPdfUrl?: string | null }[];
  appointmentOrders?: { id: number; apptNo: string; status: string; generatedPdfUrl?: string | null }[];
  joining?: { id: number; joiningStatus: string; joiningDate?: string | null };
  internships?: { id: number; internId: string; status: string }[];
  communications?: { id: number; eventType: string; subject: string; toEmail?: string; status: string; errorMessage?: string | null; attachmentName?: string | null; triggeredBy?: string | null; sentAt: string }[];
}

interface StatusOption { id: number; statusCode: string; statusName: string; color: string | null; stageCategory?: string; }

const SUB_TABS = ['Overview', 'Personal', 'Application', 'Calls', 'Follow-ups', 'Interviews', 'Evaluation', 'Documents', 'Offer', 'Joining', 'Activity'] as const;
type SubTab = (typeof SUB_TABS)[number];

export default function Candidate360Tab() {
  return (
    <Suspense fallback={<div className="p-4 text-sm" style={{ color: 'var(--text-muted)' }}>Loading...</div>}>
      <Candidate360Inner />
    </Suspense>
  );
}

function Candidate360Inner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const { confirm, prompt } = useConfirm();
  const { can } = useRecruitmentAccess();
  const candidateId = searchParams.get('candidateId') ?? '';

  // The URL decides who is open, so the browser's back button returns to the list.
  const selectedId = candidateId;
  const openCandidate = (id: number) => router.push(`/recruitment/applicants?tab=candidate-360&candidateId=${id}`);
  const backToList = () => router.push('/recruitment/applicants?tab=candidate-360');
  const [data, setData] = useState<Candidate360 | null>(null);
  const [loading, setLoading] = useState(false);
  const [subTab, setSubTab] = useState<SubTab>('Overview');
  const [statuses, setStatuses] = useState<StatusOption[]>([]);
  const [statusUpdating, setStatusUpdating] = useState(false);
  const [portalLink, setPortalLink] = useState<string | null>(null);
  const [portalLoading, setPortalLoading] = useState(false);
  const [resendingId, setResendingId] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [addingFollowUp, setAddingFollowUp] = useState(false);

  const reload = useCallback(() => {
    if (!selectedId) return;
    fetch(`/api/recruitment/candidates/${selectedId}/360`)
      .then((r) => r.json())
      .then((d) => { if (d.id) setData(d); })
      .catch(() => undefined);
  }, [selectedId]);

  // Re-send a logged email (e.g. after a Failed send once the mail setup is fixed).
  const resendEmail = async (logId: number) => {
    setResendingId(logId);
    try {
      const res = await fetch(`/api/recruitment/communications/${logId}/resend`, { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) toast.error(`Email not sent — ${json.error ?? 'mail server problem'}`);
      else toast.success(`Email re-sent${json.note ?? ''}`);
      // Refresh the log.
      const fresh = await fetch(`/api/recruitment/candidates/${selectedId}/360`).then((r) => r.json());
      if (fresh.id) setData(fresh);
    } finally {
      setResendingId(null);
    }
  };

  useEffect(() => {
    fetch('/api/masters/recruitment-status?limit=100').then((r) => r.json()).then((j) => setStatuses(j.data ?? []));
  }, []);

  useEffect(() => {
    setData(null);
    setSubTab('Overview');
    if (!selectedId) return;
    setLoading(true);
    fetch(`/api/recruitment/candidates/${selectedId}/360`)
      .then((r) => r.json())
      .then((d) => { if (d.id) setData(d); else toast.error('Candidate not found'); })
      .catch(() => toast.error('Failed to load'))
      .finally(() => setLoading(false));
  }, [selectedId, toast]);

  const updateStatus = async (statusId: number) => {
    if (!selectedId) return;
    setStatusUpdating(true);
    try {
      const res = await fetch(`/api/recruitment/candidates/${selectedId}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ statusId }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) reload();
      else toast.error(json.error ?? 'Could not change the stage');
    } finally {
      setStatusUpdating(false);
    }
  };

  // Reject / Hold quick actions — same prompt + status POST as the pipeline grid.
  const { reject, hold } = useStageActions(statuses, () => reload());

  const resume = async (label: string) => {
    if (!data) return;
    const remarks = await prompt({
      title: `${label} ${data.fullName}?`,
      message: 'They go back to the stage they were at before being closed.',
      placeholder: 'Reason (optional)',
      confirmLabel: label,
      multiline: true,
    });
    if (remarks === null) return;
    const res = await fetch(`/api/recruitment/candidates/${data.id}/resume`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ remarks }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(json.error ?? 'Could not reopen'); return; }
    toast.success(`${data.fullName} is back in the pipeline`);
    reload();
  };

  const remove = async () => {
    if (!data) return;
    const ok = await confirm({
      title: `Delete ${data.fullName}?`,
      message: `${data.applicationNo} will be removed from Recruitment, and any open interview, offer or follow-up for them will be closed. This is logged.`,
      confirmLabel: 'Delete Applicant',
      tone: 'danger',
    });
    if (!ok) return;
    const res = await fetch(`/api/recruitment/candidates/${data.id}`, { method: 'DELETE' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(json.error ?? 'Could not delete'); return; }
    toast.success(json.message ?? 'Applicant deleted');
    router.push('/recruitment/applicants?tab=overview');
  };

  const closeFollowUp = async (id: number, status: 'Done' | 'Cancelled') => {
    const outcome = status === 'Done'
      ? await prompt({ title: 'Mark this follow-up done?', message: 'Add what happened, if you like.', placeholder: 'What happened? (optional)', confirmLabel: 'Mark Done', multiline: true })
      : '';
    if (outcome === null) return;
    const res = await fetch(`/api/recruitment/follow-ups/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, outcome: outcome.trim() || null }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(json.error ?? 'Could not update'); return; }
    reload();
  };

  if (!selectedId) return <CandidatePicker onOpen={openCandidate} />;

  if (loading) return <div className="p-4 text-sm" style={{ color: 'var(--text-muted)' }}>Loading 360°...</div>;
  if (!data) {
    return (
      <Button variant="secondary" leftIcon={<ArrowLeft size={14} />} onClick={backToList}>All Candidates</Button>
    );
  }

  const s = data.currentStatus;
  const flow = data.flow;
  const stage = flowStage(flow?.stage ?? 'applied');
  const terminal = Boolean(flow?.closed);
  const done = Boolean(flow?.done);
  const onHold = s?.statusCode === 'ON_HOLD';
  const latestCall = data.callInterviews?.find((c) => c.expectedSalary != null || c.noticePeriod || c.availableJoiningDate);
  const canReopen = terminal && (onHold ? can.work : can.overrideStage);

  return (
    <div className="space-y-4">
      <Button variant="secondary" leftIcon={<ArrowLeft size={14} />} onClick={backToList}>All Candidates</Button>

      {/* Header card */}
      <div className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>{data.fullName}</h2>
              <StatusBadge tone={stage.tone} dot>{stage.label}</StatusBadge>
              {data.experienceType && <StatusBadge tone={data.experienceType === 'Fresher' ? 'info' : 'accent'}>{data.experienceType}</StatusBadge>}
            </div>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              {data.applicationNo} · {data.mobile} · {data.email}
            </p>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              {data.department?.name ?? '—'} / {data.designation?.name ?? '—'}
              {data.jobPosting ? ` · ${data.jobPosting.title}` : ''}
              {data.sourceChannel ? ` · ${data.sourceChannel.channelName}` : ''}
            </p>
            {flow && <p className="mt-1 text-sm" style={{ color: 'var(--text-primary)' }}>{flow.statusText}</p>}
          </div>
          {/* The one next action, then what this role may do */}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <NextActionCell flow={flow} size="md" />
            {canReopen && (
              <Button variant="secondary" leftIcon={<RotateCcw size={14} />} onClick={() => void resume(onHold ? 'Resume' : 'Reopen')}>{onHold ? 'Resume' : 'Reopen'}</Button>
            )}
            {can.work && !done && <Button variant="secondary" leftIcon={<Pencil size={14} />} onClick={() => setEditing(true)}>Edit</Button>}
            {can.work && !done && !terminal && <Button variant="secondary" leftIcon={<CalendarPlus size={14} />} onClick={() => setAddingFollowUp(true)}>Follow-up</Button>}
            {can.work && !terminal && !done && (
              <>
                <Button variant="secondary" leftIcon={<PauseCircle size={14} />} onClick={() => hold(data)}>Hold</Button>
                <Button variant="secondary" leftIcon={<XCircle size={14} />} onClick={() => reject(data)}>Reject</Button>
              </>
            )}
            {can.deleteApplicant && !done && <Button variant="danger" leftIcon={<Trash2 size={14} />} onClick={() => void remove()}>Delete</Button>}
            {can.overrideStage && !done && (
              <select
                className="rounded-lg border px-3 py-2 text-sm"
                style={inputStyle}
                value=""
                onChange={(e) => { if (e.target.value) void updateStatus(Number(e.target.value)); }}
                disabled={statusUpdating}
                aria-label="Set stage by hand (Admin)"
                title="Set stage by hand (Admin)"
              >
                <option value="">Set stage (Admin)…</option>
                {statuses.filter((st) => MANUAL_STAGES.includes(st.statusCode)).map((st) => <option key={st.id} value={st.id}>{st.statusName}</option>)}
              </select>
            )}
          </div>
        </div>

        {flow?.note && <div className="mt-3"><Alert tone="warning">{flow.note}</Alert></div>}

        {/* Pipeline position */}
        <div className="mt-4 border-t pt-4" style={{ borderColor: 'var(--border-main)' }}>
          {terminal ? (
            <div className="flex items-center gap-2 text-sm" style={{ color: 'var(--text-muted)' }}>
              <StatusBadge tone="neutral" dot>{s?.statusName ?? 'Closed'}</StatusBadge>
              <span>This candidate is out of the active pipeline.</span>
            </div>
          ) : (
            <Stepper
              steps={flowSteps(flow?.track).map((g) => ({ key: g.key, label: g.label, short: g.short }))}
              activeKey={stage.key}
              completedKeys={done ? flowSteps(flow?.track).map((g) => g.key) : completedFlowStages(stage.key, flow?.track)}
            />
          )}
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex gap-1 overflow-x-auto rounded-lg border p-1" style={{ borderColor: 'var(--border-main)' }}>
        {SUB_TABS.map((t) => (
          <button
            key={t}
            onClick={() => setSubTab(t)}
            className="whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition"
            style={{
              backgroundColor: subTab === t ? 'var(--primary)' : 'transparent',
              color: subTab === t ? '#fff' : 'var(--text-muted)',
            }}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Sub-tab content */}
      <div className="card p-5">
        {subTab === 'Overview' && (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Summary</h3>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <InfoRow label="Application No" value={data.applicationNo} />
              <InfoRow label="Applied Date" value={new Date(data.createdAt).toLocaleDateString()} />
              <InfoRow label="Stage" value={stage.label} />
              <InfoRow label="Where They Stand" value={flow?.statusText ?? '—'} />
              <InfoRow label="Fresher / Experienced" value={data.experienceType ?? 'Not captured'} />
              <InfoRow label="Department" value={data.department?.name ?? '—'} />
              <InfoRow label="Designation" value={data.designation?.name ?? '—'} />
              <InfoRow label="Job Opening" value={data.jobPosting?.title ?? '—'} />
              <InfoRow label="Source" value={data.sourceChannel?.channelName ?? '—'} />
            </div>
            <div className="grid grid-cols-4 gap-3 pt-3">
              <StatBox label="Calls" value={data.callInterviews?.length ?? 0} />
              <StatBox label="Interviews" value={data.interviewSchedules?.length ?? 0} />
              <StatBox label="Documents" value={data.documents?.length ?? 0} />
              <StatBox label="Offers" value={data.offerLetters?.length ?? 0} />
            </div>

            {/* Candidate Self-Service Portal link generator (BRD §10.6) */}
            <div className="rounded-lg border p-3 mt-2" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
              <div className="flex justify-between items-center">
                <div>
                  <h4 className="text-xs font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>Candidate Portal Link</h4>
                  <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>Generate a token-based link the candidate can use to view status, upload documents, accept/reject offers, and message HR.</p>
                </div>
                <button
                  onClick={async () => {
                    setPortalLoading(true);
                    try {
                      const res = await fetch('/api/recruitment/portal-tokens', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ candidateId: data.id }),
                      });
                      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed');
                      const json = await res.json();
                      setPortalLink(json.portalLink);
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : 'Failed to generate link');
                    } finally {
                      setPortalLoading(false);
                    }
                  }}
                  disabled={portalLoading}
                  className="rounded-lg px-3 py-1.5 text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--primary)', opacity: portalLoading ? 0.6 : 1 }}
                >
                  {portalLoading ? 'Generating...' : 'Generate Link'}
                </button>
              </div>
              {portalLink && (
                <div className="mt-2 flex items-center gap-2">
                  <input
                    readOnly
                    value={portalLink}
                    className="flex-1 rounded border px-2 py-1 text-xs"
                    style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                  <button
                    onClick={() => { navigator.clipboard.writeText(portalLink); toast.success('Link copied to clipboard'); }}
                    className="rounded px-2 py-1 text-xs font-medium"
                    style={{ backgroundColor: 'var(--primary)', color: '#fff' }}
                  >
                    Copy
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {subTab === 'Personal' && (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Personal Details</h3>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <InfoRow label="Title" value={data.title ?? '—'} />
              <InfoRow label="Full Name" value={data.fullName} />
              <InfoRow label="Mobile" value={data.mobile} />
              <InfoRow label="Email" value={data.email} />
              <InfoRow label="Date of Birth" value={data.dateOfBirth ? new Date(data.dateOfBirth).toLocaleDateString() : '—'} />
              <InfoRow label="Aadhaar" value={data.aadhaar ? data.aadhaar.replace(/\s/g, '').replace(/(\d{4})(?=\d)/g, '$1 ') : '—'} />
            </div>
            {data.detail && (
              <>
                <h4 className="text-xs font-semibold uppercase pt-3" style={{ color: 'var(--text-muted)' }}>Extended Details</h4>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <InfoRow label="Gender" value={data.detail.gender ?? '—'} />
                  <InfoRow label="Blood Group" value={data.detail.bloodGroup ?? '—'} />
                  <InfoRow label="Marital Status" value={data.detail.maritalStatus ?? '—'} />
                  <InfoRow label="Nationality" value={data.detail.nationality ?? '—'} />
                  <InfoRow label="Languages" value={data.detail.languages ?? '—'} />
                  <InfoRow label="Spouse Name" value={data.detail.spouseName ?? '—'} />
                </div>
              </>
            )}
          </div>
        )}

        {subTab === 'Application' && (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Application Information</h3>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <InfoRow label="Application No" value={data.applicationNo} />
              <InfoRow label="Applied On" value={new Date(data.createdAt).toLocaleDateString()} />
              <InfoRow label="Department" value={data.department?.name ?? '—'} />
              <InfoRow label="Designation" value={data.designation?.name ?? '—'} />
              <InfoRow label="Job Opening" value={data.jobPosting?.title ?? '—'} />
              <InfoRow label="Source" value={data.sourceChannel?.channelName ?? '—'} />
            </div>
            <h4 className="text-xs font-semibold uppercase pt-3" style={{ color: 'var(--text-muted)' }}>Experience</h4>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <InfoRow label="Fresher / Experienced" value={data.experienceType ?? 'Not captured'} />
              <InfoRow label="Total Experience" value={data.experienceYears != null ? `${Number(data.experienceYears)} years` : '—'} />
              <InfoRow label="Previous Company" value={data.previousCompany ?? '—'} />
              <InfoRow label="Expected Salary (from call)" value={latestCall?.expectedSalary != null ? `₹${Number(latestCall.expectedSalary).toLocaleString('en-IN')}` : '—'} />
              <InfoRow label="Notice Period (from call)" value={latestCall?.noticePeriod ?? '—'} />
              <InfoRow label="Can Join From (from call)" value={latestCall?.availableJoiningDate ? new Date(latestCall.availableJoiningDate).toLocaleDateString() : '—'} />
            </div>
            {data.referenceComments && (
              <div className="pt-2">
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Reference / Comments</span>
                <p className="text-sm" style={{ color: 'var(--text-primary)' }}>{data.referenceComments}</p>
              </div>
            )}
          </div>
        )}

        {subTab === 'Follow-ups' && (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Follow-ups ({data.followUps?.length ?? 0})</h3>
            {(data.followUps?.length ?? 0) === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No follow-ups. They are optional and never hold up a stage.</p>
            ) : (
              <div className="space-y-2">
                {data.followUps!.map((u) => (
                  <div key={u.id} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
                    <div className="min-w-0">
                      <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                        {new Date(u.dueDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })}{u.dueTime ? `, ${u.dueTime}` : ''} · {u.type}
                      </p>
                      {u.notes && <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>{u.notes}</p>}
                      {u.outcome && <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>Outcome: {u.outcome}</p>}
                      <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>{u.assignedTo ? `${u.assignedTo.firstName} ${u.assignedTo.lastName}` : 'Anyone in HR'}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge tone={u.status === 'Open' ? 'warning' : u.status === 'Done' ? 'success' : 'neutral'} dot>{u.status}</StatusBadge>
                      {can.work && u.status === 'Open' && (
                        <>
                          <Button size="xs" variant="secondary" onClick={() => void closeFollowUp(u.id, 'Done')}>Done</Button>
                          <Button size="xs" variant="ghost" onClick={() => void closeFollowUp(u.id, 'Cancelled')}>Cancel</Button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {subTab === 'Calls' && (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Call History ({data.callInterviews?.length ?? 0})</h3>
            {(data.callInterviews?.length ?? 0) === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No calls logged yet.</p>
            ) : (
              <div className="space-y-2">
                {data.callInterviews!.map((c) => (
                  <div key={c.id} className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
                    <div className="flex justify-between">
                      <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{c.callOutcome}</span>
                      <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{new Date(c.callDate).toLocaleDateString()} {c.callTime ?? ''}</span>
                    </div>
                    {c.remarks && <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>{c.remarks}</p>}
                    {c.nextAction && <p className="text-xs mt-1" style={{ color: 'var(--primary)' }}>Next: {c.nextAction}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {subTab === 'Interviews' && (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Interview History ({data.interviewSchedules?.length ?? 0})</h3>
            {(data.interviewSchedules?.length ?? 0) === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No interviews scheduled yet.</p>
            ) : (
              <div className="space-y-2">
                {data.interviewSchedules!.map((i) => (
                  <div key={i.id} className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
                    <div className="flex justify-between">
                      <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                        {i.interviewLevel?.levelName} · {i.interviewType?.typeName}
                      </span>
                      <StatusBadge tone={statusTone(i.status)}>{i.status}</StatusBadge>
                    </div>
                    <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                      {new Date(i.scheduledDate).toLocaleDateString()} {i.startTime} · {i.interviewer ? `${i.interviewer.firstName} ${i.interviewer.lastName}` : '—'} · {i.mode}{i.locationOrLink ? ` · ${i.locationOrLink}` : ''}
                    </p>
                    {i.evaluationSummary && (
                      <p className="text-xs mt-1" style={{ color: 'var(--primary)' }}>
                        Score: {Number(i.evaluationSummary.weightedScore).toFixed(1)}% · {i.evaluationSummary.result}{i.evaluationSummary.recommendation ? ` · ${i.evaluationSummary.recommendation}` : ''}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {subTab === 'Documents' && (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Documents ({data.documents?.length ?? 0})</h3>
            {(data.documents?.length ?? 0) === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No documents uploaded yet.</p>
            ) : (
              <div className="space-y-2">
                {data.documents!.map((d) => (
                  <div key={d.id} className="rounded-lg border p-3 flex justify-between items-center" style={{ borderColor: 'var(--border-main)' }}>
                    <div>
                      <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{d.documentType?.documentName ?? 'Unknown'}</span>
                      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{d.fileName ?? 'No filename'}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <FileActions url={d.storagePath ? d.fileUrl : null} fileName={d.fileName} title={d.documentType?.documentName ?? 'Document'} />
                      <StatusBadge tone={d.status === 'Verified' ? 'success' : d.status === 'Rejected' ? 'danger' : 'warning'}>{d.status}</StatusBadge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {subTab === 'Evaluation' && (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Evaluation Summaries</h3>
            {(data.interviewSchedules?.length ?? 0) === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No evaluations yet.</p>
            ) : (
              <div className="space-y-2">
                {data.interviewSchedules!.filter((i) => i.evaluationSummary).map((i) => (
                  <div key={i.id} className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
                    <div className="flex justify-between">
                      <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                        {i.interviewLevel?.levelName} · {i.interviewType?.typeName}
                      </span>
                      <StatusBadge tone={i.evaluationSummary!.result === 'Pass' ? 'success' : i.evaluationSummary!.result === 'Fail' ? 'danger' : 'warning'}>{i.evaluationSummary!.result}</StatusBadge>
                    </div>
                    <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                      Score: {Number(i.evaluationSummary!.weightedScore).toFixed(1)}%
                    </p>
                    {i.evaluationSummary!.recommendation && (
                      <p className="text-xs mt-1" style={{ color: 'var(--primary)' }}>Recommendation: {i.evaluationSummary!.recommendation}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {subTab === 'Offer' && (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Offer Letters ({data.offerLetters?.length ?? 0})</h3>
            {(data.offerLetters?.length ?? 0) === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No offers issued yet.</p>
            ) : (
              <div className="space-y-2">
                {data.offerLetters!.map((o) => (
                  <div key={o.id} className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
                    <div className="flex justify-between">
                      <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{o.offerNo}</span>
                      <div className="flex items-center gap-3">
                        <FileActions url={o.generatedPdfUrl} fileName={`${o.offerNo.replaceAll('/', '-')}.pdf`} title={`Offer Letter ${o.offerNo}`} />
                        <StatusBadge tone={o.status === 'Accepted' ? 'success' : o.status === 'Rejected' || o.status === 'Expired' ? 'danger' : 'warning'}>{o.status}</StatusBadge>
                      </div>
                    </div>
                    {o.proposedSalary && <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>Proposed CTC: ₹{o.proposedSalary.toLocaleString()}</p>}
                  </div>
                ))}
              </div>
            )}
            <h3 className="text-sm font-semibold pt-3" style={{ color: 'var(--text-primary)' }}>Joining Letters ({data.appointmentOrders?.length ?? 0})</h3>
            {(data.appointmentOrders?.length ?? 0) === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No joining letter issued yet.</p>
            ) : (
              <div className="space-y-2">
                {data.appointmentOrders!.map((a) => (
                  <div key={a.id} className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
                    <div className="flex justify-between">
                      <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{a.apptNo}</span>
                      <div className="flex items-center gap-3">
                        <FileActions url={a.generatedPdfUrl} fileName={`${a.apptNo.replaceAll('/', '-')}.pdf`} title={`Joining Letter ${a.apptNo}`} />
                        <StatusBadge tone={a.status === 'Accepted' ? 'success' : a.status === 'Declined' || a.status === 'Expired' ? 'danger' : 'warning'}>{a.status}</StatusBadge>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {subTab === 'Joining' && (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Joining Status</h3>
            {data.joining ? (
              <div className="rounded-lg border p-3 space-y-2" style={{ borderColor: 'var(--border-main)' }}>
                <div className="flex justify-between">
                  <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Joining #{data.joining.id}</span>
                  <StatusBadge tone={data.joining.joiningStatus === 'Joined' ? 'success' : 'warning'}>{data.joining.joiningStatus}</StatusBadge>
                </div>
                {data.joining.joiningDate && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Planned: {new Date(data.joining.joiningDate).toLocaleDateString()}</p>}
              </div>
            ) : (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No joining record yet.</p>
            )}

            <h3 className="text-sm font-semibold pt-3" style={{ color: 'var(--text-primary)' }}>Other Joining Documents ({data.otherDocuments?.length ?? 0})</h3>
            {(data.otherDocuments?.length ?? 0) === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No other joining documents uploaded.</p>
            ) : (
              <div className="space-y-2">
                {data.otherDocuments!.map((d) => (
                  <div key={d.id} className="flex items-center justify-between rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
                    <div>
                      <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{d.otherDocType?.docName ?? d.documentName}</span>
                      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{d.fileName ?? 'No file'}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <FileActions
                        url={d.filePath?.startsWith(`recruitment/${data.id}/`) ? `/api/recruitment/candidates/${data.id}/other-documents/${d.id}/file` : null}
                        fileName={d.fileName}
                        title={d.otherDocType?.docName ?? d.documentName}
                      />
                      <StatusBadge tone={d.verificationStatus === 'Verified' ? 'success' : d.verificationStatus === 'Rejected' ? 'danger' : 'warning'}>{d.verificationStatus}</StatusBadge>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <h3 className="text-sm font-semibold pt-3" style={{ color: 'var(--text-primary)' }}>Joining Checklist ({data.checklistItems?.length ?? 0})</h3>
            {(data.checklistItems?.length ?? 0) === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No checklist items.</p>
            ) : (
              <div className="space-y-1">
                {data.checklistItems!.map((c) => (
                  <div key={c.id} className="flex justify-between text-sm rounded border px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
                    <span style={{ color: 'var(--text-primary)' }}>{c.checklistMaster?.itemName ?? 'Unknown'}</span>
                    <StatusBadge tone={c.status === 'Received' || c.status === 'Verified' ? 'success' : c.status === 'Not Required' ? 'neutral' : 'warning'}>{c.status}</StatusBadge>
                  </div>
                ))}
              </div>
            )}

            <h3 className="text-sm font-semibold pt-3" style={{ color: 'var(--text-primary)' }}>BGV Records ({data.bgvRecords?.length ?? 0})</h3>
            {(data.bgvRecords?.length ?? 0) === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No BGV records.</p>
            ) : (
              <div className="space-y-1">
                {data.bgvRecords!.map((b) => (
                  <div key={b.id} className="flex justify-between text-sm rounded border px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
                    <span style={{ color: 'var(--text-primary)' }}>{b.bgvStep?.stepName ?? 'Unknown'}</span>
                    <StatusBadge tone={b.status === 'Completed' ? 'success' : b.status === 'Failed' ? 'danger' : 'warning'}>{b.status}</StatusBadge>
                  </div>
                ))}
              </div>
            )}

            <h3 className="text-sm font-semibold pt-3" style={{ color: 'var(--text-primary)' }}>Internships ({data.internships?.length ?? 0})</h3>
            {(data.internships?.length ?? 0) === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No internship records.</p>
            ) : (
              <div className="space-y-1">
                {data.internships!.map((i) => (
                  <div key={i.id} className="flex justify-between text-sm rounded border px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
                    <span style={{ color: 'var(--text-primary)' }}>{i.internId}</span>
                    <StatusBadge tone={i.status === 'Completed' ? 'success' : i.status === 'Terminated' ? 'danger' : 'warning'}>{i.status}</StatusBadge>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {subTab === 'Activity' && (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Activity Log ({data.activityLogs?.length ?? 0})</h3>
            {(data.activityLogs?.length ?? 0) === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No activity logged yet.</p>
            ) : (
              <div className="space-y-2">
                {data.activityLogs!.map((a) => (
                  <div key={a.id} className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
                    <div className="flex justify-between">
                      <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{a.action}</span>
                      <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{new Date(a.createdAt).toLocaleString()}</span>
                    </div>
                    {a.fromStatus && a.toStatus && (
                      <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>{a.fromStatus} → {a.toStatus}</p>
                    )}
                    {a.remarks && <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>{a.remarks}</p>}
                  </div>
                ))}
              </div>
            )}

            <h3 className="pt-3 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Emails ({data.communications?.length ?? 0})</h3>
            {(data.communications?.length ?? 0) === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No emails sent to or about this candidate yet.</p>
            ) : (
              <div className="space-y-2">
                {data.communications!.map((m) => (
                  <div key={m.id} className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{m.eventType} — {m.subject}</p>
                        <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                          To {m.toEmail ?? '—'} · {new Date(m.sentAt).toLocaleString()}{m.triggeredBy ? ` · ${m.triggeredBy}` : ''}{m.attachmentName ? ` · 📎 ${m.attachmentName}` : ''}
                        </p>
                        {m.status === 'Failed' && m.errorMessage && <p className="text-xs mt-1" style={{ color: 'var(--color-danger-text)' }}>{m.errorMessage}</p>}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <StatusBadge tone={m.status === 'Sent' ? 'success' : 'danger'}>{m.status}</StatusBadge>
                        {m.status === 'Failed' && (
                          <button onClick={() => void resendEmail(m.id)} disabled={resendingId === m.id} className="text-xs font-medium hover:underline" style={{ color: 'var(--primary)' }}>{resendingId === m.id ? 'Sending…' : 'Resend'}</button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {editing && (
        <ApplicantFormDialog
          open
          initial={data}
          onClose={() => setEditing(false)}
          onSaved={() => { setEditing(false); reload(); }}
        />
      )}
      {addingFollowUp && (
        <AddFollowUpDialog
          open
          candidate={data}
          onClose={() => setAddingFollowUp(false)}
          onSaved={() => { setAddingFollowUp(false); setSubTab('Follow-ups'); reload(); }}
        />
      )}
    </div>
  );
}

const inputStyle = { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' } as const;

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{label}</span>
      <p className="font-medium" style={{ color: 'var(--text-primary)' }}>{value}</p>
    </div>
  );
}

function StatBox({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border p-3 text-center" style={{ borderColor: 'var(--border-main)' }}>
      <p className="text-lg font-bold" style={{ color: 'var(--primary)' }}>{value}</p>
      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{label}</p>
    </div>
  );
}
