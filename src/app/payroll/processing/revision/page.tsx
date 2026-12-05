/**
 * Salary Revision — employee-wise revision requests with a single-approver
 * workflow (Draft/Submitted/Approved/Rejected/Hold/Cancelled). Approving a
 * request versions the employee's salary (src/lib/salaryRevisioning.ts) and,
 * if retroactive, generates an arrear (visible on the Arrears page, badged
 * here). Bulk Upload (2026-11-26) swaps the list for
 * src/components/payroll/RevisionBulkUpload.tsx: template → upload → review → send.
 */

'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Alert, Button, ConfirmDialog, DataTable, OverlayModal, PageHeader, SearchableSelect, StatusBadge, StatusFilterTabs, statusTone, useToast, type BadgeTone, type Column, RowIconButton } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { orgFilterDefs } from '@/components/payroll/orgFilterDefs';
import DateInput from '@/components/ui/DateInput';
import { ApproveRevisionModal } from '@/components/payroll/ApproveRevisionModal';
import { RevisionBulkUpload } from '@/components/payroll/RevisionBulkUpload';
import { revisionFigures, splitRevisedComponents } from '@/lib/payroll/revisionSplit';

interface EmployeeOption {
  id: number;
  oldEmployeeCode: string | null;
  firstName: string;
  lastName: string;
}
interface ComponentOption {
  id: number;
  code: string;
  name: string;
  type: string;
}
interface CurrentSalaryComponent {
  salaryComponentId: number;
  amount: string;
  salaryComponent: { name: string; code: string; type: string; grossTier?: string; includeInGross?: boolean };
}
/** An earning that makes up the gross (CTC-only ones are paid outside it). */
const inGross = (c: CurrentSalaryComponent) =>
  c.salaryComponent.type === 'earning' && c.salaryComponent.includeInGross !== false && c.salaryComponent.grossTier !== 'NON_PAYROLL';
interface CurrentSalary {
  grossSalary: string;
  components: CurrentSalaryComponent[];
}
interface RevisionRow {
  id: number;
  employeeId: number;
  employee: { oldEmployeeCode: string | null; firstName: string; lastName: string };
  revisionType: string;
  revisionMethod: string;
  currentGross: string;
  incrementPercent: string | null;
  incrementAmount: string | null;
  revisedGross: string;
  effectiveFrom: string;
  status: string;
  holdReason: string | null;
  rejectReason: string | null;
  arrear: { id: number; status: string; netArrearTotal: string } | null;
}

const PENDING_REVISION_STATUSES = ['PENDING_MANAGER', 'PENDING_HR', 'PENDING_ADMIN', 'PENDING_APPROVER'];

function revisionTone(status: string): BadgeTone {
  if (status === 'DRAFT' || status === 'CANCELLED') return 'neutral';
  if (PENDING_REVISION_STATUSES.includes(status)) return 'warning';
  return statusTone(status);
}

// Revision lifecycle order (the full set the API can hold, including the multi-level PENDING_* states).
const REVISION_STATUSES = ['DRAFT', 'PENDING_MANAGER', 'PENDING_HR', 'PENDING_ADMIN', 'PENDING_APPROVER', 'APPROVED', 'REJECTED', 'HOLD', 'CANCELLED'];
const REVISION_TONES = { draft: 'neutral', cancelled: 'neutral' } as const;
const getRevisionStatus = (r: RevisionRow) => r.status;
const REVISION_TYPE_LABELS: Record<string, string> = { ANNUAL_INCREMENT: 'Annual Increment', PROMOTION: 'Promotion', SPECIAL: 'Special' };
const REVISION_EXTRA_FILTERS: FilterDef<RevisionRow>[] = [
  { key: 'revisionType', label: 'Revision Types', get: (r) => r.revisionType, format: (v) => REVISION_TYPE_LABELS[v] ?? v },
  { key: 'effectiveMonth', label: 'Effective Months', width: 'w-48', get: (r) => monthKey(r.effectiveFrom), format: formatMonthKey, sort: 'desc' },
];

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

