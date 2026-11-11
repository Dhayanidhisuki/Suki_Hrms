/**
 * Joining Letter tab — the appointment order, issued after the offer is accepted and
 * the documents due before it are verified (BRD §6.1). A required step before joining.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { DataTable, SearchableSelect, StatusBadge, StatusFilterTabs, useConfirm, useToast, type Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { useCandidateIdParam } from './useCandidateOptions';
import CandidateChooser from './CandidateChooser';
import LetterPdfActions from './LetterPdfActions';
import ActionChip from './ActionChip';
import { useRecruitmentAccess } from './useRecruitmentAccess';

interface OfferOption { id: number; offerNo: string; status?: string; candidate: { id?: number; firstName: string; lastName: string } }

interface ApptTemplateOption { id: number; templateName: string; isActive?: boolean }

interface ApptRow {
  id: number;
  apptNo: string;
  status: string;
  /** Download link of the rendered order in the Document Module; null until generated. */
  generatedPdfUrl: string | null;
  candidate: { id: number; firstName: string; lastName: string; department?: { name: string } | null; designation?: { name: string } | null };
  offerLetter: { id: number; offerNo: string } | null;
  sentAt: string | null;
  acceptedAt: string | null;
  declinedAt: string | null;
  createdAt: string;
}

// AppointmentOrder.status lifecycle.
const APPT_STATUSES = ['Draft', 'Sent', 'Accepted', 'Declined', 'Expired', 'Closed'];
const APPT_TONES = { Draft: 'neutral', Sent: 'warning', Accepted: 'success', Declined: 'danger', Expired: 'danger', Closed: 'neutral' } as const;
const getApptStatus = (a: ApptRow) => a.status;
const APPT_FILTERS: FilterDef<ApptRow>[] = [
  { key: 'month', label: 'Months', get: (a) => monthKey(a.createdAt), format: formatMonthKey, sort: 'desc' },
  { key: 'department', label: 'Departments', get: (a) => a.candidate?.department?.name },
  { key: 'designation', label: 'Designations', get: (a) => a.candidate?.designation?.name },
];

