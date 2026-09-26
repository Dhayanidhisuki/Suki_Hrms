/**
 * Employee Self Service — Mis-Punch Requests. Self-service: the request is
 * always for the logged-in user's own employee record (resolved server-side
 * from the session, see /api/workforce/mispunch), never a picker of "which
 * employee." Two-stage approval (Reporting Manager, then HR) — this page
 * only shows status, the actual approve/reject actions live on
 * /approvals/workforce/mispunch.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { Alert, Button, DataTable, OverlayModal, PageHeader, StatusBadge, statusTone, useToast, type Column } from '@/components/ui';

interface MispunchRow {
  id: number;
  date: string;
  requestedInTime: string | null;
  requestedOutTime: string | null;
  reason: string;
  status: string;
  managerRejectionReason: string | null;
  hrRejectionReason: string | null;
  appliedAt: string;
}

/** The biometric-recorded day, as /api/workforce/my-attendance returns it. */
interface RecordedDay {
  date: string;
  status: string;
  inTime: string | null;
  outTime: string | null;
}

const STATUS_LABEL: Record<string, string> = {
  pending_manager: 'Pending Manager',
  pending_hr: 'Pending HR',
  approved: 'Approved',
  rejected: 'Rejected',
};

function formatWallClockTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  const period = hour >= 12 ? 'PM' : 'AM';
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${period}`;
}

/** The calendar day after `ymd` (YYYY-MM-DD), for night shifts ending past midnight. */
function nextDay(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Punch times are stored as wall clock in UTC, so read them back with UTC getters. */
function toTimeInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

export default function MisPunchRequestsPage() {
  const [records, setRecords] = useState<MispunchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const toast = useToast();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/workforce/mispunch?scope=mine');
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to fetch');
      const json: { data: MispunchRow[] } = await res.json();
      setRecords(json.data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleSubmit = async (form: { date: string; inTime: string; outTime: string; outNextDay: boolean; reason: string }) => {
    const res = await fetch('/api/workforce/mispunch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date: form.date,
        // The API wants wall-clock YYYY-MM-DDTHH:mm, composed from the picked date.
        requestedInTime: form.inTime ? `${form.date}T${form.inTime}` : null,
        // A night shift is recorded under its IN-punch date (BRD §night-shift
        // convention), so the out time carries the following calendar date.
        requestedOutTime: form.outTime ? `${form.outNextDay ? nextDay(form.date) : form.date}T${form.outTime}` : null,
        reason: form.reason,
      }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Save failed');
    }
    fetchData();
  };

  const columns: Column<MispunchRow>[] = [
    { key: 'date', label: 'Date', render: (r) => new Date(r.date).toLocaleDateString() },
    { key: 'requestedInTime', label: 'Requested In', render: (r) => formatWallClockTime(r.requestedInTime) },
    { key: 'requestedOutTime', label: 'Requested Out', render: (r) => formatWallClockTime(r.requestedOutTime) },
    { key: 'reason', label: 'Reason' },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <StatusBadge tone={statusTone(r.status)}>{STATUS_LABEL[r.status] ?? r.status}</StatusBadge>
      ),
    },
    {
      key: 'rejectionReason',
      label: 'Rejection Reason',
      render: (r) => r.managerRejectionReason ?? r.hrRejectionReason ?? '—',
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Self Service"
        title="Mis-Punch Requests"
        description="Missed or wrong in/out punch? Request a correction — your Reporting Manager reviews it first, then HR gives final approval."
        actions={
          <Button variant="primary" onClick={() => setModalOpen(true)}>
            + Request Correction
          </Button>
        }
      />

      <DataTable variant="card" columns={columns} data={records} loading={loading} emptyMessage="No mis-punch requests yet." />

      <MisPunchModal isOpen={modalOpen} onClose={() => setModalOpen(false)} onSubmit={handleSubmit} />
    </div>
  );
}

const EMPTY_FORM = { date: '', inTime: '', outTime: '', outNextDay: false, reason: '' };

function MisPunchModal({
  isOpen,
  onClose,
  onSubmit,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (form: typeof EMPTY_FORM) => Promise<void>;
}) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [recorded, setRecorded] = useState<RecordedDay | null>(null);
  const [lookedUp, setLookedUp] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (isOpen) {
      setForm(EMPTY_FORM);
      setRecorded(null);
      setLookedUp(false);
    }
  }, [isOpen]);

  // Picking a date pulls that day's recorded punches and seeds the time inputs,
  // so the employee only edits the punch that is actually wrong.
  const pickDate = async (date: string) => {
    setForm({ ...form, date, inTime: '', outTime: '', outNextDay: false });
    setRecorded(null);
    setLookedUp(false);
    if (!date) return;

    setLookingUp(true);
    try {
      const [year, month] = date.split('-');
      const res = await fetch(`/api/workforce/my-attendance?year=${Number(year)}&month=${Number(month)}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Could not load that day');
      const json: { data: RecordedDay[] } = await res.json();
      const day = (json.data ?? []).find((d) => d.date.slice(0, 10) === date) ?? null;
      setRecorded(day);
      setLookedUp(true);
      if (day) {
        setForm((prev) => ({
          ...prev,
          inTime: toTimeInput(day.inTime),
          outTime: toTimeInput(day.outTime),
        }));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not load that day');
    } finally {
      setLookingUp(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.date || !form.reason.trim()) {
      toast.error('Date and reason are required.');
      return;
    }
    if (!form.inTime && !form.outTime) {
      toast.error('Enter at least one of In Time or Out Time.');
      return;
    }
    // Both times are composed against the same picked date, so an out that
    // reads earlier than the in can only be a mistake here — a night shift
    // ending next morning cannot currently be expressed on this form.
    if (form.inTime && form.outTime && !form.outNextDay && form.outTime <= form.inTime) {
      toast.error('Out time is earlier than in time — tick "Out time is on the next day" if this was a night shift.');
      return;
    }
    if (form.date > new Date().toISOString().slice(0, 10)) {
      toast.error('Cannot request a correction for a future date.');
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
      title="Request Mis-Punch Correction"
      size="md"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="mis-punch-request-form" variant="primary" loading={submitting}>
            Submit Request
          </Button>
        </div>
      }
    >
      <form id="mis-punch-request-form" onSubmit={handleSubmit} className="space-y-4 pb-2">
        <div>
          <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>
            Date <span style={{ color: 'var(--color-danger)' }}>*</span>
          </label>
          <input
            type="date"
            value={form.date}
            onChange={(e) => pickDate(e.target.value)}
            required
            className="form-control"
          />
        </div>

        {(lookingUp || lookedUp) && (
          <Alert tone="info">
            {lookingUp ? (
              'Loading recorded punches…'
            ) : recorded ? (
              <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span style={{ color: 'var(--text-muted)' }}>Biometric record:</span>
                <span>
                  In <strong>{formatWallClockTime(recorded.inTime)}</strong>
                </span>
                <span>
                  Out <strong>{formatWallClockTime(recorded.outTime)}</strong>
                </span>
                <span style={{ color: 'var(--text-muted)' }}>({recorded.status})</span>
              </span>
            ) : (
              'No attendance recorded for this date.'
            )}
          </Alert>
        )}

        {/* The device buckets punches by calendar date, so a shift crossing
            midnight leaves the day unclosed and its exit punch sitting on the
            next day. The sync only auto-pairs an unambiguous night shift —
            everything else lands here, and the employee has no way to know
            which of the two cases they are in unless we say so. */}
        {lookedUp && recorded && recorded.inTime && !recorded.outTime && (
          <Alert tone="warning" className="text-xs">
            <strong>No out-punch was recorded for this day.</strong>
            <ul className="mt-1 list-disc space-y-0.5 pl-4" style={{ color: 'var(--text-muted)' }}>
              <li>Enter the time you actually left, then give a reason.</li>
              <li>If your shift ended the <strong>next morning</strong>, tick “Out time is on the next day” below.</li>
              <li>
                If you worked straight through into another shift, file this correction against the day you
                <strong> started</strong>, and raise a second one for the following day — the device logged your exit
                there as a fresh entry.
              </li>
            </ul>
            <div className="mt-1" style={{ color: 'var(--text-muted)' }}>
              Until this is approved the day counts as <strong>zero hours worked</strong>.
            </div>
          </Alert>
        )}

        {lookedUp && recorded && !recorded.inTime && recorded.outTime && (
          <Alert tone="warning" className="text-xs">
            <strong>No in-punch was recorded for this day.</strong>
            <div className="mt-1" style={{ color: 'var(--text-muted)' }}>
              Enter the time you actually arrived. If this time is really the exit from a night shift that started the
              previous day, file the correction against <strong>that</strong> day instead.
            </div>
          </Alert>
        )}

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>Correct In Time</label>
            <input
              type="time"
              value={form.inTime}
              onChange={(e) => setForm({ ...form, inTime: e.target.value })}
              disabled={!form.date}
              className="form-control"
            />
          </div>
          <div>
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>Correct Out Time</label>
            <input
              type="time"
              value={form.outTime}
              onChange={(e) => setForm({ ...form, outTime: e.target.value })}
              disabled={!form.date}
              className="form-control"
            />
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm" style={{ color: 'var(--text-primary)' }}>
          <input
            type="checkbox"
            checked={form.outNextDay}
            onChange={(e) => setForm({ ...form, outNextDay: e.target.checked })}
            disabled={!form.date}
          />
          Out time is on the next day (night shift)
        </label>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Prefilled from the biometric record where available — change only the punch that is wrong.
        </p>

        <div>
          <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>
            Reason <span style={{ color: 'var(--color-danger)' }}>*</span>
          </label>
          <textarea
            value={form.reason}
            onChange={(e) => setForm({ ...form, reason: e.target.value })}
            required
            rows={3}
            className="form-control"
          />
        </div>
      </form>
    </OverlayModal>
  );
}
