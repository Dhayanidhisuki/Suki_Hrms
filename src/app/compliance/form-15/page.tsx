/**
 * Compliance > Form 15 — Leave with Wages register:
 *  - yearly register per employee × leave type (LeaveBalance), or
 *  - KUN monthly register — Part I leave categories (EL / Medical / Other /
 *    Maternity begin-earned-availed-end from LeaveTransaction) and Part II
 *    wage register for the month from PayrollLines.
 * GET /api/compliance/form-15?year=[&month=][&format=csv]
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { Button, DataTable, PageHeader, PreviewButton, SearchableSelect, SectionCard, Spinner, useToast, type Column } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import { csvTableBlob, downloadUrl, exportCsv } from '@/lib/downloadUrl';
import { inr } from '@/lib/payrollSummaryTypes';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { usePersistedState } from '@/hooks/usePersistedState';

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

type Cell = { begin: number; earned: number; availed: number; end: number };
interface Part1Row {
  employeeCode: string; employeeName: string; department: string | null; designation: string | null;
  leave: { earned: Cell; medical: Cell; other: Cell; maternity: Cell };
}
interface Part2Row {
  employeeCode: string; employeeName: string; daysWorked: number;
  basic: number; da: number; hra: number; otherAllowance: number; otWages: number; leaveWages: number;
  grossWages: number; pf: number; esi: number; lwf: number; otherDeductions: number; totalDeductions: number;
  netWages: number; paymentDate: string | null; remarks: string;
}
interface MonthlyData { year: number; month: number; part1: Part1Row[]; part2: Part2Row[] }

const YEAR = new Date().getUTCFullYear();
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const num = (v: number) => (v === 0 ? '—' : v.toFixed(1));
const th = 'px-2 py-1.5 text-[11px] font-semibold whitespace-nowrap';
const thN = `${th} text-right`;
const td = 'px-2 py-1.5 text-xs whitespace-nowrap';
const tdN = `${td} text-right tabular-nums`;

export default function Form15Page() {
  const toast = useToast();
  const [year, setYear] = usePersistedState('year', YEAR);
  const [month, setMonth] = usePersistedState<number | ''>('month', '');
  const [rows, setRows] = useState<LwRow[]>([]);
  const [monthly, setMonthly] = useState<MonthlyData | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (y: number, m: number | '') => {
    setLoading(true);
    try {
      const res = await fetch(`/api/compliance/form-15?year=${y}${m ? `&month=${m}` : ''}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load register');
      if (m) { setMonthly(j); setRows([]); } else { setRows(j.data ?? []); setMonthly(null); }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
      setRows([]); setMonthly(null);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    queueMicrotask(() => void load(year, month));
  }, [year, month, load]);

  const columns: Column<LwRow>[] = useMemo(() => [
    { key: 'employeeCode', label: EMP_ID_LABEL, render: (r) => <span className="font-mono text-xs">{r.employeeCode}</span> },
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

  // The server CSV covers the monthly register only; the yearly register is
  // already loaded, so it is exported straight from the table rows.
  const yearHeaders = [EMP_ID_LABEL, 'Employee', 'Leave Type', 'Opening', 'Carried In', 'Accrued', 'Availed', 'Encashed', 'Lapsed', 'Closing'];
  const yearRows = () => rows.map((r) => [r.employeeCode, r.employeeName, r.leaveType ?? '', r.opening, r.carryForwardIn, r.accrued, r.availed, r.encashed, r.lapsed, r.closing]);
  const exportYearCsv = () => {
    exportCsv(`form-15-${year}`, yearHeaders, yearRows());
  };

  const cat = (label: string, c: Cell, earned = true) => (
    <>
      <td className={tdN}>{num(c.begin)}</td>
      {earned && <td className={tdN}>{num(c.earned)}</td>}
      <td className={tdN}>{num(c.availed)}</td>
      <td className={tdN}>{num(c.end)}</td>
    </>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Compliance"
        title="Form 15 — Leave with Wages"
        description="Leave-with-wages register — yearly balances, or the KUN monthly register (Part I leave categories + Part II wage register)."
      />

      <SectionCard
        title="Period"
        actions={
          <>
            {/* Follows the same switch as Export: the server's monthly register, or the yearly CSV built from the table. */}
            <PreviewButton
              disabled={loading || (!month && rows.length === 0)}
              source={month ? `/api/compliance/form-15?year=${year}&month=${month}&format=csv` : async () => csvTableBlob(yearHeaders, yearRows())}
              title={month ? `Form 15 — ${MONTHS[month - 1]} ${year}` : `Form 15 — ${year}`}
              fileName={month ? `form-15-${year}-${month}.csv` : `form-15-${year}.csv`}
            />
            <Button
              variant="secondary"
              size="sm"
              disabled={loading || (!month && rows.length === 0)}
              onClick={month ? () => downloadUrl(`/api/compliance/form-15?year=${year}&month=${month}&format=csv`) : exportYearCsv}
              leftIcon={<Icon name="export" size={14} />}
            >
              Export CSV
            </Button>
          </>
        }
      >
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-40">
            <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Year</div>
            <SearchableSelect options={[YEAR, YEAR - 1].map((y) => ({ label: `${y}`, value: y }))} value={year} onChange={(v) => setYear(Number(v))} />
          </div>
          <div className="w-48">
            <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Month (optional)</div>
            <SearchableSelect
              options={[{ label: 'Whole year', value: '' }, ...MONTHS.map((m, i) => ({ label: m, value: i + 1 }))]}
              value={month}
              onChange={(v) => setMonth(v === '' ? '' : Number(v))}
            />
          </div>
        </div>
      </SectionCard>

      {loading ? (
        <div className="flex justify-center py-10"><Spinner /></div>
      ) : monthly ? (
        <>
          <SectionCard title={`Part I — Leave Register · ${MONTHS[monthly.month - 1]} ${monthly.year}`} flush>
            <div className="overflow-x-auto">
              <table className="w-full text-xs" style={{ minWidth: 1000 }}>
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                    <th className={th} rowSpan={2}>{EMP_ID_LABEL}</th>
                    <th className={th} rowSpan={2}>Worker</th>
                    <th className={`${th} text-center`} colSpan={4}>Earned Leave</th>
                    <th className={`${th} text-center`} colSpan={3}>Medical Leave</th>
                    <th className={`${th} text-center`} colSpan={3}>Other Leave</th>
                    <th className={`${th} text-center`} colSpan={3}>Maternity</th>
                  </tr>
                  <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                    {['Begin', 'Earned', 'Availed', 'End', 'Begin', 'Availed', 'End', 'Begin', 'Availed', 'End', 'Begin', 'Availed', 'End'].map((h, i) => (
                      <th key={i} className={thN}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {monthly.part1.map((r) => (
                    <tr key={r.employeeCode} style={{ borderTop: '1px solid var(--border-main)' }}>
                      <td className={`${td} font-mono`}>{r.employeeCode}</td>
                      <td className={td}>{r.employeeName}</td>
                      {cat('earned', r.leave.earned)}
                      {cat('medical', r.leave.medical, false)}
                      {cat('other', r.leave.other, false)}
                      {cat('maternity', r.leave.maternity, false)}
                    </tr>
                  ))}
                  {monthly.part1.length === 0 && (
                    <tr><td colSpan={15} className={`${td} py-6 text-center`} style={{ color: 'var(--text-muted)' }}>No employees on roll.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>

          <SectionCard title={`Part II — Wage Register · ${MONTHS[monthly.month - 1]} ${monthly.year}`} description={monthly.part2.length === 0 ? 'No payroll run for this month.' : undefined} flush>
            <div className="overflow-x-auto">
              <table className="w-full text-xs" style={{ minWidth: 1300 }}>
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                    <th className={th}>{EMP_ID_LABEL}</th><th className={th}>Worker</th><th className={thN}>Days</th>
                    <th className={thN}>Basic</th><th className={thN}>DA</th><th className={thN}>HRA</th><th className={thN}>Other Allow.</th>
                    <th className={thN}>OT Wages</th><th className={thN}>Leave Wages</th><th className={thN}>Gross</th>
                    <th className={thN}>PF</th><th className={thN}>ESI</th><th className={thN}>LWF</th>
                    <th className={thN}>Other Ded.</th><th className={thN}>Total Ded.</th><th className={thN}>Net Wages</th>
                    <th className={th}>Payment Date</th><th className={th}>Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {monthly.part2.map((r) => (
                    <tr key={r.employeeCode} style={{ borderTop: '1px solid var(--border-main)' }}>
                      <td className={`${td} font-mono`}>{r.employeeCode}</td>
                      <td className={td}>{r.employeeName}</td>
                      <td className={tdN}>{r.daysWorked}</td>
                      <td className={tdN}>{inr(r.basic)}</td><td className={tdN}>{inr(r.da)}</td><td className={tdN}>{inr(r.hra)}</td>
                      <td className={tdN}>{inr(r.otherAllowance)}</td><td className={tdN}>{inr(r.otWages)}</td><td className={tdN}>{inr(r.leaveWages)}</td>
                      <td className={tdN}>{inr(r.grossWages)}</td>
                      <td className={tdN}>{inr(r.pf)}</td><td className={tdN}>{inr(r.esi)}</td><td className={tdN}>{inr(r.lwf)}</td>
                      <td className={tdN}>{inr(r.otherDeductions)}</td><td className={tdN}>{inr(r.totalDeductions)}</td>
                      <td className={`${tdN} font-semibold`}>{inr(r.netWages)}</td>
                      <td className={td}>{r.paymentDate ?? '—'}</td>
                      <td className={td}>{r.remarks || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </>
      ) : (
        <SectionCard title={`Leave Register — ${year}`}>
          <DataTable columns={columns} data={rows} emptyMessage="No leave balances for this year." />
        </SectionCard>
      )}
    </div>
  );
}
