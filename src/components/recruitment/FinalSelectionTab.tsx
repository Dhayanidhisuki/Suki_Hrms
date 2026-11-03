/**
 * Final Selection tab — propose salary, joining date, employment type (BRD §5.14).
 * Routes through Recruitment Approval Matrix.
 */

'use client';

import { useEffect, useState } from 'react';
import { useToast } from '@/components/ui';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { useCandidateIdParam, useCandidateOptions } from './useCandidateOptions';
import { empId } from '@/lib/employeeId';
import DateInput from '@/components/ui/DateInput';

interface ManagerOption { id: number; firstName: string; lastName: string; employeeCode: string; oldEmployeeCode: string | null; }
interface SiteOption { id: number; name: string; }
interface Eligibility {
  ok: boolean;
  problems: string[];
  interviewScore: number | null;
  documents: { ok: boolean; missing: string[]; notVerified: string[]; requiredCount: number };
}

const inputClass = 'w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]';
const inputStyle = { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' } as const;
const labelClass = 'block text-sm font-medium mb-1';

export default function FinalSelectionTab() {
  const toast = useToast();
  // Preselected when the pipeline grid hands off with ?candidateId=.
  const preselect = useCandidateIdParam();
  const { options: candidateOptions } = useCandidateOptions(preselect);
  const [managers, setManagers] = useState<ManagerOption[]>([]);
  const [form, setForm] = useState({
    candidateId: preselect, proposedSalary: '', joiningDate: '', employmentType: 'Full-time',
    reportingManagerId: '', locationId: '', remarks: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [sites, setSites] = useState<SiteOption[]>([]);
  const [eligibility, setEligibility] = useState<Eligibility | null>(null);

  // Interviews passed + documents verified — checked on the server; shown here before proposing.
  useEffect(() => {
    if (!form.candidateId) { setEligibility(null); return; }
    let alive = true;
    fetch(`/api/recruitment/final-selections?check=1&candidateId=${form.candidateId}&employmentType=${encodeURIComponent(form.employmentType)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive) setEligibility(j); })
      .catch(() => { if (alive) setEligibility(null); });
    return () => { alive = false; };
  }, [form.candidateId, form.employmentType]);

  useEffect(() => {
    fetch('/api/masters/sites?limit=500').then((r) => (r.ok ? r.json() : { data: [] })).then((j) => setSites(j?.data ?? []));
  }, []);

  useEffect(() => {
    fetch('/api/employees?limit=100')
      .then((r) => r.json())
      .then((emps) => setManagers(emps?.data ?? []));
  }, []);

  const siteOptions = sites.map((x) => ({ label: x.name, value: x.id }));
  const managerOptions = managers.map((e) => ({ label: `${empId(e)} — ${e.firstName} ${e.lastName}`, value: e.id }));

  const submit = async () => {
    if (!form.candidateId || !form.proposedSalary || !form.joiningDate) {
      toast.error('Candidate, salary, and joining date are required');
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
      if (form.locationId) payload.locationId = Number(form.locationId);
      if (form.remarks) payload.remarks = form.remarks;

      const res = await fetch('/api/recruitment/final-selections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed to propose');
      toast.success(`Final selection proposed — ${json.offerNo}. Sent for approval (${json.approval?.steps ?? 1} level${json.approval?.steps === 1 ? '' : 's'}${json.approval?.usedFallback ? '; no Approval Matrix rule matched, so one general approval is needed' : ''}).`);
      setForm({ candidateId: '', proposedSalary: '', joiningDate: '', employmentType: 'Full-time', reportingManagerId: '', locationId: '', remarks: '' });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to propose');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-4">
      <div className="card space-y-4 p-5">
        <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>Final Selection Proposal</h2>
        <div>
          <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Candidate *</label>
          <SearchableSelect value={form.candidateId} options={candidateOptions} onChange={(v) => setForm({ ...form, candidateId: String(v) })} placeholder="Search candidate..." />
        </div>
        {eligibility && (
          <div className="rounded-lg border p-3 text-sm space-y-1" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
            <p><span style={{ color: 'var(--text-muted)' }}>Interview score: </span>{eligibility.interviewScore != null ? `${eligibility.interviewScore.toFixed(1)}%` : '—'}</p>
            <p>
              <span style={{ color: 'var(--text-muted)' }}>Document verification: </span>
              {eligibility.documents.ok ? `All ${eligibility.documents.requiredCount} mandatory document${eligibility.documents.requiredCount === 1 ? '' : 's'} verified` : 'Incomplete'}
            </p>
            {!eligibility.ok && (
              <ul className="list-disc pl-5 text-xs" style={{ color: 'var(--color-danger-text)' }}>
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
            <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Employment Type *</label>
            <select className={inputClass} style={inputStyle} value={form.employmentType} onChange={(e) => setForm({ ...form, employmentType: e.target.value })}>
              <option value="Full-time">Full-time</option>
              <option value="Part-time">Part-time</option>
              <option value="Contract">Contract</option>
              <option value="Internship">Internship</option>
            </select>
          </div>
          <div>
            <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Reporting Manager</label>
            <SearchableSelect value={form.reportingManagerId} options={managerOptions} onChange={(v) => setForm({ ...form, reportingManagerId: String(v) })} placeholder="Select manager" />
          </div>
        </div>
        <div>
          <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Location</label>
          <SearchableSelect value={form.locationId} options={siteOptions} onChange={(v) => setForm({ ...form, locationId: String(v) })} placeholder="Plant / location" />
        </div>
        <div>
          <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Remarks</label>
          <textarea className={inputClass} style={inputStyle} rows={2} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />
        </div>
        <div className="flex justify-end">
          <button onClick={submit} disabled={submitting || (eligibility !== null && !eligibility.ok)} className="rounded-lg px-6 py-2 text-sm font-medium text-white" style={{ backgroundColor: 'var(--primary)', opacity: submitting || (eligibility !== null && !eligibility.ok) ? 0.6 : 1 }}>
            {submitting ? 'Proposing...' : 'Propose Selection'}
          </button>
        </div>
      </div>
    </div>
  );
}
