/**
 * Final Selection tab — propose salary, joining date and employment type, and send
 * for approval (Recruitment Approval Matrix). Employment type comes from the Employee
 * Types master, so converting to an employee later finds an exact match.
 */

'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Alert, Button, useConfirm, useToast } from '@/components/ui';
import SearchableSelect from '@/components/ui/SearchableSelect';
import CandidateGate from './CandidateGate';
import { empId } from '@/lib/employeeId';
import DateInput from '@/components/ui/DateInput';
import { inputClass, inputStyle, labelClass } from './formStyles';
import { useEmployeeTypes } from './useEmployeeTypes';
import { useRecruitmentAccess } from './useRecruitmentAccess';
import NextActionCell from './NextActionCell';
import type { CandidateFlow } from '@/lib/recruitment/flow';

interface ManagerOption { id: number; firstName: string; lastName: string; employeeCode: string; oldEmployeeCode: string | null; }
interface UnitOption { id: number; name: string; }
interface OfferSummary {
  offerNo: string;
  status: string;
  proposedSalary: string | number | null;
  joiningDate: string | null;
  employmentType: string | null;
  unit: string | null;
  reportingManager: string | null;
  remarks: string | null;
  raisedBy: string | null;
}
interface WaitingProposal extends OfferSummary {
  approvalId: number | null;
  canDecide: boolean;
}
interface Eligibility {
  flow: CandidateFlow | null;
  offer: OfferSummary | null;
  proposal: WaitingProposal | null;
  ok: boolean;
  problems: string[];
  interviewScore: number | null;
  documents: { ok: boolean; missing: string[]; notVerified: string[]; requiredCount: number };
}

const blank = (candidateId = '') => ({ candidateId, proposedSalary: '', joiningDate: '', employmentType: '', reportingManagerId: '', unitId: '', remarks: '' });

export default function FinalSelectionTab() {
  return (
    <CandidateGate actionLabel="Open Selection">
      {(candidateId, backToList) => <FinalSelectionInner key={candidateId} candidateId={candidateId} onDone={backToList} />}
    </CandidateGate>
  );
}

