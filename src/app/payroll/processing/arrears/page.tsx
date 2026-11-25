/**
 * Salary Arrear — generated automatically when a Salary Revision is approved
 * with a retroactive effective date (see src/lib/arrearCalculation.ts).
 * Recalculate re-runs the month-wise calculation; Apply to Payroll pushes it
 * into a target (still-editable) PayrollRun as ad-hoc line items
 * (src/lib/arrearApply.ts). Both are blocked once APPLIED.
 */

'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Alert, Button, DataTable, OverlayModal, PageHeader, SearchableSelect, StatusBadge, StatusFilterTabs, useToast, type Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { orgFilterDefs } from '@/components/payroll/orgFilterDefs';
import { PlannedMonthSelect, plannedMonthLabel, type PlannedMonth } from '@/components/payroll/PlannedMonthSelect';

interface ArrearRow {
  id: number;
  employee: { id: number; oldEmployeeCode: string | null; firstName: string; lastName: string };
  salaryRevisionRequest?: { id: number; revisionType: string | null; plannedArrearYear: number | null; plannedArrearMonth: number | null } | null;
  oldGross: string;
  revisedGross: string;
  arrearFromYear: number;
  arrearFromMonth: number;
  arrearToYear: number;
  arrearToMonth: number;
  grossArrearTotal: string;
  pfArrearTotal: string;
  esiArrearTotal: string;
  netArrearTotal: string;
  status: string;
}
interface ArrearMonthRow {
  year: number;
  month: number;
  oldGross: string;
  revisedGross: string;
  grossDifference: string;
  pfArrear: string;
  esiArrear: string;
  netArrear: string;
}
interface RunOption {
  id: number;
  year: number;
  month: number;
  status: string;
}

const MONTH_NAMES = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function monthLabel(year: number, month: number) {
  return `${MONTH_NAMES[month]} ${year}`;
}

const plannedOf = (r: ArrearRow): PlannedMonth | null => {
  const q = r.salaryRevisionRequest;
  return q?.plannedArrearYear != null && q.plannedArrearMonth != null ? { year: q.plannedArrearYear, month: q.plannedArrearMonth } : null;
};

// Arrear lifecycle: CALCULATED (generated/recalculated) -> APPLIED (pushed into a payroll run).
const ARREAR_STATUSES = ['CALCULATED', 'APPLIED'];
const getArrearStatus = (r: ArrearRow) => r.status;
const REVISION_TYPE_DEF: FilterDef<ArrearRow> = { key: 'revisionType', label: 'Revision Types', get: (r) => r.salaryRevisionRequest?.revisionType, format: (v) => v.replace(/_/g, ' ') };

function ApplyModal({
  isOpen,
  onClose,
  onApply,
  runs,
  planned,
}: {
  isOpen: boolean;
  onClose: () => void;
  onApply: (payrollRunId: number) => Promise<void>;
  runs: RunOption[];
  planned: PlannedMonth | null;
}) {
  const toast = useToast();
  const editableRuns = runs.filter(
    (r) => (r.status === 'DRAFT' || r.status === 'CALCULATED') && (!planned || (r.year === planned.year && r.month === planned.month)),
  );
  const [runId, setRunId] = useState<number | ''>('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setRunId('');
    }
  }, [isOpen]);

  return (
    <OverlayModal
      open={isOpen}
      title="Apply to Payroll"
      onClose={onClose}
      size="md"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            loading={submitting}
            disabled={submitting || !runId}
            onClick={async () => {
              if (!runId) return;
              setSubmitting(true);
              try {
                await onApply(runId);
                onClose();
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'Failed');
              } finally {
                setSubmitting(false);
              }
            }}
          >
            Apply
          </Button>
        </div>
      }
    >
      <div className="pb-4">
        {editableRuns.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            {planned
              ? `This arrear is planned for ${plannedMonthLabel(planned)}, which has no open payroll run. Create it on Salary Processing, or change the planned month.`
              : 'No editable payroll run exists yet — create one on Salary Processing first.'}
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Target Payroll Run <span className="text-red-500">*</span></label>
            <SearchableSelect
              value={runId}
              options={editableRuns.map((r) => ({ value: r.id, label: `${monthLabel(r.year, r.month)} (${r.status})` }))}
              onChange={(v) => setRunId(v === '' ? '' : Number(v))}
              placeholder="— Select —"
            />
          </div>
        )}
      </div>
    </OverlayModal>
  );
}

