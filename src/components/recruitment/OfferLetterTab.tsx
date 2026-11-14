/**
 * Offer Letter tab — generate from template, track status (BRD §5.15).
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, ConfirmDialog, DataTable, OverlayModal, SearchableSelect, StatusBadge, StatusFilterTabs, useConfirm, useToast, type BadgeTone, type Column } from '@/components/ui';
import CandidateSalaryPanel from './CandidateSalaryPanel';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { useCandidateIdParam } from './useCandidateOptions';
import CandidateChooser from './CandidateChooser';
import { useEmployeeTypes } from './useEmployeeTypes';
import LetterPdfActions from './LetterPdfActions';
import ActionChip from './ActionChip';
import DateInput from '@/components/ui/DateInput';

const OFFER_BADGE_TONES: Record<string, BadgeTone> = {
  Draft: 'info', 'Pending Offer': 'warning', Generated: 'info', Sent: 'warning',
  Accepted: 'success', Rejected: 'danger', Expired: 'danger', Closed: 'neutral', Negotiating: 'warning',
};

interface TemplateOption { id: number; templateName: string; }

interface OfferRow {
  id: number;
  offerNo: string;
  version?: number;
  status: string;
  /** Download link of the rendered letter in the Document Module; null until generated. */
  generatedPdfUrl: string | null;
  proposedSalary: number;
  joiningDate: string | null;
  employmentType: string | null;
  candidate: { id: number; firstName: string; lastName: string; department?: { name: string } | null; designation?: { name: string } | null };
  offerTemplate: { id: number; templateName: string } | null;
  sentAt: string | null;
  acceptedAt: string | null;
  createdAt: string;
}

// OfferLetter.status — 'Pending Offer' is set by final selection before the letter is generated.
const OFFER_STATUSES = ['Draft', 'Pending Offer', 'Generated', 'Sent', 'Negotiating', 'Accepted', 'Rejected', 'Expired', 'Closed'];
const OFFER_TONES = { Draft: 'neutral', 'Pending Offer': 'warning', Generated: 'default', Sent: 'warning', Negotiating: 'warning', Accepted: 'success', Rejected: 'danger', Expired: 'danger', Closed: 'neutral' } as const;
const getOfferStatus = (o: OfferRow) => o.status;
const OFFER_FILTERS: FilterDef<OfferRow>[] = [
  { key: 'month', label: 'Months', get: (o) => monthKey(o.createdAt), format: formatMonthKey, sort: 'desc' },
  { key: 'department', label: 'Departments', get: (o) => o.candidate?.department?.name },
  { key: 'designation', label: 'Designations', get: (o) => o.candidate?.designation?.name },
  { key: 'employmentType', label: 'Employment Types', get: (o) => o.employmentType },
];

