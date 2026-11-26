/**
 * Joining tab — one candidate's joining, step by step: start it (after the joining
 * letter is accepted), tick the checklist, get it approved, convert to employee.
 */

'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { StatusBadge, statusTone, useConfirm, useToast, type BadgeTone } from '@/components/ui';
import CandidateGate from './CandidateGate';
import ActionChip from './ActionChip';
import { useRecruitmentAccess } from './useRecruitmentAccess';
import FileActions from './FileActions';
import DateInput from '@/components/ui/DateInput';

import RowIconButton from '@/components/ui/RowIconButton';
interface ChecklistItem {
  id: number;
  status: string;
  checklistMaster: { id: number; itemName: string; itemCode: string };
}
interface JoiningRow {
  id: number;
  joiningDate: string | null;
  actualJoiningDate: string | null;
  joiningStatus: string;
  approvalStatus: string;
  candidate: { id: number; applicationNo: string; firstName: string; lastName: string; convertedEmployeeId: number | null };
  offerLetter: { id: number; offerNo: string } | null;
}

interface LetterFile { key: string; label: string; status: string; url: string | null; fileName: string }

const inputClass = 'w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]';
const inputStyle = { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' } as const;
const labelClass = 'block text-sm font-medium mb-1';

export default function JoiningTab() {
  return (
    <Suspense fallback={<div className="p-4 text-sm" style={{ color: 'var(--text-muted)' }}>Loading...</div>}>
      <CandidateGate actionLabel="Open Joining">
        {(candidateId) => <JoiningInner key={candidateId} selectedCandidate={candidateId} />}
      </CandidateGate>
    </Suspense>
  );
}

function JoiningInner({ selectedCandidate }: { selectedCandidate: string }) {
  const toast = useToast();
  const { confirm, prompt } = useConfirm();
  const { can } = useRecruitmentAccess();
  const [joinings, setJoinings] = useState<JoiningRow[]>([]);
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [files, setFiles] = useState<LetterFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [joinForm, setJoinForm] = useState({ joiningDate: '', remarks: '' });
  const [submitting, setSubmitting] = useState(false);
  const [pushOpen, setPushOpen] = useState(false);
  const [employeeCode, setEmployeeCode] = useState('');
  const [nextCode, setNextCode] = useState<string | null>(null);
  const [pushing, setPushing] = useState(false);

  // The code the new employee will get: the next one in Employee Master's series.
  useEffect(() => {
    if (!pushOpen) return;
    let live = true;
    fetch('/api/masters/employee-code-policy')
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { empId?: { auto: boolean; nextEmpId: string } } | null) => { if (live) setNextCode(j?.empId?.auto ? j.empId.nextEmpId : null); })
      .catch(() => { if (live) setNextCode(null); });
    return () => { live = false; };
  }, [pushOpen]);

  const fetchJoinings = useCallback(async () => {
    if (!selectedCandidate) { setJoinings([]); setChecklist([]); setFiles([]); return; }
    setLoading(true);
    try {
      const base = `/api/recruitment/candidates/${selectedCandidate}`;
      const [joinRes, checkRes, offerRes, apptRes, otherRes] = await Promise.all([
        fetch(`/api/recruitment/candidate-joinings?candidateId=${selectedCandidate}`),
        fetch(`${base}/checklist`),
        fetch(`/api/recruitment/offer-letters?candidateId=${selectedCandidate}`),
        fetch(`/api/recruitment/appointment-orders?candidateId=${selectedCandidate}`),
        fetch(`${base}/other-documents`),
      ]);
      const joinJson = await joinRes.json();
      const checkJson = await checkRes.json();
      const [offerJson, apptJson, otherJson] = await Promise.all([offerRes.json(), apptRes.json(), otherRes.json()]);
      setJoinings(joinJson.data ?? []);
      setChecklist(checkJson.data ?? []);
      // Letters issued to the candidate and the joining documents they handed in — one place to open them.
      const slug = (no: string) => no.replaceAll('/', '-');
      setFiles([
        ...(offerJson.data ?? [])
          .filter((o: { generatedPdfUrl: string | null }) => o.generatedPdfUrl)
          .map((o: { id: number; offerNo: string; status: string; generatedPdfUrl: string }) => ({ key: `offer-${o.id}`, label: `Offer Letter ${o.offerNo}`, status: o.status, url: o.generatedPdfUrl, fileName: `${slug(o.offerNo)}.pdf` })),
        ...(apptJson.data ?? [])
          .filter((a: { generatedPdfUrl: string | null }) => a.generatedPdfUrl)
          .map((a: { id: number; apptNo: string; status: string; generatedPdfUrl: string }) => ({ key: `appt-${a.id}`, label: `Appointment Order ${a.apptNo}`, status: a.status, url: a.generatedPdfUrl, fileName: `${slug(a.apptNo)}.pdf` })),
        ...(otherJson.data ?? []).map((d: { id: number; documentName: string; fileName: string | null; filePath: string | null; verificationStatus: string; otherDocType?: { docName: string } }) => ({
          key: `other-${d.id}`,
          label: d.otherDocType?.docName ?? d.documentName,
          status: d.verificationStatus,
          url: d.filePath?.startsWith(`recruitment/${selectedCandidate}/`) ? `${base}/other-documents/${d.id}/file` : null,
          fileName: d.fileName ?? '',
        })),
      ]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to fetch');
    } finally {
      setLoading(false);
    }
  }, [selectedCandidate, toast]);

  useEffect(() => { fetchJoinings(); }, [fetchJoinings]);

  const createJoining = async () => {
    if (!selectedCandidate) return;
    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = { candidateId: Number(selectedCandidate) };
      if (joinForm.joiningDate) payload.joiningDate = joinForm.joiningDate;
      if (joinForm.remarks) payload.remarks = joinForm.remarks;
      const res = await fetch('/api/recruitment/candidate-joinings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed to create joining');
      setFormOpen(false);
      setJoinForm({ joiningDate: '', remarks: '' });
      fetchJoinings();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to create joining');
    } finally {
      setSubmitting(false);
    }
  };

  const updateChecklistItem = async (itemId: number, status: string) => {
    try {
      const res = await fetch(`/api/recruitment/candidates/${selectedCandidate}/checklist/${itemId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error('Failed to update');
      fetchJoinings();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to update');
    }
  };

  const approveJoining = async (joiningId: number, action: 'Approved' | 'Rejected' | 'Hold') => {
    // A rejection needs a reason; a hold may carry one.
    let remarks: string | null = null;
    if (action !== 'Approved') {
      remarks = await prompt({
        title: action === 'Rejected' ? 'Reject this joining?' : 'Put this joining on hold?',
        message: action === 'Rejected' ? 'Give the reason — it is recorded on the candidate.' : 'Add a note for the hold (optional).',
        placeholder: 'Reason',
        required: action === 'Rejected',
        multiline: true,
        confirmLabel: action === 'Rejected' ? 'Reject' : 'Hold',
      });
      if (remarks === null) return;
    } else if (!(await confirm({ title: 'Approve this joining?', message: 'The candidate can then be converted to an employee.', confirmLabel: 'Approve' }))) {
      return;
    }
    try {
      const res = await fetch(`/api/recruitment/candidate-joinings/${joiningId}/approval`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...(remarks?.trim() ? { remarks: remarks.trim() } : {}) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed');
      toast.success(`Joining ${action}`);
      fetchJoinings();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed');
    }
  };

  const pushToEmployee = async () => {
    const joining = joinings[0];
    if (!joining) return;
    setPushing(true);
    try {
      const payload: Record<string, unknown> = {
        candidateId: Number(selectedCandidate),
        joiningId: joining.id,
      };
      if (employeeCode) payload.employeeCode = employeeCode;
      const res = await fetch('/api/recruitment/push-to-employee', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed');
      toast.success(`Employee created — ${json.employeeCode}`);
      // The Emp ID mail goes in the background; its result is in the candidate's communication log.
      const mail = json.email as { status?: string; to?: string | null; error?: string } | undefined;
      if (mail?.status === 'Queued') toast.success(`Employee ID mail is on its way to ${mail.to}`);
      else if (mail) toast.error(`Employee ID mail not sent${mail.error ? ` — ${mail.error}` : ''}`);
      setPushOpen(false);
      setEmployeeCode('');
      void fetchJoinings();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed');
    } finally {
      setPushing(false);
    }
  };

  return (
    <div className="space-y-4">
      {selectedCandidate && (
        <>
          {/* Joining records */}
          <div className="card p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Joining</h3>
              {can.work && joinings.length === 0 && (
                <button onClick={() => setFormOpen(true)} className="rounded-lg px-3 py-1.5 text-xs font-medium text-white" style={{ backgroundColor: 'var(--primary)' }}>Start Joining</button>
              )}
            </div>
            {loading ? (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading...</p>
            ) : joinings.length === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Not started. Joining starts after the joining letter is accepted.</p>
            ) : (
              <div className="space-y-2">
                {joinings.map((j) => (
                  <div key={j.id} className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
                    <div className="flex justify-between items-center">
                      <div>
                        <StatusBadge tone={j.candidate.convertedEmployeeId ? 'success' : j.approvalStatus === 'Rejected' ? 'danger' : j.approvalStatus === 'Approved' ? 'success' : 'warning'} dot>
                          {j.candidate.convertedEmployeeId ? 'Employee created' : j.approvalStatus === 'Approved' ? 'Approved — not yet an employee' : j.joiningStatus}
                        </StatusBadge>
                        <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                          Joining Date: {j.joiningDate ? new Date(j.joiningDate).toLocaleDateString() : 'TBD'}
                          {j.actualJoiningDate ? ` · Actual: ${new Date(j.actualJoiningDate).toLocaleDateString()}` : ''}
                        </p>
                        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Approval: {j.approvalStatus}</p>
                      </div>
                      <div className="flex gap-1">
                        {can.skipApprovals && j.approvalStatus === 'Pending' && !j.candidate.convertedEmployeeId && (
                          <ActionChip tone="accent" onClick={() => setPushOpen(true)}>Convert to Employee</ActionChip>
                        )}
                        {can.work && !can.skipApprovals && j.approvalStatus === 'Pending' && (
                          <>
                            <RowIconButton kind="approve" label="Approve joining" onClick={() => void approveJoining(j.id, 'Approved')} />
                            <ActionChip tone="warning" onClick={() => void approveJoining(j.id, 'Hold')}>Hold</ActionChip>
                            <RowIconButton kind="reject" label="Reject joining" onClick={() => void approveJoining(j.id, 'Rejected')} />
                          </>
                        )}
                        {can.work && j.approvalStatus === 'Approved' && !j.candidate.convertedEmployeeId && (
                          <ActionChip tone="accent" onClick={() => setPushOpen(true)}>Convert to Employee</ActionChip>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Letters and documents */}
          {files.length > 0 && (
            <div className="card p-5">
              <h3 className="text-sm font-semibold mb-3" style={{ color: 'var(--text-primary)' }}>Letters &amp; Documents ({files.length})</h3>
              <div className="space-y-2">
                {files.map((f) => (
                  <div key={f.key} className="flex items-center justify-between gap-3 rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
                    <div className="min-w-0">
                      <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{f.label}</span>
                      <StatusBadge tone={statusTone(f.status)} className="ml-2">{f.status}</StatusBadge>
                    </div>
                    <FileActions url={f.url} fileName={f.fileName} title={f.label} />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Checklist */}
          {checklist.length > 0 && (
            <div className="card p-5">
              <h3 className="text-sm font-semibold mb-3" style={{ color: 'var(--text-primary)' }}>Joining Checklist ({checklist.length})</h3>
              <div className="space-y-2">
                {checklist.map((item) => {
                  const tones: Record<string, BadgeTone> = { 'Received': 'success', 'Not Received': 'warning', 'Not Required': 'neutral' };
                  return (
                    <div key={item.id} className="flex items-center justify-between rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
                      <div>
                        <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{item.checklistMaster?.itemName ?? 'Unknown'}</span>
                        <StatusBadge tone={tones[item.status] ?? 'neutral'} className="ml-2">{item.status}</StatusBadge>
                      </div>
                      {can.work && <div className="flex gap-1">
                        <ActionChip tone="success" onClick={() => void updateChecklistItem(item.id, 'Received')}>Received</ActionChip>
                        <ActionChip tone="warning" onClick={() => void updateChecklistItem(item.id, 'Not Received')}>Not Received</ActionChip>
                        <ActionChip tone="neutral" onClick={() => void updateChecklistItem(item.id, 'Not Required')}>Not Required</ActionChip>
                      </div>}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}

      {/* Initiate joining modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.4)' }} onClick={() => setFormOpen(false)}>
          <div className="w-full max-w-md rounded-xl shadow-2xl" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-main)' }} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b" style={{ borderColor: 'var(--border-main)' }}>
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>Start Joining</h2>
              <button onClick={() => setFormOpen(false)} className="text-lg" style={{ color: 'var(--text-muted)' }}>×</button>
            </div>
            <div className="space-y-4 p-5">
              <div>
                <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Planned Joining Date</label>
                <DateInput className={inputClass} style={inputStyle} value={joinForm.joiningDate} onChange={(e) => setJoinForm({ ...joinForm, joiningDate: e.target.value })} />
              </div>
              <div>
                <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Remarks</label>
                <textarea className={inputClass} style={inputStyle} rows={2} value={joinForm.remarks} onChange={(e) => setJoinForm({ ...joinForm, remarks: e.target.value })} />
              </div>
            </div>
            <div className="flex justify-end gap-2 px-5 py-4 border-t" style={{ borderColor: 'var(--border-main)' }}>
              <button onClick={() => setFormOpen(false)} className="rounded-lg border px-4 py-2 text-sm" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>Cancel</button>
              <button onClick={createJoining} disabled={submitting} className="rounded-lg px-4 py-2 text-sm font-medium text-white" style={{ backgroundColor: 'var(--primary)', opacity: submitting ? 0.6 : 1 }}>
                {submitting ? 'Starting...' : 'Start Joining'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Push to Employee modal */}
      {pushOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.4)' }} onClick={() => setPushOpen(false)}>
          <div className="w-full max-w-md rounded-xl shadow-2xl" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-main)' }} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b" style={{ borderColor: 'var(--border-main)' }}>
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>Convert to Employee</h2>
              <button onClick={() => setPushOpen(false)} className="text-lg" style={{ color: 'var(--text-muted)' }}>×</button>
            </div>
            <div className="space-y-4 p-5">
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                This creates the employee record from this candidate. {nextCode ? <>The Emp ID is the next one (<strong style={{ color: 'var(--text-primary)' }}>{nextCode}</strong>) unless you enter another.</> : 'Enter the Emp ID, or leave it blank to add it later.'} The new employee is mailed their Employee ID and the HRMS link.
              </p>
              <div>
                <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Emp ID{nextCode ? ' (leave blank for the next one)' : ''}</label>
                <input className={inputClass} style={inputStyle} value={employeeCode} onChange={(e) => setEmployeeCode(e.target.value)} placeholder={nextCode ?? ''} />
              </div>
            </div>
            <div className="flex justify-end gap-2 px-5 py-4 border-t" style={{ borderColor: 'var(--border-main)' }}>
              <button onClick={() => setPushOpen(false)} className="rounded-lg border px-4 py-2 text-sm" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>Cancel</button>
              <button onClick={pushToEmployee} disabled={pushing} className="rounded-lg px-4 py-2 text-sm font-medium text-white" style={{ backgroundColor: 'var(--primary)', opacity: pushing ? 0.6 : 1 }}>
                {pushing ? 'Converting...' : 'Convert to Employee'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