function PlannedMonthModal({ row, onClose, onSave }: { row: ArrearRow; onClose: () => void; onSave: (p: PlannedMonth | null) => Promise<void> }) {
  const toast = useToast();
  const [planned, setPlanned] = useState<PlannedMonth | null>(plannedOf(row));
  const [saving, setSaving] = useState(false);
  return (
    <OverlayModal
      open
      title="Planned Arrear Month"
      onClose={onClose}
      size="md"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            loading={saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onSave(planned);
                onClose();
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'Failed');
              } finally {
                setSaving(false);
              }
            }}
          >
            Save
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-1.5 pb-4">
        <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Pay the arrear in</label>
        <PlannedMonthSelect value={planned} onChange={setPlanned} />
      </div>
    </OverlayModal>
  );
}

const MONTH_DETAIL_COLUMNS: Column<ArrearMonthRow & { id: number }>[] = [
  { key: 'month', label: 'Month', render: (m) => monthLabel(m.year, m.month) },
  { key: 'oldGross', label: 'Old Gross', numeric: true },
  { key: 'revisedGross', label: 'Revised Gross', numeric: true },
  { key: 'grossDifference', label: 'Diff', numeric: true },
  { key: 'pfArrear', label: 'PF', numeric: true },
  { key: 'esiArrear', label: 'ESI', numeric: true },
  { key: 'netArrear', label: 'Net', numeric: true, className: 'font-medium' },
];

function MonthDetailModal({ arrearId, onClose }: { arrearId: number | null; onClose: () => void }) {
  const [months, setMonths] = useState<ArrearMonthRow[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!arrearId) return;
    setLoading(true);
    fetch(`/api/payroll/arrears/${arrearId}`)
      .then((r) => r.json())
      .then((json: { months: ArrearMonthRow[] }) => setMonths(json.months ?? []))
      .finally(() => setLoading(false));
  }, [arrearId]);

  return (
    <OverlayModal open={arrearId !== null} title="Month-wise Arrear" onClose={onClose} size="lg">
      <div className="pb-4">
        <DataTable
          columns={MONTH_DETAIL_COLUMNS}
          data={months.map((m, i) => ({ ...m, id: i }))}
          loading={loading}
          emptyMessage="No month rows."
        />
      </div>
    </OverlayModal>
  );
}

