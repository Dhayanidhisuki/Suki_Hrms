/**
 * Applicants > Screening Calls — who needs a call next, and what happened on each
 * call. "Proceed" clears the candidate for interview; "Rejected" and "Not
 * Interested" close them and ask for a reason; anything else keeps them in
 * screening for another call.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { PhoneCall } from 'lucide-react';
import { Alert, Button, Checkbox, DataTable, OverlayModal, StatusBadge, useToast, type Column } from '@/components/ui';
import DateInput from '@/components/ui/DateInput';
import type { CandidateFlow } from '@/lib/recruitment/flow';
import { hintStyle, inputClass, inputStyle, labelClass, labelStyle, localDate } from './formStyles';
import { useCandidateIdParam } from './useCandidateOptions';
import { useRecruitmentAccess } from './useRecruitmentAccess';

/** Stored value → the words HR sees. */
const OUTCOMES: { value: string; label: string; effect: string }[] = [
  { value: 'Proceed', label: 'Proceed to Interview', effect: 'Clears the candidate; the next step is scheduling an interview. An invitation email goes out.' },
  { value: 'Call Back', label: 'Call Back Later', effect: 'Stays in screening for another call. Use this for no answer or not reachable too.' },
  { value: 'Connected-Not Interested', label: 'Not Interested', effect: 'Closes the candidate as Withdrawn. A reason is required.' },
  { value: 'Rejected', label: 'Rejected', effect: 'Closes the candidate as Rejected and queues the rejection email. A reason is required.' },
];
const NEEDS_REASON = new Set(['Connected-Not Interested', 'Rejected']);

interface CandidateRow {
  id: number;
  applicationNo: string;
  fullName: string;
  mobile: string;
  email: string;
  experienceType: string | null;
  designation?: { name: string } | null;
  department?: { name: string } | null;
  flow: CandidateFlow | null;
}

const blank = () => ({
  callDate: localDate(), callTime: '', callOutcome: '', candidateInterested: false,
  expectedSalary: '', noticePeriod: '', availableJoiningDate: '', remarks: '', nextAction: '',
});