export default function AppointmentTab() {
  const toast = useToast();
  const { confirm } = useConfirm();
  const { can } = useRecruitmentAccess();
  const [records, setRecords] = useState<ApptRow[]>([]);
  const tabs = useStatusTabs(records, getApptStatus, { statuses: APPT_STATUSES, tones: APPT_TONES });
  const f = useTableFilters(tabs.filtered, APPT_FILTERS);
  const [loading, setLoading] = useState(true);
  // Hand-off from the pipeline grid: ?candidateId= opens the form with the
  // candidate (and their accepted offer, when there is one) preselected.
  const preselect = useCandidateIdParam();
  const [offers, setOffers] = useState<OfferOption[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  useEffect(() => { if (preselect) setFormOpen(true); }, [preselect]);
  const [form, setForm] = useState({ candidateId: preselect, offerLetterId: '', appointmentTemplateId: '' });
  const [templates, setTemplates] = useState<ApptTemplateOption[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [pdfBusy, setPdfBusy] = useState<number | null>(null);
  const [statusBusy, setStatusBusy] = useState<number | null>(null);

  const fetchRecords = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/recruitment/appointment-orders?limit=50');
      const json = await res.json();
      setRecords(json.data ?? []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to fetch');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchRecords();
    fetch('/api/masters/appointment-templates?limit=50')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setTemplates(((j?.data ?? []) as ApptTemplateOption[]).filter((t) => t.isActive !== false)))
      .catch(() => setTemplates([]));
    fetch('/api/recruitment/offer-letters?limit=50')
      .then((r) => r.json())
      .then((j) => {
        const list: OfferOption[] = j.data ?? [];
        setOffers(list);
        if (preselect) {
          const mine = list.filter((o) => String(o.candidate?.id) === preselect);
          const pick = mine.find((o) => o.status === 'Accepted') ?? mine[0];
          if (pick) setForm((f) => (f.offerLetterId ? f : { ...f, offerLetterId: String(pick.id) }));
        }
      });
  }, [fetchRecords, preselect]);

  // Only the chosen candidate's accepted offers — the order follows an accepted offer.
  const offerOptions = offers.filter((o) => o.candidate && (!form.candidateId || String(o.candidate.id) === form.candidateId) && (o.status === 'Accepted' || o.status === 'Closed')).map((o) => ({ label: `${o.offerNo} — ${o.candidate.firstName} ${o.candidate.lastName}`, value: o.id }));

  const submit = async () => {
    if (!form.candidateId) { toast.error('Candidate is required'); return; }
    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = { candidateId: Number(form.candidateId) };
      if (form.offerLetterId) payload.offerLetterId = Number(form.offerLetterId);
      if (form.appointmentTemplateId) payload.appointmentTemplateId = Number(form.appointmentTemplateId);
      const res = await fetch('/api/recruitment/appointment-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed to generate');
      setFormOpen(false);
      setForm({ candidateId: '', offerLetterId: '', appointmentTemplateId: '' });
      if (json.pdfError) {
        toast.error(`Joining letter ${json.apptNo} created, but the PDF failed: ${json.pdfError}. Use “Generate PDF” on the row to retry.`);
      } else {
        toast.success(`Joining letter ${json.apptNo} created — PDF filed against the candidate.`);
      }
      fetchRecords();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to generate');
    } finally {
      setSubmitting(false);
    }
  };

  /** Render (or re-render) the order PDF from the APPOINTMENT_LETTER document template. */
  const generatePdf = async (id: number) => {
    setPdfBusy(id);
    try {
      const res = await fetch(`/api/recruitment/appointment-orders/${id}/pdf`, { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'PDF generation failed');
      toast.success(`PDF ready — ${json.referenceNo}`);
      await fetchRecords();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'PDF generation failed');
    } finally {
      setPdfBusy(null);
    }
  };

  // Send emails the order (PDF attached); it becomes Sent only if the email went out.
  const updateStatus = async (id: number, status: string, skipEmail = false) => {
    setStatusBusy(id);
    try {
      const res = await fetch(`/api/recruitment/appointment-orders/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, ...(skipEmail ? { skipEmail: true } : {}) }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json.canSkipEmail) {
          const proceed = await confirm({
            title: 'Joining letter email not sent',
            message: `${json.error ?? 'The email could not be sent.'} Record the letter as sent anyway (for example if you handed it over yourself)?`,
            confirmLabel: 'Record as sent',
          });
          if (proceed) await updateStatus(id, status, true);
        } else {
          toast.error(json.error ?? 'Failed to update');
        }
        return;
      }
      if (json.message) toast.success(json.message);
      await fetchRecords();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to update');
    } finally {
      setStatusBusy(null);
    }
  };

  const handleDelete = async (row: ApptRow) => {
    if (row.status !== 'Draft' && row.status !== 'Generated') {
      toast.info(`Cannot delete a ${row.status} joining letter`);
      return;
    }
    if (!(await confirm({ title: 'Delete this joining letter?', message: `${row.apptNo} will be removed.`, confirmLabel: 'Delete', tone: 'danger' }))) return;
    try {
      const res = await fetch(`/api/recruitment/appointment-orders/${row.id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Failed to delete');
      toast.success('Joining letter deleted');
      await fetchRecords();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to delete');
    }
  };

  const columns: Column<ApptRow>[] = [
    { key: 'apptNo', label: 'Letter No', className: 'font-medium' },
    { key: 'candidate', label: 'Candidate', render: (row) => `${row.candidate?.firstName} ${row.candidate?.lastName}` },
    {
      key: 'status', label: 'Status',
      render: (row) => <StatusBadge tone={APPT_TONES[row.status as keyof typeof APPT_TONES] ?? (row.status === 'Generated' ? 'info' : 'neutral')} dot>{row.status}</StatusBadge>,
    },
    {
      key: 'nextStep', label: 'Next Step',
      render: (row) => (
        <div className="flex items-center gap-1 whitespace-nowrap">
          {can.work && (row.status === 'Draft' || row.status === 'Generated') && (
            <ActionChip tone="warning" disabled={statusBusy === row.id} onClick={() => void updateStatus(row.id, 'Sent')}>
              {statusBusy === row.id ? 'Sending…' : 'Send'}
            </ActionChip>
          )}
          {can.work && row.status === 'Sent' && (
            <>
              <ActionChip tone="success" disabled={statusBusy === row.id} onClick={() => void updateStatus(row.id, 'Accepted')}>Accept</ActionChip>
              <ActionChip tone="danger" disabled={statusBusy === row.id} onClick={() => void updateStatus(row.id, 'Declined')}>Decline</ActionChip>
            </>
          )}
          {!(can.work && ['Draft', 'Generated', 'Sent'].includes(row.status)) && <span style={{ color: 'var(--text-muted)' }}>—</span>}
        </div>
      ),
    },
    { key: 'offerLetter', label: 'Offer', render: (row) => row.offerLetter?.offerNo ?? '—' },
    { key: 'createdAt', label: 'Created', render: (row) => new Date(row.createdAt).toLocaleDateString() },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Issued after the offer is accepted and the documents due before the joining letter are verified.</p>
        {can.work && <button onClick={() => setFormOpen(true)} className="rounded-lg px-4 py-2 text-sm font-medium text-white" style={{ backgroundColor: 'var(--primary)' }}>+ Issue Joining Letter</button>}
      </div>

      <StatusFilterTabs tabs={tabs} className="mb-0" />
      <div className="flex flex-wrap items-center gap-2">{f.controls}</div>

      <DataTable
        columns={columns}
        data={f.filtered}
        loading={loading}
        emptyMessage={tabs.value ? `No ${tabs.value} joining letters.` : 'No joining letters yet.'}
        onDelete={handleDelete}
        renderRowActions={(row) => (
          <div className="flex items-center gap-1">
            <LetterPdfActions
              pdfUrl={row.generatedPdfUrl}
              title={`Joining Letter ${row.apptNo}`}
              onGenerate={() => generatePdf(row.id)}
              generating={pdfBusy === row.id}
            />
          </div>
        )}
      />

      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.4)' }} onClick={() => setFormOpen(false)}>
          <div className="w-full max-w-md rounded-xl shadow-2xl" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-main)' }} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b" style={{ borderColor: 'var(--border-main)' }}>
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>Issue Joining Letter</h2>
              <button onClick={() => setFormOpen(false)} className="text-lg" style={{ color: 'var(--text-muted)' }}>×</button>
            </div>
            <div className="space-y-4 p-5">
              <div>
                <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text-primary)' }}>Candidate *</label>
                <CandidateChooser value={form.candidateId} onChange={(id) => setForm((f) => ({ ...f, candidateId: id, offerLetterId: '' }))} />
              </div>
              {form.candidateId && (
                <div>
                  <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text-primary)' }}>Linked Offer Letter</label>
                  <SearchableSelect value={form.offerLetterId} options={offerOptions} onChange={(v) => setForm({ ...form, offerLetterId: String(v) })} placeholder="Select offer (optional)" />
                </div>
              )}
              {templates.length > 0 && (
                <div>
                  <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text-primary)' }}>Appointment Template</label>
                  <SearchableSelect
                    value={form.appointmentTemplateId}
                    options={templates.map((t) => ({ label: t.templateName, value: t.id }))}
                    onChange={(v) => setForm({ ...form, appointmentTemplateId: v ? String(v) : '' })}
                    placeholder="Built-in letter text (optional)"
                  />
                  <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>The template&apos;s body becomes the letter text. Leave empty for the standard wording.</p>
                </div>
              )}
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
    </div>
  );
}
