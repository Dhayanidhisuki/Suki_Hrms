/**
 * Attendance Regularization Summary — shows counts of all pending and
 * resolved regularization requests (mispunch, permission, OT) for a month.
 * HR uses this to track what needs action before payroll.
 */

'use client';

import { usePersistedState } from '@/hooks/usePersistedState';
import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { Clock, Fingerprint, Timer, ListChecks } from 'lucide-react';
import { PageHeader, SectionCard, KPICard, KPIGrid, SummaryList, SearchableSelect, useToast } from '@/components/ui';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';

interface SummaryData {
  period: { year: number; month: number };
  counts: {
    mispunch: Record<string, number>;
    permission: Record<string, number>;
    ot: Record<string, number>;
  };
  employees: Array<{
    employeeId: number;
    employeeCode: string;
    oldEmployeeCode: string | null;
    name: string;
    mispunch: { pending: number; approved: number; rejected: number };
    permission: { pending: number; approved: number; rejected: number; excessHours: number };
    ot: { pending: number; approved: number; rejected: number; otMinutes: number };
  }>;
}

type EmployeeRow = SummaryData['employees'][number];

const REQUEST_DEF: FilterDef<EmployeeRow> = {
  key: 'requests',
  label: 'Requests',
  options: [
    { value: 'pending-mispunch', label: 'Pending mispunch', test: (e) => e.mispunch.pending > 0 },
    { value: 'pending-permission', label: 'Pending permission', test: (e) => e.permission.pending > 0 },
    { value: 'pending-ot', label: 'Pending OT', test: (e) => e.ot.pending > 0 },
    { value: 'perm-excess', label: 'Permission excess', test: (e) => e.permission.excessHours > 0 },
    { value: 'ot', label: 'Has OT minutes', test: (e) => e.ot.otMinutes > 0 },
  ],
};