export default function SalaryArrearPage() {
  const toast = useToast();
  const [records, setRecords] = useState<ArrearRow[]>([]);
  const [runs, setRuns] = useState<RunOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [applyRow, setApplyRow] = useState<ArrearRow | null>(null);
  const [planRow, setPlanRow] = useState<ArrearRow | null>(null);

  const tabs = useStatusTabs(records, getArrearStatus, { statuses: ARREAR_STATUSES });
  const dir = useEmployeeDirectory();
  const filterDefs = useMemo(() => [...orgFilterDefs<ArrearRow>(dir, (r) => dir.byId.get(r.employee.id)), REVISION_TYPE_DEF], [dir]);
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
      const [arrearsRes, runsRes] = await Promise.all([fetch('/api/payroll/arrears'), fetch('/api/payroll/runs')]);
      const arrearsJson = await arrearsRes.json().catch(() => null);
      if (!arrearsRes.ok) throw new Error(arrearsJson?.error ?? 'Failed to fetch arrears');
      const runsJson = await runsRes.json().catch(() => null);
      if (!runsRes.ok) throw new Error(runsJson?.error ?? 'Failed to fetch payroll runs');
      if (seq !== fetchSeqRef.current) return;
      setRecords(arrearsJson.data);
      setRuns(runsJson.data ?? []);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const message = err instanceof Error ? err.message : 'Unknown error';
      setError(message);
      toast.error(message);
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const recalculate = async (id: number) => {
    const res = await fetch(`/api/payroll/arrears/${id}/recalculate`, { method: 'POST' });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error ?? 'Recalculate failed');
      return;
    }
    await fetchData();
  };

  const columns: Column<ArrearRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => r.employee.oldEmployeeCode ? `${r.employee.oldEmployeeCode} — ${r.employee.firstName} ${r.employee.lastName}` : `${r.employee.firstName} ${r.employee.lastName}` },
    { key: 'oldGross', label: 'Old Gross' },
    { key: 'revisedGross', label: 'Revised Gross' },
    { key: 'period', label: 'Arrear Period', render: (r) => `${monthLabel(r.arrearFromYear, r.arrearFromMonth)} – ${monthLabel(r.arrearToYear, r.arrearToMonth)}` },
    { key: 'grossArrearTotal', label: 'Gross Arrear' },
    { key: 'pfArrearTotal', label: 'PF Arrear' },
    { key: 'esiArrearTotal', label: 'ESI Arrear' },
    { key: 'netArrearTotal', label: 'Net Arrear', className: 'font-medium' },
    {
      key: 'plannedMonth',
      label: 'Planned Month',
      render: (r) => {
        const p = plannedOf(r);
        if (r.status === 'APPLIED') return p ? plannedMonthLabel(p) : '—';
        return (
          <Button size="xs" variant="ghost" style={{ color: 'var(--primary)' }} onClick={() => setPlanRow(r)} title="Change the planned month">
            {p ? plannedMonthLabel(p) : 'Set month'}
          </Button>
        );
      },
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <StatusBadge tone={r.status === 'APPLIED' ? 'success' : 'warning'} dot>
          {r.status}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      label: '',
      render: (r) => (
        <div className="flex items-center gap-2 justify-end">
          <Button size="xs" variant="ghost" style={{ color: 'var(--primary)' }} onClick={() => setDetailId(r.id)}>
            Details
          </Button>
          {r.status !== 'APPLIED' && (
            <>
              <Button size="xs" variant="ghost" onClick={() => recalculate(r.id)}>
                Recalculate
              </Button>
              <Button size="xs" variant="success" onClick={() => setApplyRow(r)}>
                Apply to Payroll
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Payroll"
        title="Salary Arrear"
        description="Generated automatically when a retroactive salary revision is approved — recalculate the month-wise breakdown, then apply into an editable payroll run."
      />

      {error ? (
        <Alert tone="danger">{error}</Alert>
      ) : (
        <>
          <StatusFilterTabs tabs={tabs} />
          <DataTable
            variant="card"
            columns={columns}
            data={f.filtered}
            filters={f.controls}
            loading={loading}
            emptyMessage={tabs.value ? `No ${tabs.value} arrears.` : 'No arrears — approve a retroactive salary revision to generate one.'}
          />
        </>
      )}

      <MonthDetailModal arrearId={detailId} onClose={() => setDetailId(null)} />

      {planRow && (
        <PlannedMonthModal
          row={planRow}
          onClose={() => setPlanRow(null)}
          onSave={async (plannedArrear) => {
            const res = await fetch(`/api/payroll/arrears/${planRow.id}/planned-month`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ plannedArrear }),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(json.error ?? 'Could not save the planned month');
            await fetchData();
          }}
        />
      )}

      <ApplyModal
        isOpen={!!applyRow}
        onClose={() => setApplyRow(null)}
        runs={runs}
        planned={applyRow ? plannedOf(applyRow) : null}
        onApply={async (payrollRunId) => {
          if (!applyRow) return;
          const res = await fetch(`/api/payroll/arrears/${applyRow.id}/apply`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ payrollRunId }),
          });
          if (!res.ok) {
            const err = await res.json();
            throw new Error(err.error ?? 'Apply failed');
          }
          await fetchData();
        }}
      />
    </div>
  );
}