function FinalSelectionInner({ candidateId, onDone }: { candidateId: string; onDone: () => void }) {
  const toast = useToast();
  const { confirm, prompt } = useConfirm();
  const [deciding, setDeciding] = useState(false);
  const employeeTypes = useEmployeeTypes();
  const { can } = useRecruitmentAccess();
  // An Admin's selection takes effect at once; everyone else's goes to the approver.
  const direct = can.skipApprovals;
  const [managers, setManagers] = useState<ManagerOption[]>([]);
  const [form, setForm] = useState(() => blank(candidateId));
  const [submitting, setSubmitting] = useState(false);
  // Start from the applicant's own (negotiated) draft salary — its annual CTC is what the offer carries.
  useEffect(() => {
    if (!form.candidateId) return;
    let alive = true;
    fetch(`/api/recruitment/candidates/${form.candidateId}/salary`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { totals?: { annualCtc: number } | null } | null) => {
        const ctc = j?.totals?.annualCtc;
        if (alive && ctc) setForm((f) => (f.proposedSalary === '' ? { ...f, proposedSalary: String(ctc) } : f));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [form.candidateId]);
  const [units, setUnits] = useState<UnitOption[]>([]);
  const [eligibility, setEligibility] = useState<Eligibility | null>(null);
  const [checked, setChecked] = useState(false);

  // Interviews passed + documents verified — checked on the server; shown here before proposing.
  useEffect(() => {
    if (!form.candidateId) { setEligibility(null); return; }
    let alive = true;
    fetch(`/api/recruitment/final-selections?check=1&candidateId=${form.candidateId}&employmentType=${encodeURIComponent(form.employmentType)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive) setEligibility(j); })
      .catch(() => { if (alive) setEligibility(null); })
      .finally(() => { if (alive) setChecked(true); });
    return () => { alive = false; };
  }, [form.candidateId, form.employmentType]);

  useEffect(() => {
    fetch('/api/org-options?table=Unit').then((r) => (r.ok ? r.json() : [])).then((list) => setUnits(Array.isArray(list) ? list : []));
  }, []);

  useEffect(() => {
    fetch('/api/employees?limit=500')
      .then((r) => r.json())
      .then((emps) => setManagers(emps?.data ?? []));
  }, []);

  const unitOptions = units.map((u) => ({ label: u.name, value: u.id }));
  const managerOptions = managers.map((e) => ({ label: `${empId(e)} — ${e.firstName} ${e.lastName}`, value: e.id }));

  const submit = async () => {
    if (!form.candidateId || !form.proposedSalary || !form.joiningDate || !form.employmentType) {
      toast.error('Candidate, salary, joining date and employment type are required');
      return;
    }
    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        candidateId: Number(form.candidateId),
        proposedSalary: Number(form.proposedSalary),
        joiningDate: form.joiningDate,
        employmentType: form.employmentType,
      };
      if (form.reportingManagerId) payload.reportingManagerId = Number(form.reportingManagerId);
      if (form.unitId) payload.unitId = Number(form.unitId);
      if (form.remarks) payload.remarks = form.remarks;

      const res = await fetch('/api/recruitment/final-selections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed to propose');
      toast.success(json.approval?.skipped
        ? `Final selection saved — ${json.offerNo}. No approval needed, so the offer can be generated now.`
        : `Final selection proposed — ${json.offerNo}. Sent for approval (${json.approval?.steps ?? 1} level${json.approval?.steps === 1 ? '' : 's'}${json.approval?.usedFallback ? '; no Approval Matrix rule matched, so one general approval is needed' : ''}).`);
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to propose');
    } finally {
      setSubmitting(false);
    }
  };

  const decide = async (p: WaitingProposal, decision: 'Approved' | 'Rejected') => {
    let remarks: string | null = null;
    if (decision === 'Rejected') {
      remarks = await prompt({
        title: `Reject ${p.offerNo}?`,
        message: 'Give the reason. The candidate goes back to Documents Verified, so a new proposal can be raised.',
        placeholder: 'Reason',
        required: true,
        multiline: true,
        confirmLabel: 'Reject',
      });
      if (remarks === null) return;
    } else if (!(await confirm({ title: `Approve ${p.offerNo}?`, message: 'The offer letter can then be generated.', confirmLabel: 'Approve' }))) {
      return;
    }
    setDeciding(true);
    try {
      const res = await fetch(`/api/recruitment/approvals/${p.approvalId}/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, remarks }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not record the decision');
      toast.success(decision === 'Rejected' ? `${p.offerNo} rejected.` : json.state === 'InProgress' ? `${p.offerNo} approved — sent to the next approval level.` : `${p.offerNo} approved. The offer can be generated now.`);
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not record the decision');
    } finally {
      setDeciding(false);
    }
  };

  // Until the check answers, the page cannot know whether a proposal is already waiting.
  if (!checked) return <div className="p-4 text-sm" style={{ color: 'var(--text-muted)' }}>Loading...</div>;

  const offerRows = (o: OfferSummary): [string, string | null][] => [
    ['Offer No', o.offerNo],
    ['Proposed Salary (CTC)', o.proposedSalary != null ? `Rs ${Number(o.proposedSalary).toLocaleString('en-IN')}` : null],
    ['Joining Date', o.joiningDate ? new Date(o.joiningDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : null],
    ['Employee Type', o.employmentType],
    ['Reporting Manager', o.reportingManager],
    ['Location', o.unit],
    ['Interview Score', eligibility?.interviewScore != null ? `${eligibility.interviewScore.toFixed(1)}%` : null],
    ['Remarks', o.remarks],
    ['Raised By', o.raisedBy],
  ];

  const waiting = eligibility?.proposal;
  const flow = eligibility?.flow;

  // Proposing isn't the next step for this candidate: show where they stand and what is next, not a form they can't use.
  if (!waiting && flow && flow.action?.label !== 'Propose Selection') {
    const past = flow.stage === 'offer' || flow.stage === 'joining' || flow.stage === 'employee';
    const title = flow.closed ? 'Application Closed' : past ? 'Selection Already Done' : 'Not Ready for Final Selection Yet';
    const offer = past ? eligibility?.offer : null;
    return (
      <div className="max-w-2xl space-y-4">
        <div className="card space-y-4 p-5">
          <div>
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h2>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{flow.statusText}</p>
          </div>
          {flow.note && <Alert tone="warning">{flow.note}</Alert>}
          {offer && (
            <dl className="divide-y rounded-lg border text-sm" style={{ borderColor: 'var(--border-main)' }}>
              {offerRows(offer).filter(([label, v]) => v && label !== 'Remarks' && label !== 'Raised By').map(([label, value]) => (
                <div key={label} className="flex gap-3 px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
                  <dt className="w-44 shrink-0" style={{ color: 'var(--text-muted)' }}>{label}</dt>
                  <dd className="min-w-0 break-words font-medium" style={{ color: 'var(--text-primary)' }}>{value}</dd>
                </div>
              ))}
            </dl>
          )}
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Next Step</span>
            <NextActionCell flow={flow} />
          </div>
        </div>
      </div>
    );
  }

  if (waiting) {
    const rows = offerRows(waiting);
    return (
      <div className="max-w-2xl space-y-4">
        <div className="card space-y-4 p-5">
          <div>
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>Selection Waiting for Approval</h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>The offer letter can be generated once this is approved.</p>
          </div>
          <dl className="divide-y rounded-lg border text-sm" style={{ borderColor: 'var(--border-main)' }}>
            {rows.filter(([, v]) => v).map(([label, value]) => (
              <div key={label} className="flex gap-3 px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
                <dt className="w-44 shrink-0" style={{ color: 'var(--text-muted)' }}>{label}</dt>
                <dd className="min-w-0 break-words font-medium" style={{ color: 'var(--text-primary)' }}>{value}</dd>
              </div>
            ))}
          </dl>
          {waiting.canDecide && waiting.approvalId ? (
            <div className="flex justify-end gap-2">
              <Button variant="danger" disabled={deciding} onClick={() => void decide(waiting, 'Rejected')}>Reject</Button>
              <Button variant="primary" loading={deciding} onClick={() => void decide(waiting, 'Approved')}>Approve</Button>
            </div>
          ) : (
            <Alert tone="info">
              You can&apos;t approve this one yourself. It is waiting in{' '}
              <Link href="/approvals/recruitment/final-selection" className="font-medium underline">Approvals &gt; Final Selection Approval</Link>.
            </Alert>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl space-y-4">
      <div className="card space-y-4 p-5">
        <div>
          <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>{direct ? 'Final Selection' : 'Propose Final Selection'}</h2>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{direct ? 'No approval needed. The offer letter can be generated straight after saving.' : 'Goes to the approver. The offer letter can be generated once it is approved.'}</p>
        </div>
        {eligibility && (
          <div className="rounded-lg border p-3 text-sm space-y-1" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
            <p><span style={{ color: 'var(--text-muted)' }}>Interview score: </span>{eligibility.interviewScore != null ? `${eligibility.interviewScore.toFixed(1)}%` : '—'}</p>
            <p>
              <span style={{ color: 'var(--text-muted)' }}>Documents: </span>
              {eligibility.documents.ok ? `All ${eligibility.documents.requiredCount} document${eligibility.documents.requiredCount === 1 ? '' : 's'} due before the offer verified` : 'Incomplete'}
            </p>
            {!eligibility.ok && (
              <ul className="list-disc pl-5 text-xs" style={{ color: 'var(--color-danger)' }}>
                {eligibility.problems.map((p) => <li key={p}>{p}</li>)}
              </ul>
            )}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Proposed Salary (CTC) *</label>
            <input type="number" step="any" className={inputClass} style={inputStyle} value={form.proposedSalary} onChange={(e) => setForm({ ...form, proposedSalary: e.target.value })} placeholder="Annual CTC" />
          </div>
          <div>
            <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Joining Date *</label>
            <DateInput className={inputClass} style={inputStyle} value={form.joiningDate} onChange={(e) => setForm({ ...form, joiningDate: e.target.value })} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Employee Type *</label>
            <SearchableSelect value={form.employmentType} options={employeeTypes} onChange={(v) => setForm({ ...form, employmentType: String(v) })} placeholder="Select employee type" />
          </div>
          <div>
            <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Reporting Manager</label>
            <SearchableSelect value={form.reportingManagerId} options={managerOptions} onChange={(v) => setForm({ ...form, reportingManagerId: String(v) })} placeholder="Select manager" />
          </div>
        </div>
        <div>
          <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Location</label>
          <SearchableSelect value={form.unitId} options={unitOptions} onChange={(v) => setForm({ ...form, unitId: String(v) })} placeholder="Select unit" />
        </div>
        <div>
          <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Remarks</label>
          <textarea className={inputClass} style={inputStyle} rows={2} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />
        </div>
        <div className="flex justify-end">
          <button onClick={submit} disabled={!can.work || submitting || (eligibility !== null && !eligibility.ok)} className="rounded-lg px-6 py-2 text-sm font-medium text-white" style={{ backgroundColor: 'var(--primary)', opacity: !can.work || submitting || (eligibility !== null && !eligibility.ok) ? 0.6 : 1 }}>
            {submitting ? 'Saving...' : direct ? 'Save Selection' : 'Propose Selection'}
          </button>
        </div>
      </div>
    </div>
  );
}