export default function CallInterviewTab() {
  const toast = useToast();
  const { can } = useRecruitmentAccess();
  const preselect = useCandidateIdParam();
  const [rows, setRows] = useState<CandidateRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [calling, setCalling] = useState<CandidateRow | null>(null);
  const [form, setForm] = useState(blank);
  const [submitting, setSubmitting] = useState(false);

  // Applied and Screening stages together are "still to be called".
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const base = new URLSearchParams({ flow: '1', limit: '100' });
      if (search) base.set('search', search);
      const [applied, screening] = await Promise.all(
        ['applied', 'screening'].map((stage) => fetch(`/api/recruitment/candidates?${base}&stage=${stage}`).then((r) => r.json())),
      );
      // A cleared candidate (Call Cleared) is in Screening but no longer needs a call.
      setRows([...(applied.data ?? []), ...(screening.data ?? [])].filter((c: CandidateRow) => c.flow?.action?.label === 'Log Screening Call'));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not load candidates');
    } finally {
      setLoading(false);
    }
  }, [search, toast]);

  useEffect(() => { void load(); }, [load]);

  const startCall = (row: CandidateRow) => {
    setForm(blank());
    setCalling(row);
  };

  // Hand-off from elsewhere: ?candidateId= opens the call form for that candidate.
  useEffect(() => {
    if (!preselect) return;
    let alive = true;
    fetch(`/api/recruitment/candidates/${preselect}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => { if (alive && c?.id) startCall({ ...c, flow: null }); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [preselect]);

  const submit = async () => {
    if (!calling) return;
    if (!form.callOutcome) { toast.error('Choose the call outcome'); return; }
    if (NEEDS_REASON.has(form.callOutcome) && !form.remarks.trim()) { toast.error('Add a reason in the remarks'); return; }
    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        candidateId: calling.id,
        callDate: form.callDate,
        callOutcome: form.callOutcome,
        candidateInterested: form.candidateInterested || form.callOutcome === 'Proceed' || form.callOutcome === 'Connected-Interested',
      };
      if (form.callTime) payload.callTime = form.callTime;
      if (form.expectedSalary) payload.expectedSalary = Number(form.expectedSalary);
      if (form.noticePeriod) payload.noticePeriod = form.noticePeriod;
      if (form.availableJoiningDate) payload.availableJoiningDate = form.availableJoiningDate;
      if (form.remarks.trim()) payload.remarks = form.remarks.trim();
      if (form.nextAction.trim()) payload.nextAction = form.nextAction.trim();

      const res = await fetch('/api/recruitment/call-interviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not log the call');
      toast.success(`Call logged for ${calling.fullName ?? `${json.candidate?.firstName} ${json.candidate?.lastName}`}`);
      setCalling(null);
      void load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not log the call');
    } finally {
      setSubmitting(false);
    }
  };

  const columns: Column<CandidateRow>[] = [
    { key: 'applicationNo', label: 'App No', className: 'font-medium whitespace-nowrap' },
    {
      key: 'fullName',
      label: 'Candidate',
      render: (r) => (
        <Link href={`/recruitment/applicants?tab=candidate-360&candidateId=${r.id}`} className="font-medium hover:underline" style={{ color: 'var(--text-primary)' }}>{r.fullName}</Link>
      ),
    },
    { key: 'mobile', label: 'Mobile', className: 'whitespace-nowrap' },
    { key: 'experienceType', label: 'Experience', render: (r) => (r.experienceType ? <StatusBadge tone={r.experienceType === 'Fresher' ? 'info' : 'accent'}>{r.experienceType}</StatusBadge> : '—') },
    { key: 'designation', label: 'Position', render: (r) => r.designation?.name ?? r.department?.name ?? '—' },
    { key: 'status', label: 'So Far', render: (r) => <span style={{ color: 'var(--text-muted)' }}>{r.flow?.statusText ?? '—'}</span> },
  ];

  const outcome = OUTCOMES.find((o) => o.value === form.callOutcome);

  return (
    <div className="space-y-4">
      <p className="text-sm" style={hintStyle}>Candidates still to be called. Once a call clears them, they move on to interview scheduling.</p>

      <DataTable
        columns={columns}
        data={rows}
        loading={loading}
        searchValue={search}
        searchPlaceholder="Search application no, name, mobile..."
        onSearchChange={setSearch}
        emptyMessage="Nobody is waiting for a screening call."
        renderRowActions={can.work ? (r) => (
          <Button variant="primary" size="xs" leftIcon={<PhoneCall size={13} />} onClick={() => startCall(r)}>Log Call</Button>
        ) : undefined}
      />

      <OverlayModal
        open={calling !== null}
        title="Log Screening Call"
        subtitle={calling ? `${calling.applicationNo} · ${calling.fullName ?? ''} · ${calling.mobile}` : undefined}
        onClose={() => setCalling(null)}
        size="lg"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCalling(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => void submit()} loading={submitting}>Log Call</Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className={labelClass} style={labelStyle} htmlFor="call-outcome">Outcome *</label>
              <select id="call-outcome" className={inputClass} style={inputStyle} value={form.callOutcome} onChange={(e) => setForm({ ...form, callOutcome: e.target.value })}>
                <option value="">Select...</option>
                {OUTCOMES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass} style={labelStyle}>Call Date *</label>
              <DateInput className={inputClass} style={inputStyle} value={form.callDate} onChange={(e) => setForm({ ...form, callDate: e.target.value })} />
            </div>
            <div>
              <label className={labelClass} style={labelStyle} htmlFor="call-time">Call Time</label>
              <input id="call-time" type="time" className={inputClass} style={inputStyle} value={form.callTime} onChange={(e) => setForm({ ...form, callTime: e.target.value })} />
            </div>
          </div>
          {outcome && <Alert tone={NEEDS_REASON.has(outcome.value) ? 'warning' : 'info'}>{outcome.effect}</Alert>}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className={labelClass} style={labelStyle} htmlFor="call-salary">Expected Salary</label>
              <input id="call-salary" type="number" min={0} step="any" className={inputClass} style={inputStyle} value={form.expectedSalary} onChange={(e) => setForm({ ...form, expectedSalary: e.target.value })} placeholder="Annual CTC" />
            </div>
            <div>
              <label className={labelClass} style={labelStyle} htmlFor="call-notice">Notice Period</label>
              <input id="call-notice" className={inputClass} style={inputStyle} value={form.noticePeriod} onChange={(e) => setForm({ ...form, noticePeriod: e.target.value })} placeholder="e.g. 30 days" />
            </div>
            <div>
              <label className={labelClass} style={labelStyle}>Can Join From</label>
              <DateInput className={inputClass} style={inputStyle} value={form.availableJoiningDate} onChange={(e) => setForm({ ...form, availableJoiningDate: e.target.value })} />
            </div>
          </div>
          <Checkbox checked={form.candidateInterested} onChange={(c) => setForm({ ...form, candidateInterested: c })} label="Candidate is interested" />
          <div>
            <label className={labelClass} style={labelStyle} htmlFor="call-remarks">Remarks{form.callOutcome && NEEDS_REASON.has(form.callOutcome) ? ' *' : ''}</label>
            <textarea id="call-remarks" className={inputClass} style={inputStyle} rows={2} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />
          </div>
        </div>
      </OverlayModal>
    </div>
  );
}
