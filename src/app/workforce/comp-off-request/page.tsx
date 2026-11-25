/**
 * Comp-off Request page — employees can request comp-off for approved
 * weekly-off/holiday work. HR/admins can see all requests and approve/reject.
 *
 * UI pass (2026-09): KPI strip, status tabs, request cards with a
 * "worked → comp-off" date pair, reject via modal. Endpoints/fields unchanged.
 */

'use client';

import { usePersistedState } from '@/hooks/usePersistedState';
import { Suspense, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import Icon from '@/components/layout/NavIcons';
import { FormModal, PageHeader, StatusBadge, statusTone, SectionCard, Tabs, Button, EmptyState, KPICard, KPIGrid, OverlayModal, useToast, type FieldDef } from '@/components/ui';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { useTableFilters, formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId } from '@/lib/employeeId';
import { useWaitingManagers, WaitingManagerNote } from '@/components/approvals/WaitingManager';
import DateInput from '@/components/ui/DateInput';

interface CompOffRequest {
  id: number;
  employeeId: number;
  workedDate: string;
  requestedDate: string;
  reason: string | null;
  status: 'pending' | 'approved' | 'rejected';
  rejectionReason: string | null;
  createdAt: string;
  employee: { id: number; employeeCode: string; oldEmployeeCode?: string | null; firstName: string; lastName: string };
}

type Filter = 'all' | 'pending' | 'approved' | 'rejected';

const rejectFields: FieldDef[] = [{ name: 'rejectionReason', label: 'Rejection Reason (optional)', type: 'textarea' }];

const inputCls = 'rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2';
const inputStyle = { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' } as const;

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });

const DateTile = ({ iso, label, tone }: { iso: string; label: string; tone: 'warning' | 'success' }) => {
  const d = new Date(iso);
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-lg leading-none" style={{ backgroundColor: `var(--color-${tone}-bg)`, color: `var(--color-${tone})` }}>
        <span className="text-[9px] font-semibold uppercase">{d.toLocaleDateString(undefined, { month: 'short' })}</span>
        <span className="text-base font-bold tabular-nums">{d.getUTCDate()}</span>
      </div>
      <div className="leading-tight">
        <div className="text-[11px] uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>{label}</div>
        <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{d.toLocaleDateString(undefined, { weekday: 'long' })}</div>
      </div>
    </div>
  );
};