const inputClass = 'w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]';
const inputStyle = { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' } as const;
const labelClass = 'block text-sm font-medium mb-1';

export default function OfferLetterTab() {
  const toast = useToast();
  const { confirm } = useConfirm();
  const [offers, setOffers] = useState<OfferRow[]>([]);
  const tabs = useStatusTabs(offers, getOfferStatus, { statuses: OFFER_STATUSES, tones: OFFER_TONES });
  const f = useTableFilters(tabs.filtered, OFFER_FILTERS);
  const [loading, setLoading] = useState(true);
  // Hand-off from the pipeline grid: ?candidateId= opens the generate form
  // with the candidate preselected — unless they already have an offer, in
  // which case the list (which shows its status) is what HR came for.
  const preselect = useCandidateIdParam();
  const employeeTypes = useEmployeeTypes();
  const [templates, setTemplates] = useState<TemplateOption[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState({
    candidateId: preselect, offerTemplateId: '', proposedSalary: '', joiningDate: '',
    employmentType: '', probationMonths: '6', remarks: '',
  });
  const [submitting, setSubmitting] = useState(false);
  // The offer goes out at the applicant's own (negotiated) draft CTC — show it in the form.
  useEffect(() => {
    if (!form.candidateId) return;
    let alive = true;
    fetch(`/api/recruitment/candidates/${form.candidateId}/salary`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { totals?: { annualCtc: number } | null } | null) => {
        const ctc = j?.totals?.annualCtc;
        if (alive && ctc) setForm((f) => ({ ...f, proposedSalary: String(ctc) }));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [form.candidateId]);
  const [pdfBusy, setPdfBusy] = useState<number | null>(null);
  // Send failed because the email could not go out — offer to record it as sent by hand.
  const [manualSend, setManualSend] = useState<{ id: number; reason: string } | null>(null);
  const [sendingId, setSendingId] = useState<number | null>(null);
  // Salary negotiation after release: the applicant's draft salary + Re-offer.
  const [negotiating, setNegotiating] = useState<OfferRow | null>(null);
  const [reoffering, setReoffering] = useState(false);

  const fetchOffers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/recruitment/offer-letters?limit=50');
      const json = await res.json();
      const list: OfferRow[] = json.data ?? [];
      setOffers(list);
      return list;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to fetch');
      return [];
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchOffers().then((list) => {
      if (preselect && !list.some((o) => String(o.candidate?.id) === preselect)) setFormOpen(true);
    });
    fetch('/api/masters/offer-templates?limit=50')
      .then((r) => r.json())
      .then((tpls) => setTemplates(tpls?.data ?? []));
  }, [fetchOffers, preselect]);

  const templateOptions = templates.map((t) => ({ label: t.templateName, value: t.id }));

  const submit = async () => {
    if (!form.candidateId || !form.proposedSalary || !form.joiningDate || !form.employmentType) {
      toast.error('Candidate, salary, joining date and employee type are required');
      return;
    }
    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        candidateId: Number(form.candidateId),
        proposedSalary: Number(form.proposedSalary),
        joiningDate: form.joiningDate,
        employmentType: form.employmentType,
        probationMonths: Number(form.probationMonths),
      };
      if (form.offerTemplateId) payload.offerTemplateId = Number(form.offerTemplateId);
      if (form.remarks) payload.remarks = form.remarks;

      const res = await fetch('/api/recruitment/offer-letters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed to generate');
      setFormOpen(false);
      setForm({ candidateId: '', offerTemplateId: '', proposedSalary: '', joiningDate: '', employmentType: '', probationMonths: '6', remarks: '' });
      if (json.pdfError) {
        toast.error(`Offer ${json.offerNo} generated, but the PDF failed: ${json.pdfError}. Use “Generate PDF” on the row to retry.`);
      } else {
        toast.success(`Offer ${json.offerNo} generated — PDF filed against the candidate.`);
      }
      fetchOffers();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to generate');
    } finally {
      setSubmitting(false);
    }
  };

  /** Render (or re-render) the letter PDF from the OFFER_LETTER document template. */
  const generatePdf = async (id: number) => {
    setPdfBusy(id);
    try {
      const res = await fetch(`/api/recruitment/offer-letters/${id}/pdf`, { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'PDF generation failed');
      toast.success(`PDF ready — ${json.referenceNo}`);
      await fetchOffers();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'PDF generation failed');
    } finally {
      setPdfBusy(null);
    }
  };

  const updateStatus = async (id: number, status: string) => {
    try {
      const res = await fetch(`/api/recruitment/offer-letters/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'Failed to update');
      fetchOffers();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to update');
    }
  };

  const reoffer = async (row: OfferRow) => {
    setReoffering(true);
    try {
      const res = await fetch(`/api/recruitment/offer-letters/${row.id}/reoffer`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not re-offer');
      toast.success(
        json.status === 'Draft'
          ? `Re-offer v${json.version} (${json.offerNo}) sent for approval — generate it once approved.`
          : `Re-offer v${json.version} (${json.offerNo}) ready — generate and send it.`
      );
      setNegotiating(null);
      await fetchOffers();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not re-offer');
    } finally {
      setReoffering(false);
    }
  };

  // Emails the letter (PDF attached); the offer becomes Sent only if the email went out.
  const sendOffer = async (id: number, skipEmail = false) => {
    setSendingId(id);
    try {
      const res = await fetch(`/api/recruitment/offer-letters/${id}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skipEmail }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json.canSkipEmail) setManualSend({ id, reason: json.error ?? 'The email could not be sent.' });
        else toast.error(json.error ?? 'Could not send the offer');
        return;
      }
      toast.success(json.message ?? 'Offer sent');
      await fetchOffers();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not send the offer');
    } finally {
      setSendingId(null);
    }
  };

  const handleDelete = async (row: OfferRow) => {
    if (row.status !== 'Draft') {
      toast.info(`Cannot delete ${row.status} offers`);
      return;
    }
    if (!(await confirm({ title: 'Delete offer?', message: `${row.offerNo} will be removed.`, confirmLabel: 'Delete', tone: 'danger' }))) return;
    try {
      const res = await fetch(`/api/recruitment/offer-letters/${row.id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Failed to delete');
      toast.success('Offer deleted');
      await fetchOffers();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to delete');
    }
  };

  const columns: Column<OfferRow>[] = [
    { key: 'offerNo', label: 'Offer No', className: 'font-medium', render: (row) => <>{row.offerNo}{row.version && row.version > 1 ? <span className="ml-1 text-xs" style={{ color: 'var(--text-muted)' }}>v{row.version}</span> : null}</> },
    { key: 'candidate', label: 'Candidate', render: (row) => `${row.candidate?.firstName} ${row.candidate?.lastName}` },
    {
      key: 'status', label: 'Status',
      render: (row) => <StatusBadge tone={OFFER_BADGE_TONES[row.status] ?? 'neutral'} dot>{row.status}</StatusBadge>,
    },
    {
      key: 'nextStep', label: 'Next Step',
      render: (row) => (
        <div className="flex items-center gap-1 whitespace-nowrap">
          {row.status === 'Generated' && (
            <ActionChip tone="warning" disabled={sendingId === row.id} onClick={() => void sendOffer(row.id)}>{sendingId === row.id ? 'Sending…' : 'Send Email'}</ActionChip>
          )}
          {row.status === 'Sent' && (
            <>
              <ActionChip tone="success" onClick={() => void updateStatus(row.id, 'Accepted')}>Accept</ActionChip>
              <ActionChip tone="warning" onClick={() => void updateStatus(row.id, 'Negotiating')}>Negotiating</ActionChip>
              <ActionChip tone="danger" onClick={() => void updateStatus(row.id, 'Rejected')}>Reject</ActionChip>
            </>
          )}
          {(row.status === 'Negotiating' || row.status === 'Rejected' || row.status === 'Expired') && (
            <ActionChip tone="warning" onClick={() => setNegotiating(row)}>Salary &amp; Re-offer</ActionChip>
          )}
          {!['Generated', 'Sent', 'Negotiating', 'Rejected', 'Expired'].includes(row.status) && <span style={{ color: 'var(--text-muted)' }}>—</span>}
        </div>
      ),
    },
    { key: 'proposedSalary', label: 'Salary', render: (row) => row.proposedSalary ? Number(row.proposedSalary).toLocaleString() : '—' },
    { key: 'employmentType', label: 'Type', render: (row) => row.employmentType ?? '—' },
    { key: 'joiningDate', label: 'Joining', render: (row) => row.joiningDate ? new Date(row.joiningDate).toLocaleDateString() : '—' },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>Offer Letters</h2>
        <button onClick={() => setFormOpen(true)} className="rounded-lg px-4 py-2 text-sm font-medium text-white" style={{ backgroundColor: 'var(--primary)' }}>+ Generate Offer</button>
      </div>

      <StatusFilterTabs tabs={tabs} className="mb-0" />
      <div className="flex flex-wrap items-center gap-2">{f.controls}</div>

      <DataTable
        columns={columns}
        data={f.filtered}
        loading={loading}
        emptyMessage={tabs.value ? `No ${tabs.value} offer letters.` : undefined}
        onDelete={handleDelete}
        renderRowActions={(row) => (
          <div className="flex items-center gap-1">
            <LetterPdfActions
              pdfUrl={row.generatedPdfUrl}
              title={`Offer Letter ${row.offerNo}`}
              onGenerate={() => generatePdf(row.id)}
              generating={pdfBusy === row.id}
              canGenerate={row.status !== 'Draft' && row.status !== 'Pending Offer'}
            />
          </div>
        )}
      />

      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.4)' }} onClick={() => setFormOpen(false)}>
          <div className="w-full max-w-lg rounded-xl shadow-2xl max-h-[90vh] overflow-y-auto" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-main)' }} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b" style={{ borderColor: 'var(--border-main)' }}>
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>Generate Offer Letter</h2>
              <button onClick={() => setFormOpen(false)} className="text-lg" style={{ color: 'var(--text-muted)' }}>×</button>
            </div>
            <div className="space-y-4 p-5">
              <div>
                <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Candidate *</label>
                <CandidateChooser value={form.candidateId} onChange={(id) => setForm({ ...form, candidateId: id })} />
              </div>
              {form.candidateId && <>
              <div>
                <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Offer Template</label>
                <SearchableSelect value={form.offerTemplateId} options={templateOptions} onChange={(v) => setForm({ ...form, offerTemplateId: String(v) })} placeholder="Select template (optional)" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Proposed Salary (CTC) *</label>
                  <input type="number" step="any" className={inputClass} style={inputStyle} value={form.proposedSalary} onChange={(e) => setForm({ ...form, proposedSalary: e.target.value })} />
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
                  <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Probation (months)</label>
                  <input type="number" step="any" className={inputClass} style={inputStyle} value={form.probationMonths} onChange={(e) => setForm({ ...form, probationMonths: e.target.value })} />
                </div>
              </div>
              <div>
                <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Remarks</label>
                <textarea className={inputClass} style={inputStyle} rows={2} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />
              </div>
              </>}
            </div>
            <div className="flex justify-end gap-2 px-5 py-4 border-t" style={{ borderColor: 'var(--border-main)' }}>
              <button onClick={() => setFormOpen(false)} className="rounded-lg border px-4 py-2 text-sm" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>Cancel</button>
              <button onClick={submit} disabled={submitting} className="rounded-lg px-4 py-2 text-sm font-medium text-white" style={{ backgroundColor: 'var(--primary)', opacity: submitting ? 0.6 : 1 }}>
                {submitting ? 'Generating...' : 'Generate'}
              </button>
            </div>
          </div>
        </div>
      )}
      {negotiating && (
        <OverlayModal
          open
          size="xl"
          title={`Negotiation — ${negotiating.candidate.firstName} ${negotiating.candidate.lastName} (${negotiating.offerNo})`}
          onClose={() => setNegotiating(null)}
          footer={
            <div className="flex w-full items-center justify-between gap-2">
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Change the salary as agreed, then Re-offer: a new version goes for approval (or straight to Generate when the Offer flow is blocked).
              </span>
              <div className="flex gap-2">
                <Button type="button" onClick={() => setNegotiating(null)}>Close</Button>
                <Button type="button" variant="primary" loading={reoffering} onClick={() => void reoffer(negotiating)}>Re-offer</Button>
              </div>
            </div>
          }
        >
          <div className="pb-2">
            <CandidateSalaryPanel candidateId={negotiating.candidate.id} />
          </div>
        </OverlayModal>
      )}
      <ConfirmDialog
        title="Offer email not sent"
        message={`${manualSend?.reason ?? ''} Record the offer as sent anyway (for example if you handed it over yourself)?`}
        confirmLabel="Record as sent"
        isOpen={manualSend !== null}
        onConfirm={async () => { if (manualSend) await sendOffer(manualSend.id, true); setManualSend(null); }}
        onClose={() => setManualSend(null)}
      />
    </div>
  );
}
