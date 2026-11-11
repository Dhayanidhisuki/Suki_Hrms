/**
 * Permission Policy & Usage — the HR/admin view. Sets the company's monthly
 * short-leave allowance and shows every employee's usage against it for a
 * chosen month.
 *
 * Employees apply on /ess/permission; the two-stage approval queue is
 * /approvals/workforce/permission. This page is neither — it is the policy
 * dial plus the company-wide picture of who is using it.
 */

'use client';

import { usePersistedState } from '@/hooks/usePersistedState';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { Users, Clock, CircleAlert, Timer } from 'lucide-react';
import { DataTable, StatusBadge, PageHeader, SectionCard, KPICard, KPIGrid, Button, SearchableSelect, ConfirmDialog, PreviewButton, useToast, type Column } from '@/components/ui';
import { handleExport, exportBlob, type ExportOptions } from '@/lib/export-utils';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { EMP_ID_LABEL } from '@/lib/employeeId';

interface UsageRow {
  id: number;
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  department: string | null;
  approvedHours: number;
  pendingHours: number;
  usedHours: number;
  remainingHours: number;
  excessHours: number;
}

interface Totals {
  employees: number;
  usingPermission: number;
  overAllowance: number;
  totalHours: number;
}

const MONTHS = Array.from({ length: 12 }, (_, i) => ({
  value: i + 1,
  label: new Date(2000, i, 1).toLocaleString('default', { month: 'long' }),
}));

const USAGE_DEF: FilterDef<UsageRow> = {
  key: 'usage',
  label: 'Usage',
  options: [
    { value: 'using', label: 'Using permission', test: (r) => r.usedHours > 0 },
    { value: 'over', label: 'Over allowance', test: (r) => r.excessHours > 0 },
    { value: 'pending', label: 'Awaiting approval', test: (r) => r.pendingHours > 0 },
  ],
};