export default function RegularizationSummaryPage() {
  const toast = useToast();
  const [data, setData] = useState<SummaryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [year, setYear] = usePersistedState('year', new Date().getUTCFullYear());
  const [month, setMonth] = usePersistedState('month', new Date().getUTCMonth() + 1);

  // Per-employee table: org dimensions come from the directory (rows carry only an employee id).
  const directory = useEmployeeDirectory();
  const hasDirectory = directory.byId.size > 0;
  const employeeRows = useMemo(() => data?.employees ?? [], [data]);
  const filterDefs = useMemo<FilterDef<EmployeeRow>[]>(
    () => [
      ...(hasDirectory
        ? ([
            { key: 'department', label: 'Departments', get: (e) => directory.byId.get(e.employeeId)?.department },
            { key: 'designation', label: 'Designations', get: (e) => directory.byId.get(e.employeeId)?.designation },
            { key: 'employeeType', label: 'Employee Types', get: (e) => directory.byId.get(e.employeeId)?.employeeType },
            { key: 'unit', label: 'Units', get: (e) => directory.byId.get(e.employeeId)?.unit },
          ] as FilterDef<EmployeeRow>[])
        : []),
      REQUEST_DEF,
    ],
    [directory, hasDirectory],
  );
  const employeeFilters = useTableFilters(employeeRows, filterDefs);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/attendance/regularization-summary?year=${year}&month=${month}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const json = await res.json();
      setData(json);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [year, month, toast]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const totalPending = data
    ? data.counts.mispunch.pending_manager + data.counts.mispunch.pending_hr +
      data.counts.permission.pending_manager + data.counts.permission.pending_hr +
      data.counts.ot.pending_manager + data.counts.ot.pending_hr
    : 0;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Attendance"
        title="Regularization Summary"
        description="All attendance regularization requests for the month — track what needs action before payroll."
        actions={
          <div className="flex flex-wrap items-center gap-2 rounded-lg border p-1.5" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
            <div className="w-20">
              <SearchableSelect
                value={month}
                onChange={(v) => setMonth(Number(v))}
                options={Array.from({ length: 12 }, (_, i) => ({ label: String(i + 1), value: i + 1 }))}
              />
            </div>
            <input
              type="number" step="any"
              value={year}
              onChange={(e) => setYear(parseInt(e.target.value))}
              className="w-20 rounded-lg border px-3 py-1.5 text-sm"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
            />
          </div>
        }
      />

      {loading && <div className="text-sm" style={{ color: 'var(--text-secondary)' }}>Loading…</div>}

      {data && !loading && (
        <div className="space-y-4">
          <KPIGrid columns={4}>
            <KPICard label="Total Pending" value={totalPending} tone={totalPending > 0 ? 'warning' : 'success'} icon={<ListChecks />} />
            <KPICard label="Mispunch" value={data.counts.mispunch.pending_manager + data.counts.mispunch.pending_hr} subtitle="pending" tone="info" icon={<Fingerprint />} />
            <KPICard label="Permission" value={data.counts.permission.pending_manager + data.counts.permission.pending_hr} subtitle="pending" tone="info" icon={<Clock />} />
            <KPICard label="OT Approvals" value={data.counts.ot.pending_manager + data.counts.ot.pending_hr} subtitle="pending" tone="info" icon={<Timer />} />
          </KPIGrid>

          {/* Counts by type */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="space-y-2">
              <SummaryList
                title="Mispunch"
                rows={[
                  ['Pending (Manager)', data.counts.mispunch.pending_manager],
                  ['Pending (HR)', data.counts.mispunch.pending_hr],
                  { label: 'Approved', value: data.counts.mispunch.approved, tone: 'success' },
                  { label: 'Rejected', value: data.counts.mispunch.rejected, tone: 'danger' },
                  ['Cancelled', data.counts.mispunch.cancelled ?? 0],
                ]}
              />
              <Link href="/workforce/mispunch" className="inline-block text-xs underline" style={{ color: 'var(--primary)' }}>Go to Mispunch →</Link>
            </div>

            <div className="space-y-2">
              <SummaryList
                title="Permission"
                rows={[
                  ['Pending (Manager)', data.counts.permission.pending_manager],
                  ['Pending (HR)', data.counts.permission.pending_hr],
                  { label: 'Approved', value: data.counts.permission.approved, tone: 'success' },
                  { label: 'Rejected', value: data.counts.permission.rejected, tone: 'danger' },
                  ['Cancelled', data.counts.permission.cancelled ?? 0],
                  {
                    label: 'Excess → LOP',
                    value: `${(data.counts.permission.excessHours ?? 0).toFixed(2)} h · ${data.counts.permission.excess} request${data.counts.permission.excess === 1 ? '' : 's'}`,
                    tone: 'warning',
                  },
                ]}
              />
              <Link href="/workforce/permission" className="inline-block text-xs underline" style={{ color: 'var(--primary)' }}>Go to Permission →</Link>
            </div>

            <SummaryList
              title="Overtime"
              rows={[
                ['Pending (Manager)', data.counts.ot.pending_manager],
                ['Pending (HR)', data.counts.ot.pending_hr],
                { label: 'Approved (OT)', value: data.counts.ot.approved - data.counts.ot.comp_off, tone: 'success' },
                { label: 'Approved (Comp-Off)', value: data.counts.ot.comp_off, tone: 'success' },
                { label: 'Rejected', value: data.counts.ot.rejected, tone: 'danger' },
              ]}
            />
          </div>

          {/* Per-employee breakdown */}
          {data.employees.length > 0 && (
            <SectionCard title="Per-Employee Breakdown" count={employeeFilters.filtered.length} flush>
              <div className="flex flex-wrap items-center gap-2 px-4 pt-3">{employeeFilters.controls}</div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                      <th className="px-3 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>{EMP_ID_LABEL}</th>
                      <th className="px-3 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Name</th>
                      <th className="px-3 py-2 text-right font-medium" style={{ color: 'var(--text-secondary)' }}>Mispunch (P/A/R)</th>
                      <th className="px-3 py-2 text-right font-medium" style={{ color: 'var(--text-secondary)' }}>Permission (P/A/R)</th>
                      <th className="px-3 py-2 text-right font-medium" style={{ color: 'var(--text-secondary)' }}>Perm Excess (hrs)</th>
                      <th className="px-3 py-2 text-right font-medium" style={{ color: 'var(--text-secondary)' }}>OT (P/A/R)</th>
                      <th className="px-3 py-2 text-right font-medium" style={{ color: 'var(--text-secondary)' }}>OT Minutes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {employeeFilters.filtered.map((e, i) => (
                      <tr key={e.employeeId} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : 'transparent' }}>
                        <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{empId(e)}</td>
                        <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{e.name}</td>
                        <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{e.mispunch.pending}/{e.mispunch.approved}/{e.mispunch.rejected}</td>
                        <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{e.permission.pending}/{e.permission.approved}/{e.permission.rejected}</td>
                        <td className="px-3 py-2 text-right tabular-nums" style={{ color: e.permission.excessHours > 0 ? 'var(--color-warning)' : 'var(--text-secondary)' }}>{e.permission.excessHours.toFixed(2)}</td>
                        <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{e.ot.pending}/{e.ot.approved}/{e.ot.rejected}</td>
                        <td className="px-3 py-2 text-right tabular-nums" style={{ color: e.ot.otMinutes > 0 ? 'var(--text-primary)' : 'var(--text-secondary)' }}>{e.ot.otMinutes}</td>
                      </tr>
                    ))}
                    {employeeFilters.filtered.length === 0 && (
                      <tr>
                        <td colSpan={7} className="px-3 py-6 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
                          No employees match these filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}
        </div>
      )}
    </div>
  );
}
