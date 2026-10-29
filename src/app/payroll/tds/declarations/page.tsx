/**
 * TDS Investment Declarations — list all declarations for the company,
 * approve/reject pending ones, and view proofs.
 */

'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Alert, Button, DataTable, OverlayModal, PageHeader, StatusBadge, StatusFilterTabs, statusTone, useToast, type Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { orgFilterDefs } from '@/components/payroll/orgFilterDefs';
import { EMP_ID_LABEL } from '@/lib/employeeId';

interface Declaration {
  id: number;
  employeeId: number;
  financialYear: number;
  regime: string;
  section80C: string;
  section80D: string;
  hraExemption: string;
  otherIncome: string;
  status: string;
  rejectionReason: string | null;
  remarks: string | null;
  createdAt: string;
  employee: { oldEmployeeCode: string | null; firstName: string; lastName: string };
  proofs: Array<{ id: number; section: string; amount: string; status: string }>;
  [key: string]: unknown;
}

const columns: Column<Declaration>[] = [
  { key: 'employeeCode', label: EMP_ID_LABEL, sortable: true, className: 'font-medium' },
  { key: 'name', label: 'Name', sortable: true },
  { key: 'financialYear', label: 'FY', sortable: true },
  { key: 'regime', label: 'Regime', sortable: true },
  { key: 'section80C', label: '80C' },
  { key: 'section80D', label: '80D' },
  { key: 'hraExemption', label: 'HRA' },
  { key: 'otherIncome', label: 'Other Inc' },
  {
    key: 'status', label: 'Status', sortable: true,
    render: (r) => <StatusBadge tone={statusTone(r.status)} dot>{r.status.replace(/_/g, ' ')}</StatusBadge>,
  },
  { key: 'proofs', label: 'Proofs', render: (r) => r.proofs.length },
];

const DECLARATION_STATUSES = ['pending_hr', 'approved', 'rejected'];
const getDeclarationStatus = (d: Declaration) => d.status;
const claimed = (v: string) => Number(v) > 0;
const DECLARATION_FILTERS: FilterDef<Declaration>[] = [
  { key: 'regime', label: 'Regimes', get: (d) => d.regime, format: (v) => v.replace(/_/g, ' ') },
  { key: 'financialYear', label: 'Financial Years', width: 'w-48', get: (d) => d.financialYear, format: (v) => `FY ${v}-${String(Number(v) + 1).slice(2)}`, sort: 'desc' },
  {
    key: 'section',
    label: 'Sections Claimed',
    width: 'w-52',
    options: [
      { value: '80c', label: 'Section 80C', test: (d) => claimed(d.section80C) },
      { value: '80d', label: 'Section 80D', test: (d) => claimed(d.section80D) },
      { value: 'hra', label: 'HRA exemption', test: (d) => claimed(d.hraExemption) },
      { value: 'other', label: 'Other income', test: (d) => claimed(d.otherIncome) },
    ],
  },
];

export default function TdsDeclarationsPage() {
  const toast = useToast();
  const [records, setRecords] = useState<Declaration[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rejectId, setRejectId] = useState<number | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const tabs = useStatusTabs(records, getDeclarationStatus, { statuses: DECLARATION_STATUSES, initial: 'pending_hr' });
  const dir = useEmployeeDirectory();
  const filterDefs = useMemo(
    () => [...orgFilterDefs<Declaration>(dir, (d) => dir.byId.get(d.employeeId), ['department', 'designation']), ...DECLARATION_FILTERS],
    [dir],
  );
  const f = useTableFilters(tabs.filtered, filterDefs);

  // Discards a stale response rather than letting it clobber a later one —
  // React dev-mode's StrictMode double-invoke otherwise fires two real
  // requests on mount. Same fetchSeqRef pattern as Daily Attendance.
  const fetchSeqRef = useRef(0);
  const fetchData = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/payroll/tds/declarations');
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Failed to fetch');
      if (seq !== fetchSeqRef.current) return;
      const mapped = (json.data ?? []).map((d: Record<string, unknown>) => ({
        ...d,
        employeeCode: ((d.employee as Record<string, unknown>).oldEmployeeCode as string | null) ?? '',
        name: `${(d.employee as Record<string, unknown>).firstName} ${(d.employee as Record<string, unknown>).lastName}`.trim(),
        proofs: (d.proofs as Array<{ id: number; section: string; amount: string; status: string }>) ?? [],
      })) as Declaration[];
      setRecords(mapped);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const message = err instanceof Error ? err.message : 'Unknown error';
      setError(message);
      toast.error(message);
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [toast]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleApprove = async (id: number) => {
    const res = await fetch(`/api/payroll/tds/declarations/${id}/approve`, { method: 'POST' });
    if (res.ok) fetchData();
    else toast.error('Failed to approve');
  };

  const handleReject = async () => {
    if (!rejectId || !rejectReason) return;
    const res = await fetch(`/api/payroll/tds/declarations/${rejectId}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rejectionReason: rejectReason }),
    });
    if (res.ok) {
      setRejectId(null);
      setRejectReason('');
      fetchData();
    } else {
      toast.error('Failed to reject');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Payroll"
        title="TDS Investment Declarations"
        description="Review and approve employee investment declarations for TDS calculation."
      />

      {error && <Alert tone="danger">{error}</Alert>}

      <div>
      <StatusFilterTabs tabs={tabs} />
      <DataTable
        variant="card"
        data={f.filtered}
        filters={f.controls}
        columns={columns}
        loading={loading}
        emptyMessage={tabs.value ? `No ${tabs.value.replace(/_/g, ' ')} declarations` : 'No declarations submitted'}
        renderRowActions={(row) => (
          <div className="flex items-center gap-2">
            {row.status === 'pending_hr' && (
              <>
                <Button variant="success" size="xs" onClick={() => handleApprove(row.id)}>
                  Approve
                </Button>
                <Button variant="danger" size="xs" onClick={() => { setRejectId(row.id); setRejectReason(''); }}>
                  Reject
                </Button>
              </>
            )}
            {row.proofs.length > 0 && (
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {row.proofs.length} proof(s)
              </span>
            )}
          </div>
        )}
      />
      </div>

      <OverlayModal
        open={rejectId !== null}
        onClose={() => setRejectId(null)}
        title="Reject Declaration"
        size="md"
        footer={
          <div className="flex w-full justify-end gap-2">
            <Button onClick={() => setRejectId(null)}>Cancel</Button>
            <Button variant="danger" onClick={handleReject}>
              Reject
            </Button>
          </div>
        }
      >
        <textarea
          value={rejectReason}
          onChange={(e) => setRejectReason(e.target.value)}
          placeholder="Rejection reason…"
          className="w-full rounded-lg border px-3 py-2 text-sm"
          style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
          rows={3}
        />
      </OverlayModal>
    </div>
  );
}