// Hours are stored as decimal hours (0.5 = 30 min); show them as h/min so
// "0.5h" isn't misread as 50 minutes.
function hrs(hours: number | string): string {
  const total = Math.round(Number(hours) * 60);
  if (!Number.isFinite(total)) return '—';
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export default function PermissionPolicyPage() {
  const toast = useToast();
  const now = new Date();
  const [year, setYear] = usePersistedState('year', now.getUTCFullYear());
  const [month, setMonth] = usePersistedState('month', now.getUTCMonth() + 1);

  const [rows, setRows] = useState<UsageRow[]>([]);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [allowance, setAllowance] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);

  // Department is on the row already; Designation / Employee Type come from the employee directory.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<UsageRow>[]>(
    () => [
      { key: 'department', label: 'Departments', get: (r) => r.department },
      ...(directory.byId.size > 0
        ? ([
            { key: 'designation', label: 'Designations', get: (r) => directory.byId.get(r.employeeId)?.designation },
            { key: 'employeeType', label: 'Employee Types', get: (r) => directory.byId.get(r.employeeId)?.employeeType },
            { key: 'unit', label: 'Units', get: (r) => directory.byId.get(r.employeeId)?.unit },
          ] as FilterDef<UsageRow>[])
        : []),
      USAGE_DEF,
    ],
    [directory],
  );
  const dropdowns = useTableFilters(rows, filterDefs);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/permission/summary?year=${year}&month=${month}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Failed to load');
      const json: { data: UsageRow[]; totals: Totals; freeHoursPerMonth: number } = await res.json();
      setRows(json.data ?? []);
      setTotals(json.totals);
      setAllowance(json.freeHoursPerMonth);
      setDraft(String(json.freeHoursPerMonth));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, [year, month, toast]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const saveAllowance = async () => {
    setConfirmSaveOpen(false);
    setSaving(true);
    try {
      const res = await fetch('/api/masters/permission-policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ freeHoursPerMonth: Number(draft) }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const fe = body?.details?.fieldErrors as Record<string, string[]> | undefined;
        throw new Error(fe ? Object.values(fe).flat().join(', ') : body.error ?? 'Could not save');
      }
      toast.success(`Allowance set to ${hrs(Number(draft))} per month.`);
      await fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  const columns: Column<UsageRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => r.employeeCode ? `${r.employeeCode} — ${r.employeeName}` : r.employeeName },
    { key: 'department', label: 'Department', render: (r) => r.department ?? '—' },
    { key: 'approvedHours', label: 'Approved', numeric: true, numericValue: (r) => r.approvedHours, render: (r) => hrs(r.approvedHours) },
    { key: 'pendingHours', label: 'Awaiting', numeric: true, numericValue: (r) => r.pendingHours, render: (r) => hrs(r.pendingHours) },
    {
      key: 'usedHours', label: 'Used', numeric: true, numericValue: (r) => r.usedHours,
      render: (r) => <span className="font-semibold">{hrs(r.usedHours)}</span>,
    },
    { key: 'remainingHours', label: 'Remaining', numeric: true, numericValue: (r) => r.remainingHours, render: (r) => hrs(r.remainingHours) },
    {
      key: 'excessHours',
      label: 'Over Allowance',
      numeric: true,
      numericValue: (r) => r.excessHours,
      render: (r) =>
        r.excessHours > 0 ? (
          <StatusBadge tone="danger">+{hrs(r.excessHours)}</StatusBadge>
        ) : (
          <span style={{ color: 'var(--text-secondary)' }}>—</span>
        ),
    },
  ];

  const inputStyle = { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' };

  // Shared by the export buttons and Preview, so the preview is exactly the saved file.
  const exportOptions = (fmt: 'csv' | 'excel' | 'pdf'): ExportOptions => ({
    filename: `permission-usage_${year}-${String(month).padStart(2, '0')}`,
    data: dropdowns.filtered.map((r) => ({
      [EMP_ID_LABEL]: r.employeeCode, Employee: r.employeeName, Department: r.department ?? '',
      Approved: r.approvedHours, Awaiting: r.pendingHours, Used: r.usedHours,
      Remaining: r.remainingHours, 'Over Allowance': r.excessHours,
    })),
    format: fmt,
    title: `Permission Usage — ${MONTHS[month - 1].label} ${year}`,
  });

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Requests"
        title="Permission Policy & Usage"
        description="Set the monthly short-leave allowance and see how much of it each employee has used. Employees spend it in any split they like; hours beyond the allowance are flagged, not deducted automatically."
      />

      <SectionCard title="Monthly Allowance">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-xs uppercase" style={{ color: 'var(--text-secondary)' }}>Hours per employee, per month</label>
            <input
              type="number"
              min="0"
              step="0.25"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="w-40 rounded-lg border px-3 py-2 text-sm"
              style={inputStyle}
            />
          </div>
          <Button variant="primary" onClick={() => setConfirmSaveOpen(true)} disabled={saving || draft === '' || Number(draft) === allowance} loading={saving}>
            {saving ? 'Saving…' : 'Save Allowance'}
          </Button>
          <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Applies to every employee in the company. Quarter-hour steps.
          </span>
        </div>
      </SectionCard>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
        <div className="flex items-center gap-2">
          <div className="w-36">
            <SearchableSelect
              value={month}
              onChange={(v) => setMonth(Number(v))}
              options={MONTHS.map((m) => ({ label: m.label, value: m.value }))}
            />
          </div>
          <input
            type="number" step="any"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="w-24 rounded-lg border px-3 py-2 text-sm"
            style={inputStyle}
          />
        </div>
        <div className="flex items-center gap-2">
          <PreviewButton
            source={() => exportBlob(exportOptions('pdf')).then((x) => x.blob)}
            title={`Permission Usage — ${MONTHS[month - 1].label} ${year}`}
            fileName={`permission-usage_${year}-${String(month).padStart(2, '0')}.pdf`}
            variant="primary"
            size="sm"
            disabled={dropdowns.filtered.length === 0}
          />
          {(['csv', 'excel', 'pdf'] as const).map((fmt) => (
            <Button
              key={fmt}
              size="sm"
              variant="primary"
              disabled={dropdowns.filtered.length === 0}
              onClick={() => handleExport(exportOptions(fmt))}
            >
              {fmt.toUpperCase()}
            </Button>
          ))}
        </div>
      </div>

      {totals && (
        <KPIGrid columns={4}>
          <KPICard label="Employees" value={totals.employees} tone="info" icon={<Users />} />
          <KPICard label="Used Permission" value={totals.usingPermission} tone="info" icon={<Clock />} />
          <KPICard label="Over Allowance" value={totals.overAllowance} tone={totals.overAllowance > 0 ? 'danger' : 'success'} icon={<CircleAlert />} />
          <KPICard label="Total Hours" value={hrs(totals.totalHours)} tone="accent" icon={<Timer />} />
        </KPIGrid>
      )}

      <SectionCard title="Employee Usage" count={loading ? undefined : dropdowns.filtered.length} flush>
        <DataTable
          variant="card"
          columns={columns}
          data={dropdowns.filtered}
          loading={loading}
          zebra
          filters={dropdowns.controls}
          emptyMessage={dropdowns.activeCount > 0 ? 'No employees match these filters.' : 'No active employees.'}
        />
      </SectionCard>

      <ConfirmDialog
        title="Change Monthly Allowance"
        message={`Set the company-wide monthly short-leave allowance to ${draft !== '' ? hrs(Number(draft)) : '—'}${allowance !== null ? ` (currently ${hrs(allowance)})` : ''}? This applies to every employee going forward.`}
        isOpen={confirmSaveOpen}
        onConfirm={saveAllowance}
        onClose={() => setConfirmSaveOpen(false)}
        confirmLabel="Save Allowance"
      />
    </div>
  );
}