function CompOffRequestInner() {
  const searchParams = useSearchParams();
  const openId = Number(searchParams.get('open')) || undefined;
  const toast = useToast();
  const [requests, setRequests] = useState<CompOffRequest[]>([]);
  const waiting = useWaitingManagers('COMP_OFF', requests);
  const [loading, setLoading] = useState(true);
  const [isHr, setIsHr] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [formData, setFormData] = useState({ workedDate: '', requestedDate: '', reason: '' });
  const [submitting, setSubmitting] = useState(false);
  const [filter, setFilter] = usePersistedState<Filter>('filter', 'all');
  const [rejectId, setRejectId] = useState<number | null>(null);
  // Scroll the row a notification linked to into view once per openId, the
  // same pattern DataTable's own highlightKey uses — this page predates
  // DataTable and renders its own <ul>/<li> list, so it's reimplemented here.
  const scrolledToId = useRef<number | undefined>(undefined);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/workforce/comp-off-request');
      if (!res.ok) throw new Error('Failed to fetch');
      const json = await res.json();
      const rows: CompOffRequest[] = json.data ?? [];
      setRequests(rows);
      // Check if we see all employees' requests (HR mode)
      setIsHr(rows.length > 0 && rows.some((r) => r.employeeId !== rows[0]?.employeeId));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { fetchData(); }, [fetchData]);

  useEffect(() => {
    if (openId === undefined || scrolledToId.current === openId) return;
    if (!requests.some((r) => r.id === openId)) return;
    scrolledToId.current = openId;
    document.getElementById(`comp-off-row-${openId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [openId, requests]);

  const handleSubmit = async () => {
    if (!formData.workedDate || !formData.requestedDate) {
      toast.warning('Please fill in both dates');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/workforce/comp-off-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });
      if (!res.ok) {
        const err = await res.json();
        toast.error(err.error ?? 'Failed to submit');
        return;
      }
      setShowCreate(false);
      setFormData({ workedDate: '', requestedDate: '', reason: '' });
      toast.success('Comp-off request submitted for approval');
      fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleApprove = async (id: number) => {
    try {
      const res = await fetch(`/api/workforce/comp-off-request/${id}/approve`, { method: 'POST' });
      if (!res.ok) {
        const err = await res.json();
        toast.error(err.error ?? 'Failed to approve');
        return;
      }
      toast.success('Comp-off approved — 1 day credited to the employee');
      fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed');
    }
  };

  const handleReject = async (values: Record<string, string | number | boolean>) => {
    if (!rejectId) return;
    const res = await fetch(`/api/workforce/comp-off-request/${rejectId}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rejectionReason: String(values.rejectionReason ?? '') }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Failed to reject');
    }
    setRejectId(null);
    toast.success('Comp-off request rejected');
    fetchData();
  };

  const counts = useMemo(() => ({
    all: requests.length,
    pending: requests.filter((r) => r.status === 'pending').length,
    approved: requests.filter((r) => r.status === 'approved').length,
    rejected: requests.filter((r) => r.status === 'rejected').length,
  }), [requests]);

  const statusVisible = useMemo(() => (filter === 'all' ? requests : requests.filter((r) => r.status === filter)), [requests, filter]);

  // Month of the worked date from the row; in the HR view (everyone's requests) Department / Designation /
  // Employee Type come from the employee directory. KPI tiles above keep counting every request.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<CompOffRequest>[]>(
    () => [
      { key: 'month', label: 'Worked Months', get: (r) => monthKey(r.workedDate), format: formatMonthKey, sort: 'desc' },
      ...(isHr && directory.byId.size > 0
        ? ([
            { key: 'department', label: 'Departments', get: (r) => directory.byId.get(r.employeeId)?.department },
            { key: 'designation', label: 'Designations', get: (r) => directory.byId.get(r.employeeId)?.designation },
            { key: 'employeeType', label: 'Employee Types', get: (r) => directory.byId.get(r.employeeId)?.employeeType },
            { key: 'unit', label: 'Units', get: (r) => directory.byId.get(r.employeeId)?.unit },
          ] as FilterDef<CompOffRequest>[])
        : []),
    ],
    [isHr, directory],
  );
  const dropdowns = useTableFilters(statusVisible, filterDefs);
  const visible = dropdowns.filtered;

  return (
    <div className="space-y-4">
      <MasterGroupTabs moduleLabel="Workforce" groupLabel="Attendance" />
      <PageHeader
        eyebrow="Time Office"
        title="Comp-off Requests"
        description="Claim a compensatory day off for approved weekly-off or holiday work. HR reviews each claim; on approval one comp-off day is credited to your leave balance."
        actions={<Button variant="primary" onClick={() => setShowCreate(true)}>+ Request Comp-off</Button>}
      />

      <KPIGrid columns={4}>
        <KPICard label="Total Requests" value={counts.all} tone="info" />
        <KPICard label="Pending" value={counts.pending} tone={counts.pending > 0 ? 'warning' : 'success'} />
        <KPICard label="Approved" value={counts.approved} subtitle={`${counts.approved} day${counts.approved === 1 ? '' : 's'} credited`} tone="success" />
        <KPICard label="Rejected" value={counts.rejected} tone={counts.rejected > 0 ? 'danger' : 'success'} />
      </KPIGrid>

      <SectionCard
        title={isHr ? 'All Requests' : 'My Requests'}
        description={isHr ? 'You are seeing every employee’s request — approve or reject pending ones.' : 'Your comp-off claims and their status.'}
        count={loading ? undefined : visible.length}
        actions={
          <Tabs<Filter>
            variant="segmented"
            tabs={[
              { key: 'all', label: 'All', count: counts.all },
              { key: 'pending', label: 'Pending', count: counts.pending },
              { key: 'approved', label: 'Approved', count: counts.approved },
              { key: 'rejected', label: 'Rejected', count: counts.rejected },
            ]}
            active={filter}
            onChange={setFilter}
          />
        }
        flush
      >
        {!loading && requests.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>{dropdowns.controls}</div>
        )}
        {loading ? (
          <div className="px-4 py-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>Loading…</div>
        ) : visible.length === 0 ? (
          <EmptyState
            title={dropdowns.activeCount > 0 ? 'No requests match these filters' : filter === 'all' ? 'No comp-off requests yet' : `No ${filter} requests`}
            description={filter === 'all' && dropdowns.activeCount === 0 ? 'Work on a configured weekly off or declared holiday, get the OT approved, then claim comp-off here.' : undefined}
            action={filter === 'all' && dropdowns.activeCount === 0 ? <Button variant="primary" size="sm" onClick={() => setShowCreate(true)}>+ Request Comp-off</Button> : undefined}
          />
        ) : (
          <ul className="divide-y" style={{ borderColor: 'var(--border-main)' }}>
            {visible.map((req) => (
              <li
                key={req.id}
                id={`comp-off-row-${req.id}`}
                className="flex flex-col gap-3 px-4 py-3 md:flex-row md:items-center md:justify-between"
                style={{ borderColor: 'var(--border-main)', backgroundColor: openId === req.id ? 'var(--primary-light)' : undefined, boxShadow: openId === req.id ? 'inset 0 0 0 1px var(--primary)' : undefined }}
              >
                <div className="flex min-w-0 flex-1 flex-col gap-3 md:flex-row md:items-center md:gap-6">
                  <div className="w-52 min-w-0 leading-tight">
                    <div className="truncate text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{req.employee.firstName} {req.employee.lastName}</div>
                    <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{empId(req.employee)} · raised {new Date(req.createdAt).toLocaleDateString()}</div>
                    <WaitingManagerNote row={waiting.get(req.id)} />
                  </div>
                  <div className="flex flex-wrap items-center gap-4">
                    <DateTile iso={req.workedDate} label="Worked on" tone="warning" />
                    <span style={{ color: 'var(--text-secondary)' }} aria-hidden>
                      <Icon name="chevron" size={18} strokeWidth={2} />
                    </span>
                    <DateTile iso={req.requestedDate} label="Comp-off on" tone="success" />
                  </div>
                  {(req.reason || req.rejectionReason) && (
                    <div className="min-w-0 max-w-xs text-xs">
                      {req.reason && <div className="truncate" title={req.reason} style={{ color: 'var(--text-secondary)' }}>“{req.reason}”</div>}
                      {req.rejectionReason && <div className="truncate" title={req.rejectionReason} style={{ color: 'var(--color-danger)' }}>Rejected: {req.rejectionReason}</div>}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge tone={statusTone(req.status)} size="sm" dot>{req.status}</StatusBadge>
                  {isHr && req.status === 'pending' && (
                    <>
                      <Button variant="success" size="xs" onClick={() => handleApprove(req.id)}>Approve</Button>
                      <Button variant="danger" size="xs" onClick={() => setRejectId(req.id)}>Reject</Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      {showCreate && (
        <OverlayModal
          open
          onClose={() => setShowCreate(false)}
          title="Request Comp-off"
          subtitle="The worked date must be a weekly off / holiday with approved OT that hasn’t already been settled as comp-off."
          size="md"
          footer={
            <div className="flex w-full justify-end gap-2">
              <Button onClick={() => setShowCreate(false)}>Cancel</Button>
              <Button variant="primary" loading={submitting} disabled={!formData.workedDate || !formData.requestedDate} onClick={handleSubmit}>Submit Request</Button>
            </div>
          }
        >
          <div className="space-y-4 pb-2">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Worked date</label>
                <DateInput value={formData.workedDate} onChange={(e) => setFormData({ ...formData, workedDate: e.target.value })} className={inputCls} style={inputStyle} />
                {formData.workedDate && <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{fmtDate(formData.workedDate)}</span>}
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Comp-off date</label>
                <DateInput value={formData.requestedDate} onChange={(e) => setFormData({ ...formData, requestedDate: e.target.value })} className={inputCls} style={inputStyle} />
                {formData.requestedDate && <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{fmtDate(formData.requestedDate)}</span>}
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Reason (optional)</label>
              <textarea value={formData.reason} onChange={(e) => setFormData({ ...formData, reason: e.target.value })} rows={2} className={inputCls} style={inputStyle} />
            </div>
          </div>
        </OverlayModal>
      )}

      <FormModal
        title="Reject Comp-off Request"
        fields={rejectFields}
        initialValues={{}}
        isOpen={rejectId !== null}
        onClose={() => setRejectId(null)}
        onSubmit={handleReject}
        submitLabel="Reject"
      />
    </div>
  );
}

export default function CompOffRequestPage() {
  // useSearchParams needs a Suspense boundary for static prerendering.
  return (
    <Suspense fallback={null}>
      <CompOffRequestInner />
    </Suspense>
  );
}