interface ComponentRow {
  salaryComponentId: number;
  name: string;
  isEarning: boolean;
  currentAmount: number;
  revisedAmount: number;
  /** Set when this row's revisedAmount tracks the company's Gross % Split
   * rule (Masters > Common Logic) rather than being scaled proportionally
   * from the current amount — see the auto-fill effect below. */
  splitPercent?: number;
}

interface GrossSplitRuleRow {
  salaryComponentId: number;
  name: string;
  percentOfGross: string | null;
  isActive: boolean;
}

function AddRevisionModal({
  isOpen,
  onClose,
  onCreated,
  employees,
}: {
  isOpen: boolean;
  onClose: () => void;
  onCreated: () => void;
  employees: EmployeeOption[];
}) {
  const toast = useToast();
  const [employeeId, setEmployeeId] = useState<number | ''>('');
  const [revisionType, setRevisionType] = useState('ANNUAL_INCREMENT');
  const [revisionMethod, setRevisionMethod] = useState<'PERCENTAGE' | 'FIXED_AMOUNT' | 'REVISED_GROSS'>('PERCENTAGE');
  const [incrementPercent, setIncrementPercent] = useState<number | ''>('');
  const [incrementAmount, setIncrementAmount] = useState<number | ''>('');
  const [revisedGrossInput, setRevisedGrossInput] = useState<number | ''>('');
  const [effectiveFrom, setEffectiveFrom] = useState(todayIso());
  const [remarks, setRemarks] = useState('');
  const [current, setCurrent] = useState<CurrentSalary | null>(null);
  const [componentRows, setComponentRows] = useState<ComponentRow[]>([]);
  const [loadingSalary, setLoadingSalary] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // Company's Gross % Split rules (Masters > Common Logic), keyed by
  // salaryComponentId. When a component has an active rule, its revised
  // amount tracks that fixed % of the revised Gross instead of being
  // scaled proportionally from the current amount.
  const [splitPercents, setSplitPercents] = useState<Record<number, number>>({});
  const [splitNames, setSplitNames] = useState<Record<number, string>>({});

  useEffect(() => {
    if (!isOpen) return;
    setEmployeeId('');
    setRevisionType('ANNUAL_INCREMENT');
    setRevisionMethod('PERCENTAGE');
    setIncrementPercent('');
    setIncrementAmount('');
    setRevisedGrossInput('');
    setEffectiveFrom(todayIso());
    setRemarks('');
    setCurrent(null);
    setComponentRows([]);
    fetch('/api/masters/gross-split-rules')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((json: { data: GrossSplitRuleRow[] }) => {
        const map: Record<number, number> = {};
        for (const r of json.data) {
          if (r.isActive && Number(r.percentOfGross) > 0) map[r.salaryComponentId] = Number(r.percentOfGross);
        }
        setSplitPercents(map);
        setSplitNames(Object.fromEntries(json.data.map((r) => [r.salaryComponentId, r.name])));
      })
      .catch(() => setSplitPercents({}));
  }, [isOpen]);

  useEffect(() => {
    if (!employeeId) {
      setCurrent(null);
      setComponentRows([]);
      return;
    }
    setLoadingSalary(true);
    fetch(`/api/employees/${employeeId}/salary`)
      .then((r) => r.json())
      .then((json: { data: CurrentSalary[] }) => {
        const latest = (json.data ?? []).find((r) => r) ?? null;
        setCurrent(latest);
      })
      .catch(() => setCurrent(null))
      .finally(() => setLoadingSalary(false));
  }, [employeeId]);

  const currentGross = current ? Number(current.grossSalary) : 0;

  const typed = revisionMethod === 'PERCENTAGE' ? incrementPercent : revisionMethod === 'FIXED_AMOUNT' ? incrementAmount : revisedGrossInput;
  const {
    incrementAmount: incrementAmountComputed,
    incrementPercent: incrementPercentComputed,
    revisedGross,
  } = revisionFigures(revisionMethod, Number(typed) || 0, currentGross);

  // Recompute the component grid whenever the derived revisedGross changes.
  // A component with an active Gross % Split rule (Masters > Common Logic)
  // is auto-filled at that fixed % of the revised Gross. Every other
  // EARNING component fills whatever of the revised Gross those fixed-%
  // components didn't claim, split proportionally by each one's existing
  // weight among themselves — otherwise (e.g. a flat ratio applied to each
  // component's own current amount, ignoring what the %-components already
  // took) the revised components silently stop summing to the revised
  // Gross whenever the %-components' share differs from their old share.
  // Deduction/employer-contribution rows aren't part of that Gross
  // composition at all, so they keep the simple overall-ratio scaling.
  // Either way every row is still editable per-row afterward.
  useEffect(() => {
    if (!current) {
      setComponentRows([]);
      return;
    }
    // Shared with the bulk upload (src/lib/payroll/revisionSplit.ts).
    setComponentRows(
      splitRevisedComponents(
        current.components.map((c) => ({
          salaryComponentId: c.salaryComponentId,
          amount: Number(c.amount),
          name: c.salaryComponent.name,
          type: c.salaryComponent.type,
          inGross: inGross(c),
        })),
        currentGross,
        revisedGross,
        splitPercents,
        splitNames,
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, revisedGross, splitPercents, splitNames]);

  const earningsTotal = Math.round(componentRows.reduce((sum, c) => sum + (c.isEarning ? c.revisedAmount : 0), 0) * 100) / 100;
  const totalGap = Math.round((revisedGross - earningsTotal) * 100) / 100;
  const addsUp = componentRows.length === 0 || totalGap === 0;

  const submit = async (asSubmit: boolean) => {
    if (!employeeId) {
      toast.warning('Select an employee');
      return;
    }
    if (!current) {
      toast.warning('This employee has no current salary structure to revise.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/payroll/revisions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeId,
          revisionType,
          revisionMethod,
          incrementPercent: revisionMethod === 'PERCENTAGE' ? Number(incrementPercent) || 0 : undefined,
          incrementAmount: revisionMethod === 'FIXED_AMOUNT' ? Number(incrementAmount) || 0 : undefined,
          revisedGross: revisionMethod === 'REVISED_GROSS' ? Number(revisedGrossInput) || 0 : undefined,
          effectiveFrom,
          remarks: remarks || undefined,
          components: componentRows.map((c) => ({ salaryComponentId: c.salaryComponentId, revisedAmount: c.revisedAmount })),
          submit: asSubmit,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error ?? 'Failed to create revision');
      }
      onCreated();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create revision');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <OverlayModal
      open={isOpen}
      title="Add Revision"
      onClose={onClose}
      size="lg"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button disabled={submitting || !current || !addsUp} onClick={() => submit(false)}>
            Save Draft
          </Button>
          <Button variant="primary" loading={submitting} disabled={submitting || !current || !addsUp} onClick={() => submit(true)}>
            Submit for Approval
          </Button>
        </div>
      }
    >
      <div className="space-y-4 pb-4">
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Employee <span className="text-red-500">*</span></label>
          <SearchableSelect
            value={employeeId}
            options={employees.map((e) => ({ label: e.oldEmployeeCode ? `${e.oldEmployeeCode} — ${e.firstName} ${e.lastName}` : `${e.firstName} ${e.lastName}`, value: e.id }))}
            onChange={(v) => setEmployeeId(v === '' ? '' : Number(v))}
            placeholder="— Select —"
          />
        </div>

        {loadingSalary && <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Loading current salary...</p>}
        {employeeId && !loadingSalary && !current && (
          <Alert tone="danger">This employee has no current salary structure to revise.</Alert>
        )}

        {current && (
          <>
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Current Gross: <span className="font-medium" style={{ color: 'var(--text-primary)' }}>₹{currentGross}</span></p>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Revision Type</label>
                <SearchableSelect
                  value={revisionType}
                  options={[
                    { value: 'ANNUAL_INCREMENT', label: 'Annual Increment' },
                    { value: 'PROMOTION', label: 'Promotion' },
                    { value: 'SPECIAL', label: 'Special' },
                  ]}
                  onChange={(v) => setRevisionType(String(v))}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Revision Method</label>
                <SearchableSelect
                  value={revisionMethod}
                  options={[
                    { value: 'PERCENTAGE', label: 'Percentage' },
                    { value: 'FIXED_AMOUNT', label: 'Fixed Amount' },
                    { value: 'REVISED_GROSS', label: 'Revised Gross (direct)' },
                  ]}
                  onChange={(v) => setRevisionMethod(v as typeof revisionMethod)}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {revisionMethod === 'PERCENTAGE' && (
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Increment % <span className="text-red-500">*</span></label>
                  <input
                    type="number" step="any"
                    value={incrementPercent}
                    onChange={(e) => setIncrementPercent(e.target.value === '' ? '' : Number(e.target.value))}
                    className="form-control"
                  />
                </div>
              )}
              {revisionMethod === 'FIXED_AMOUNT' && (
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Increment Amount <span className="text-red-500">*</span></label>
                  <input
                    type="number" step="any"
                    value={incrementAmount}
                    onChange={(e) => setIncrementAmount(e.target.value === '' ? '' : Number(e.target.value))}
                    className="form-control"
                  />
                </div>
              )}
              {revisionMethod === 'REVISED_GROSS' && (
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Revised Gross <span className="text-red-500">*</span></label>
                  <input
                    type="number" step="any"
                    value={revisedGrossInput}
                    onChange={(e) => setRevisedGrossInput(e.target.value === '' ? '' : Number(e.target.value))}
                    className="form-control"
                  />
                </div>
              )}
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Effective Date <span className="text-red-500">*</span></label>
                <DateInput
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                  className="form-control"
                />
              </div>
            </div>

            <div className="rounded-lg px-3 py-2 text-sm flex justify-between" style={{ backgroundColor: 'var(--bg-hover)' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Increment Amount: ₹{incrementAmountComputed} ({incrementPercentComputed}%)</span>
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>Revised Gross: ₹{revisedGross}</span>
            </div>

            {componentRows.length > 0 && (
              <div>
                <h3 className="mb-1 text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>Salary Components</h3>
                {Object.keys(splitPercents).length > 0 && (
                  <p className="mb-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Components marked <StatusBadge tone="accent">%</StatusBadge> are auto-filled from Masters &gt; Common Logic&apos;s Gross % Split; the remaining earning components split whatever of the revised Gross is left over, proportional to their current amounts, so the earnings add up to Revised Gross. Any value is still editable.
                  </p>
                )}
                <div className="rounded-lg border overflow-hidden" style={{ borderColor: 'var(--border-main)' }}>
                  <table className="w-full text-sm">
                    <thead>
                      <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                        <th className="px-3 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Component</th>
                        <th className="px-3 py-2 text-right font-medium" style={{ color: 'var(--text-secondary)' }}>Existing</th>
                        <th className="px-3 py-2 text-right font-medium" style={{ color: 'var(--text-secondary)' }}>Revised</th>
                      </tr>
                    </thead>
                    <tbody>
                      {componentRows.map((c, idx) => (
                        <tr key={c.salaryComponentId} style={{ borderTop: '1px solid var(--border-main)' }}>
                          <td className="px-3 py-1.5" style={{ color: 'var(--text-primary)' }}>
                            <span className="inline-flex items-center gap-1.5">
                              {c.name}
                              {c.splitPercent != null && (
                                <StatusBadge tone="accent" title={`Auto-filled at ${c.splitPercent}% of revised Gross`}>
                                  {c.splitPercent}%
                                </StatusBadge>
                              )}
                            </span>
                          </td>
                          <td className="px-3 py-1.5 text-right" style={{ color: 'var(--text-secondary)' }}>{c.currentAmount}</td>
                          <td className="px-3 py-1.5 text-right">
                            <input
                              type="number" step="any"
                              value={c.revisedAmount}
                              onChange={(e) => {
                                const v = Number(e.target.value) || 0;
                                setComponentRows((prev) => prev.map((r, i) => (i === idx ? { ...r, revisedAmount: v } : r)));
                              }}
                              className="w-24 rounded border px-2 py-1 text-right text-sm"
                              style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr style={{ borderTop: '2px solid var(--border-main)', backgroundColor: 'var(--bg-hover)' }}>
                        <td className="px-3 py-2 font-semibold" style={{ color: 'var(--text-primary)' }}>Total earnings</td>
                        <td className="px-3 py-2 text-right" style={{ color: 'var(--text-secondary)' }}>
                          {componentRows.reduce((sum, c) => sum + (c.isEarning ? c.currentAmount : 0), 0)}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold" style={{ color: addsUp ? 'var(--color-success)' : 'var(--color-danger)' }}>{earningsTotal}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
                {!addsUp && (
                  <p className="mt-1 text-xs" style={{ color: 'var(--color-danger)' }}>
                    Earnings are ₹{Math.abs(totalGap)} {totalGap > 0 ? 'less' : 'more'} than the Revised Gross. Adjust the rows to save.
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Remarks</label>
              <textarea
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                rows={2}
                className="form-control"
              />
            </div>
          </>
        )}
      </div>
    </OverlayModal>
  );
}

function ReasonModal({
  isOpen,
  title,
  label,
  onClose,
  onSubmit,
}: {
  isOpen: boolean;
  title: string;
  label: string;
  onClose: () => void;
  onSubmit: (reason: string) => Promise<void>;
}) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setReason('');
    }
  }, [isOpen]);

  return (
    <OverlayModal
      open={isOpen}
      title={title}
      onClose={onClose}
      size="md"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="danger"
            loading={submitting}
            onClick={async () => {
              if (!reason.trim()) {
                toast.warning(`${label} is required`);
                return;
              }
              setSubmitting(true);
              try {
                await onSubmit(reason.trim());
                onClose();
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'Failed');
              } finally {
                setSubmitting(false);
              }
            }}
          >
            Confirm
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-1.5 pb-4">
        <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{label} <span className="text-red-500">*</span></label>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
          className="form-control"
        />
      </div>
    </OverlayModal>
  );
}

export default function SalaryRevisionPage() {
  const toast = useToast();
  const [records, setRecords] = useState<RevisionRow[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [confirm, setConfirm] = useState<{ row: RevisionRow; action: 'cancel' | 'release-hold' } | null>(null);
  const [approveRow, setApproveRow] = useState<RevisionRow | null>(null);
  const [reasonModal, setReasonModal] = useState<{ row: RevisionRow; action: 'reject' | 'hold' } | null>(null);
  // Bulk upload panel (replaces the list while open) and its header menu.
  const [bulk, setBulk] = useState<'download' | 'upload' | null>(null);
  const [bulkMenuOpen, setBulkMenuOpen] = useState(false);
  const bulkMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!bulkMenuOpen) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !bulkMenuRef.current?.contains(e.target as Node)) setBulkMenuOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [bulkMenuOpen]);

  // One fetch; the status pills filter locally (replaces the status select + re-fetch).
  const tabs = useStatusTabs(records, getRevisionStatus, { statuses: REVISION_STATUSES, tones: REVISION_TONES });
  const dir = useEmployeeDirectory();
  const filterDefs = useMemo(() => [...orgFilterDefs<RevisionRow>(dir, (r) => dir.byId.get(r.employeeId)), ...REVISION_EXTRA_FILTERS], [dir]);
  const f = useTableFilters(tabs.filtered, filterDefs);

  useEffect(() => {
    fetch('/api/employees?limit=5000&view=options')
      .then((r) => r.json())
      .then((json: { data: EmployeeOption[] }) => setEmployees(json.data ?? []))
      .catch(() => {});
  }, []);

  // Discards a stale response rather than letting it clobber a later one —
  // React dev-mode's StrictMode double-invoke otherwise fires two real
  // requests on mount. Same fetchSeqRef pattern as Daily Attendance.
  const fetchSeqRef = useRef(0);
  const fetchData = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/payroll/revisions');
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Failed to load salary revisions');
      if (seq !== fetchSeqRef.current) return;
      setRecords(json.data);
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

  const callAction = async (id: number, path: string, body?: Record<string, unknown>) => {
    const res = await fetch(`/api/payroll/revisions/${id}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Action failed');
    }
    await fetchData();
  };

  const columns: Column<RevisionRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => r.employee.oldEmployeeCode ? `${r.employee.oldEmployeeCode} — ${r.employee.firstName} ${r.employee.lastName}` : `${r.employee.firstName} ${r.employee.lastName}` },
    { key: 'revisionType', label: 'Type' },
    { key: 'currentGross', label: 'Current Gross' },
    { key: 'revisedGross', label: 'Revised Gross' },
    { key: 'incrementPercent', label: 'Increment %' },
    { key: 'effectiveFrom', label: 'Effective From', render: (r) => new Date(r.effectiveFrom).toLocaleDateString() },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <StatusBadge
          tone={revisionTone(r.status)}
          dot
          title={r.status === 'HOLD' ? (r.holdReason ?? undefined) : r.status === 'REJECTED' ? (r.rejectReason ?? undefined) : undefined}
        >
          {r.status}
        </StatusBadge>
      ),
    },
    {
      key: 'arrear',
      label: 'Arrear',
      render: (r) =>
        r.arrear ? (
          <StatusBadge tone="info">₹{r.arrear.netArrearTotal} ({r.arrear.status})</StatusBadge>
        ) : (
          '—'
        ),
    },
    {
      key: 'actions',
      label: '',
      render: (r) => (
        <div className="flex gap-2 justify-end">
          {r.status === 'DRAFT' && (
            <>
              <Button size="xs" variant="ghost" style={{ color: 'var(--primary)' }} onClick={() => callAction(r.id, 'submit').catch((e) => toast.error(e.message))}>
                Submit
              </Button>
              <Button size="xs" variant="ghost" style={{ color: 'var(--color-danger)' }} onClick={() => setConfirm({ row: r, action: 'cancel' })}>
                Cancel
              </Button>
            </>
          )}
          {PENDING_REVISION_STATUSES.includes(r.status) && (
            <>
              <RowIconButton kind="approve" onClick={() => setApproveRow(r)} />
              <RowIconButton kind="reject" onClick={() => setReasonModal({ row: r, action: 'reject' })} />
              <Button size="xs" variant="ghost" style={{ color: 'var(--color-warning)' }} onClick={() => setReasonModal({ row: r, action: 'hold' })}>
                Hold
              </Button>
            </>
          )}
          {r.status === 'HOLD' && (
            <>
              <Button size="xs" variant="ghost" style={{ color: 'var(--primary)' }} onClick={() => setConfirm({ row: r, action: 'release-hold' })}>
                Release Hold
              </Button>
              <Button size="xs" variant="ghost" style={{ color: 'var(--color-danger)' }} onClick={() => setConfirm({ row: r, action: 'cancel' })}>
                Cancel
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Payroll"
        title="Salary Revision"
        description={
          bulk
            ? 'Bulk upload — download the template, upload it filled, check and fix every row, then send for approval.'
            : "Employee-wise salary revision requests — draft or submit for approval; approving versions the employee's salary and can generate an arrear."
        }
        actions={
          bulk ? undefined : (
            <div className="flex items-center gap-2">
              <div className="relative" ref={bulkMenuRef}>
                <Button aria-haspopup="menu" aria-expanded={bulkMenuOpen} onClick={() => setBulkMenuOpen((o) => !o)}>
                  Bulk Upload ▾
                </Button>
                {bulkMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 z-30 mt-1 flex w-72 flex-col rounded-xl border p-1.5 shadow-lg"
                    style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}
                  >
                    {([
                      ['download', 'Download template', 'Excel with your employees and current gross'],
                      ['upload', 'Upload filled template', 'Read it and review before sending'],
                    ] as const).map(([mode, title, hint]) => (
                      <button
                        key={mode}
                        type="button"
                        role="menuitem"
                        className="flex flex-col rounded-lg px-3 py-2 text-left hover:bg-[var(--bg-hover)]"
                        onClick={() => {
                          setBulkMenuOpen(false);
                          setBulk(mode);
                        }}
                      >
                        <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{title}</span>
                        <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>{hint}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <Button variant="primary" onClick={() => setAddOpen(true)}>
                Add Revision
              </Button>
            </div>
          )
        }
      />

      {bulk ? (
        <RevisionBulkUpload start={bulk} onExit={() => setBulk(null)} onSaved={fetchData} />
      ) : error ? (
        <Alert tone="danger">{error}</Alert>
      ) : (
        <div>
          <StatusFilterTabs tabs={tabs} />
          <DataTable
            variant="card"
            columns={columns}
            data={f.filtered}
            filters={f.controls}
            loading={loading}
            emptyMessage={tabs.value ? `No ${tabs.value.replace(/_/g, ' ')} salary revisions.` : 'No salary revisions yet.'}
          />
        </div>
      )}

      <AddRevisionModal isOpen={addOpen} onClose={() => setAddOpen(false)} onCreated={fetchData} employees={employees} />

      <ConfirmDialog
        isOpen={!!confirm}
        title={confirm?.action === 'release-hold' ? 'Release Hold' : 'Cancel Revision'}
        message={
          confirm?.action === 'release-hold'
            ? 'This revision will return to Submitted status.'
            : 'This revision request will be cancelled. This cannot be undone.'
        }
        confirmLabel={confirm?.action === 'release-hold' ? 'Release' : 'Cancel Revision'}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          if (!confirm) return;
          const path = confirm.action;
          callAction(confirm.row.id, path).catch((e) => toast.error(e.message));
          setConfirm(null);
        }}
      />

      <ApproveRevisionModal
        revision={approveRow && {
          id: approveRow.id,
          employeeLabel: `${approveRow.employee.oldEmployeeCode ? `${approveRow.employee.oldEmployeeCode} — ` : ''}${approveRow.employee.firstName} ${approveRow.employee.lastName}`,
          currentGross: approveRow.currentGross,
          revisedGross: approveRow.revisedGross,
          effectiveFrom: approveRow.effectiveFrom,
        }}
        onClose={() => setApproveRow(null)}
        onApprove={async (id, plannedArrear) => {
          try {
            await callAction(id, 'approve', plannedArrear === undefined ? undefined : { plannedArrear });
            setApproveRow(null);
          } catch (e) {
            toast.error(e instanceof Error ? e.message : 'Failed to approve');
          }
        }}
      />

      <ReasonModal
        isOpen={!!reasonModal}
        title={reasonModal?.action === 'reject' ? 'Reject Revision' : 'Hold Revision'}
        label={reasonModal?.action === 'reject' ? 'Reject Reason' : 'Hold Reason'}
        onClose={() => setReasonModal(null)}
        onSubmit={async (reason) => {
          if (!reasonModal) return;
          const key = reasonModal.action === 'reject' ? 'rejectReason' : 'holdReason';
          await callAction(reasonModal.row.id, reasonModal.action, { [key]: reason });
        }}
      />
    </div>
  );
}
