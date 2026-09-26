/**
 * Employee Self Service — Comp-Off Requests. Self-service: employeeId is
 * resolved from the session by /api/workforce/comp-off-request, never sent
 * by the client; the GET scopes itself to the caller unless they hold an
 * HR grant.
 *
 * Comp-off is EARNED by working a weekly off or holiday and having that
 * day's OT approved — the API rejects a claim whose worked date fails
 * either test. This page only claims a day already earned; it cannot
 * create the entitlement.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { Alert, Button, DataTable, OverlayModal, PageHeader, StatusBadge, statusTone, useToast, type Column } from '@/components/ui';

interface CompOffRow {
  id: number;
  workedDate: string;
  requestedDate: string;
  reason: string | null;
  status: string;
  rejectionReason: string | null;
  createdAt: string;
}

const STATUS_LABEL: Record<string, string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
};

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { timeZone: 'UTC' });

export default function EssCompOffPage() {
  const [records, setRecords] = useState<CompOffRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const toast = useToast();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/workforce/comp-off-request');
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Failed to fetch');
      const json: { data: CompOffRow[] } = await res.json();
      setRecords(json.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const handleSubmit = async (form: { workedDate: string; requestedDate: string; reason: string }) => {
    const res = await fetch('/api/workforce/comp-off-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workedDate: form.workedDate,
        requestedDate: form.requestedDate,
        reason: form.reason || undefined,
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error ?? 'Save failed');
    }
    await fetchData();
  };

  const columns: Column<CompOffRow>[] = [
    { key: 'workedDate', label: 'Worked On', render: (r) => fmtDate(r.workedDate) },
    { key: 'requestedDate', label: 'Comp-Off Date', render: (r) => fmtDate(r.requestedDate) },
    { key: 'reason', label: 'Reason', render: (r) => r.reason ?? '—' },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <StatusBadge tone={statusTone(r.status)}>{STATUS_LABEL[r.status] ?? r.status}</StatusBadge>
      ),
    },
    { key: 'rejectionReason', label: 'Rejection Reason', render: (r) => r.rejectionReason ?? '—' },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Self Service"
        title="Comp-Off Requests"
        description="Worked a weekly off or a holiday? Claim it back as a comp-off day, once that day's overtime is approved."
        actions={
          <Button variant="primary" onClick={() => setModalOpen(true)}>
            + Request Comp-Off
          </Button>
        }
      />

      <DataTable variant="card" columns={columns} data={records} loading={loading} emptyMessage="No comp-off requests yet." />

      <CompOffModal isOpen={modalOpen} onClose={() => setModalOpen(false)} onSubmit={handleSubmit} />
    </div>
  );
}

const EMPTY_FORM = { workedDate: '', requestedDate: '', reason: '' };

function CompOffModal({
  isOpen,
  onClose,
  onSubmit,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (form: typeof EMPTY_FORM) => Promise<void>;
}) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (isOpen) {
      setForm(EMPTY_FORM);
    }
  }, [isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.workedDate || !form.requestedDate) {
      toast.error('Both the worked date and the comp-off date are required.');
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    if (form.workedDate > today) {
      toast.error('The worked date cannot be in the future.');
      return;
    }
    if (form.requestedDate <= form.workedDate) {
      toast.error('The comp-off date must be after the day you worked.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit(form);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const labelClass = 'mb-1 block text-xs font-medium';

  return (
    <OverlayModal
      open={isOpen}
      onClose={onClose}
      title="Request Comp-Off"
      size="md"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="comp-off-request-form" variant="primary" loading={submitting}>
            Submit Request
          </Button>
        </div>
      }
    >
      <form id="comp-off-request-form" onSubmit={handleSubmit} className="space-y-4 pb-2">
        {/* The API rejects a worked date that was not a weekly off or holiday,
            or whose OT is not yet approved. Saying so up front avoids a
            round-trip that reads like a system error. */}
        <Alert tone="info">
          The day you worked must be a <strong>weekly off or holiday</strong>, and its <strong>overtime must already be approved</strong>.
          If OT approval is still pending, this request will be rejected — wait for it, then claim.
        </Alert>

        <div>
          <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>
            Date You Worked <span style={{ color: 'var(--color-danger)' }}>*</span>
          </label>
          <input
            type="date"
            value={form.workedDate}
            onChange={(e) => setForm({ ...form, workedDate: e.target.value })}
            required
            className="form-control"
          />
        </div>

        <div>
          <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>
            Comp-Off Date <span style={{ color: 'var(--color-danger)' }}>*</span>
          </label>
          <input
            type="date"
            value={form.requestedDate}
            onChange={(e) => setForm({ ...form, requestedDate: e.target.value })}
            required
            className="form-control"
          />
          <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>The day you want to take off instead.</p>
        </div>

        <div>
          <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>Reason</label>
          <textarea
            value={form.reason}
            onChange={(e) => setForm({ ...form, reason: e.target.value })}
            rows={3}
            className="form-control"
          />
        </div>
      </form>
    </OverlayModal>
  );
}
