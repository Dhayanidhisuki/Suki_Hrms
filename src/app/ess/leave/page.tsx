/**
 * Employee Self Service — Leave Management. Apply for leave, view balances
 * per leave type, and see/cancel application history. Self-service:
 * always the logged-in user's own employee record, resolved server-side.
 * Two-stage approval (Reporting Manager → HR), same engine as the HR-side
 * Leave Approval page — this is just the self-scoped apply/view surface.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { Button, ConfirmDialog, PageHeader, SearchableSelect, SectionCard, Spinner, StatusBadge, useToast, type BadgeTone } from '@/components/ui';
import { handleExport } from '@/lib/export-utils';

interface LeaveType {
  id: number;
  code: string;
  name: string;
  description: string | null;
}

interface LeaveBalanceRow {
  id: number;
  year: number;
  openingBalance: string;
  accrued: string;
  availed: string;
  closingBalance: string;
  leaveMaster: { id: number; code: string; name: string };
}

interface LeaveApplicationRow {
  id: number;
  fromDate: string;
  toDate: string;
  numberOfDays: string;
  isHalfDay: boolean;
  reason: string | null;
  status: string;
  managerRejectionReason: string | null;
  rejectionReason: string | null;
  leaveMaster: { code: string; name: string };
}

const STATUS_TONE: Record<string, BadgeTone> = {
  pending_manager: 'warning',
  pending_hr: 'info',
  approved: 'success',
  rejected: 'danger',
  cancelled: 'neutral',
};

const STATUS_LABEL: Record<string, string> = {
  pending_manager: 'Pending Manager',
  pending_hr: 'Pending HR',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

const CANCELLABLE = new Set(['pending_manager', 'pending_hr', 'approved']);

export default function EssLeavePage() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [types, setTypes] = useState<LeaveType[]>([]);
  const [balances, setBalances] = useState<LeaveBalanceRow[]>([]);
  const [applications, setApplications] = useState<LeaveApplicationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [cancelApp, setCancelApp] = useState<LeaveApplicationRow | null>(null);
  const toast = useToast();

  const [form, setForm] = useState({ leaveMasterId: '', fromDate: '', toDate: '', isHalfDay: false, reason: '' });

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [typesRes, leaveRes] = await Promise.all([
        fetch('/api/workforce/my-leave/types'),
        fetch(`/api/workforce/my-leave?year=${year}`),
      ]);
      if (!typesRes.ok) throw new Error((await typesRes.json().catch(() => ({}))).error ?? 'Failed to load leave types');
      if (!leaveRes.ok) throw new Error((await leaveRes.json().catch(() => ({}))).error ?? 'Failed to load leave data');
      const typesJson = await typesRes.json();
      const leaveJson = await leaveRes.json();
      setTypes(typesJson.data ?? []);
      setBalances(leaveJson.balances ?? []);
      setApplications(leaveJson.applications ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, [year, toast]);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  function computeDays(fromDate: string, toDate: string, isHalfDay: boolean): number {
    if (!fromDate || !toDate) return 0;
    if (isHalfDay) return 0.5;
    const from = new Date(fromDate);
    const to = new Date(toDate);
    const diff = Math.round((to.getTime() - from.getTime()) / 86400000) + 1;
    return diff > 0 ? diff : 0;
  }

  async function applyForLeave(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const numberOfDays = computeDays(form.fromDate, form.toDate, form.isHalfDay);
      const res = await fetch('/api/workforce/my-leave', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leaveMasterId: form.leaveMasterId,
          fromDate: form.fromDate,
          toDate: form.isHalfDay ? form.fromDate : form.toDate,
          numberOfDays,
          isHalfDay: form.isHalfDay,
          reason: form.reason || null,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to submit application');
      }
      setForm({ leaveMasterId: '', fromDate: '', toDate: '', isHalfDay: false, reason: '' });
      toast.success('Leave application submitted for approval.');
      await fetchAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to submit application');
    } finally {
      setSubmitting(false);
    }
  }

  async function cancelApplication(id: number) {
    try {
      const res = await fetch(`/api/workforce/my-leave/${id}/cancel`, { method: 'POST' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to cancel');
      }
      toast.success('Leave application cancelled.');
      await fetchAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to cancel');
    }
  }

  function exportLeaveData(format: 'csv' | 'excel' | 'pdf') {
    const exportData = applications.map(a => ({
      'Leave Type': a.leaveMaster.name,
      'From Date': new Date(a.fromDate).toLocaleDateString('en-IN', { timeZone: 'UTC' }),
      'To Date': new Date(a.toDate).toLocaleDateString('en-IN', { timeZone: 'UTC' }),
      'Days': Number(a.numberOfDays).toFixed(1),
      'Half Day': a.isHalfDay ? 'Yes' : 'No',
      'Status': STATUS_LABEL[a.status] ?? a.status,
      'Reason': a.reason ?? '',
      'Rejection Reason': a.rejectionReason ?? a.managerRejectionReason ?? '',
    }));

    handleExport({
      filename: `leave-applications_${year}`,
      data: exportData,
      format,
      title: `Leave Applications - ${year}`,
    });
  }

  const previewDays = computeDays(form.fromDate, form.toDate, form.isHalfDay);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Self Service"
        title="My Leave"
        description="Apply for leave and track your balances and request history."
        actions={
          <>
            <input
              type="number"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="form-control w-24"
            />
            <Button variant="primary" size="sm" onClick={() => exportLeaveData('csv')} disabled={applications.length === 0} title="Download as CSV">
              CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={() => exportLeaveData('excel')} disabled={applications.length === 0} title="Download as Excel">
              Excel
            </Button>
            <Button variant="secondary" size="sm" onClick={() => exportLeaveData('pdf')} disabled={applications.length === 0} title="Download as PDF">
              PDF
            </Button>
          </>
        }
      />

      {loading ? (
        <div className="flex justify-center p-8">
          <Spinner />
        </div>
      ) : (
        <>
          <SectionCard title={`Leave Balance (${year})`} flush>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                    <th className="px-4 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Leave Type</th>
                    <th className="px-4 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Opening</th>
                    <th className="px-4 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Accrued</th>
                    <th className="px-4 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Availed</th>
                    <th className="px-4 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Closing Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {balances.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center" style={{ color: 'var(--text-muted)' }}>No leave balance set up for {year} yet.</td></tr>
                  ) : balances.map((b, i) => (
                    <tr key={b.id} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                      <td className="px-4 py-2.5 font-medium" style={{ color: 'var(--text-primary)' }}>{b.leaveMaster.name}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{Number(b.openingBalance).toFixed(1)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{Number(b.accrued).toFixed(1)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{Number(b.availed).toFixed(1)}</td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{Number(b.closingBalance).toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>

          <SectionCard title="Apply for Leave">
            <form onSubmit={applyForLeave}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <SearchableSelect
                  value={form.leaveMasterId}
                  options={types.map((t) => ({ value: t.id, label: t.name }))}
                  onChange={(v) => setForm({ ...form, leaveMasterId: String(v) })}
                  placeholder="Select leave type"
                />
                <input
                  className="form-control"
                  type="date"
                  value={form.fromDate}
                  onChange={(e) => setForm({ ...form, fromDate: e.target.value })}
                  required
                />
                {!form.isHalfDay && (
                  <input
                    className="form-control"
                    type="date"
                    value={form.toDate}
                    onChange={(e) => setForm({ ...form, toDate: e.target.value })}
                    required
                  />
                )}
                <label className="flex items-center gap-2 text-sm" style={{ color: 'var(--text-primary)' }}>
                  <input
                    type="checkbox"
                    checked={form.isHalfDay}
                    onChange={(e) => setForm({ ...form, isHalfDay: e.target.checked, toDate: e.target.checked ? form.fromDate : form.toDate })}
                  />
                  Half day
                </label>
                <input
                  className="form-control"
                  placeholder="Reason (optional)"
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                />
              </div>
              {previewDays > 0 && (
                <div className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                  {previewDays} day{previewDays !== 1 ? 's' : ''} will be requested.
                </div>
              )}
              <Button type="submit" variant="primary" loading={submitting} className="mt-4">
                Submit Application
              </Button>
            </form>
          </SectionCard>

          <SectionCard title="Leave History" count={applications.length} flush>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                    <th className="px-4 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Type</th>
                    <th className="px-4 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>From</th>
                    <th className="px-4 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>To</th>
                    <th className="px-4 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Days</th>
                    <th className="px-4 py-3 text-center font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Status</th>
                    <th className="px-4 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Notes</th>
                    <th className="px-4 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}></th>
                  </tr>
                </thead>
                <tbody>
                  {applications.length === 0 ? (
                    <tr><td colSpan={7} className="px-4 py-8 text-center" style={{ color: 'var(--text-muted)' }}>No leave applications for {year}.</td></tr>
                  ) : applications.map((a, i) => (
                    <tr key={a.id} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                      <td className="px-4 py-2.5 font-medium" style={{ color: 'var(--text-primary)' }}>{a.leaveMaster.name}</td>
                      <td className="px-4 py-2.5 tabular-nums" style={{ color: 'var(--text-primary)' }}>{new Date(a.fromDate).toLocaleDateString('en-IN', { timeZone: 'UTC' })}</td>
                      <td className="px-4 py-2.5 tabular-nums" style={{ color: 'var(--text-primary)' }}>{new Date(a.toDate).toLocaleDateString('en-IN', { timeZone: 'UTC' })}</td>
                      <td className="px-4 py-2.5 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{Number(a.numberOfDays).toFixed(1)}</td>
                      <td className="px-4 py-2.5 text-center">
                        <StatusBadge tone={STATUS_TONE[a.status] ?? 'neutral'} dot>{STATUS_LABEL[a.status] ?? a.status}</StatusBadge>
                      </td>
                      <td className="px-4 py-2.5 text-xs" style={{ color: 'var(--text-muted)' }}>{a.rejectionReason ?? a.managerRejectionReason ?? a.reason ?? '—'}</td>
                      <td className="px-4 py-2.5 text-right">
                        {CANCELLABLE.has(a.status) && (
                          <Button size="xs" variant="danger" onClick={() => setCancelApp(a)}>Cancel</Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </>
      )}

      <ConfirmDialog
        isOpen={cancelApp !== null}
        title="Cancel Leave Application"
        message={cancelApp ? `Cancel your ${cancelApp.leaveMaster.name} application for ${new Date(cancelApp.fromDate).toLocaleDateString('en-IN', { timeZone: 'UTC' })} – ${new Date(cancelApp.toDate).toLocaleDateString('en-IN', { timeZone: 'UTC' })} (${Number(cancelApp.numberOfDays).toFixed(1)} day${Number(cancelApp.numberOfDays) === 1 ? '' : 's'})?` : ''}
        confirmLabel="Cancel Application"
        onConfirm={() => { if (cancelApp) cancelApplication(cancelApp.id); }}
        onClose={() => setCancelApp(null)}
      />
    </div>
  );
}
