/**
 * Compliance > Form 15 — Leave with Wages register: per employee × leave
 * type opening/accrued/availed/encashed/closing for a leave year
 * (GET /api/compliance/form-15 over LeaveBalance).
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { DataTable, PageHeader, SearchableSelect, SectionCard, Spinner, useToast, type Column } from '@/components/ui';

interface LwRow {
  id: number;
  employeeCode: string;
  employeeName: string;
  leaveType: string | null;
  opening: number;
  carryForwardIn: number;
  accrued: number;
  availed: number;
  encashed: number;
  lapsed: number;
  closing: number;
}

const YEAR = new Date().getUTCFullYear();
const num = (v: number) => (v === 0 ? '—' : v.toFixed(1));

export default function Form15Page() {
  const toast = useToast();
  const [year, setYear] = useState(YEAR);
  const [rows, setRows] = useState<LwRow[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (y: number) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/compliance/form-15?year=${y}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load register');
      setRows(j.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load(year);
  }, [year, load]);

  const columns: Column<LwRow>[] = useMemo(() => [
    { key: 'employeeCode', label: 'Code', render: (r) => <span className="font-mono text-xs">{r.employeeCode}</span> },
    { key: 'employeeName', label: 'Employee' },
    { key: 'leaveType', label: 'Leave Type', render: (r) => r.leaveType ?? '—' },
    { key: 'opening', label: 'Opening', numeric: true, numericValue: (r) => r.opening, render: (r) => num(r.opening) },
    { key: 'carryForwardIn', label: 'Carried In', numeric: true, numericValue: (r) => r.carryForwardIn, render: (r) => num(r.carryForwardIn) },
    { key: 'accrued', label: 'Accrued', numeric: true, numericValue: (r) => r.accrued, render: (r) => num(r.accrued) },
    { key: 'availed', label: 'Availed', numeric: true, numericValue: (r) => r.availed, render: (r) => num(r.availed) },
    { key: 'encashed', label: 'Encashed', numeric: true, numericValue: (r) => r.encashed, render: (r) => num(r.encashed) },
    { key: 'lapsed', label: 'Lapsed', numeric: true, numericValue: (r) => r.lapsed, render: (r) => num(r.lapsed) },
    { key: 'closing', label: 'Closing', numeric: true, numericValue: (r) => r.closing, render: (r) => <span className="font-semibold">{num(r.closing)}</span> },
  ], []);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Compliance"
        title="Form 15 — Leave with Wages"
        description="Annual leave-with-wages register: per employee per leave type — opening, accrued, availed, encashed, closing."
      />

      <SectionCard title="Leave Year">
        <div className="w-40">
          <SearchableSelect
            options={[YEAR, YEAR - 1].map((y) => ({ label: `${y}`, value: y }))}
            value={year}
            onChange={(v) => setYear(Number(v))}
          />
        </div>
      </SectionCard>

      <SectionCard title={`Leave Register — ${year}`}>
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <DataTable columns={columns} data={rows} emptyMessage="No leave balances for this year." />
        )}
      </SectionCard>
    </div>
  );
}
