/**
 * Salary Register — Reports > Payroll > Salary Statement.
 *
 * The automated form of KUN's manually maintained "Salary Register"
 * workbook (checklist item 1): one row per employee for one payroll period,
 * the workbook's exact 45-column layout — identity, fixed salary structure,
 * days, earned components, the named statutory + non-statutory deduction
 * columns, net and bank details.
 *
 * The full-column export (CSV and Excel, with the company/address/title
 * rows the manual workbook carries) is a drop-in replacement for the
 * existing filing; the on-screen table hides a few sparse columns for
 * readability, exactly like the OT register does.
 *
 * The previous generic "complete payroll report" lives on at
 * /reports/payroll/detail — linked from the header for raw
 * component-by-component inspection.
 */

'use client';

import { useState, useEffect, useCallback, useMemo, type CSSProperties } from 'react';
import Link from 'next/link';
import { downloadXlsx, buildCsv, downloadCsv, type Cell } from '@/lib/payroll/incentiveExport';
import {
  Alert,
  Button,
  PageHeader,
  SearchableSelect,
  SectionCard,
  Spinner,
  useToast,
} from '@/components/ui';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { usePersistedState } from '@/hooks/usePersistedState';

interface RegisterRow {
  employeeId: number;
  slNo: number;
  employeeCode: string;
  employeeName: string;
  monthYearLabel: string;
  department: string | null;
  designation: string | null;
  dateOfJoining: string | null;
  gender: string | null;
  salStructure: string | null;
  category: string | null;

  fixedGross: number;
  fixedBasic: number;
  fixedHra: number;
  fixedLta: number;
  fixedMediAllow: number;
  fixedEduAllow: number;
  actualGross: number;

  salCalDays: number;
  lopAvailed: number;
  payDays: number;

  earnedBasic: number;
  earnedHra: number;
  earnedLta: number;
  earnedMediAllow: number;
  earnedEduAllow: number;
  earnedAddHra: number;
  totalEarning: number;

  canteenDed: number;
  lwf: number;
  mobileDed: number;
  otherDed: number;
  mediclaim: number;
  salaryAdv: number;
  snacksDed: number;
  pf: number;
  esi: number;
  pt: number;
  tds: number;
  otherDeduction: number;
  totalDeduction: number;

  netAmount: number;
  bankAccountNumber: string | null;
  bankIfsc: string | null;
  bankName: string | null;
  remark: string;
}

interface Totals {
  fixedGross: number;
  actualGross: number;
  totalEarning: number;
  totalDeduction: number;
  netAmount: number;
  headcount: number;
}

interface RegisterData {
  run: { id: number; year: number; month: number; status: string } | null;
  rows: RegisterRow[];
  totals: Totals;
}

const MONTH_OPTIONS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
].map((label, i) => ({ value: i + 1, label }));

/**
 * Register columns, in the workbook's exact order.
 *
 * `uiHidden` keeps a column out of the on-screen table only — every export
 * always writes the full set, so the downloaded file stays a drop-in
 * replacement for the manual workbook.
 */
const REGISTER_COLUMNS: {
  key: keyof RegisterRow;
  label: string;
  numeric?: boolean;
  width: number;
  uiHidden?: boolean;
  total?: keyof Totals;
}[] = [
  { key: 'slNo', label: 'Sl No', width: 6 },
  { key: 'employeeCode', label: 'Emp ID', width: 10 },
  { key: 'employeeName', label: 'Employee Name', width: 24 },
  { key: 'monthYearLabel', label: 'Month/Year', width: 11, uiHidden: true },
  { key: 'department', label: 'Department', width: 16 },
  { key: 'designation', label: 'Designation', width: 18, uiHidden: true },
  { key: 'dateOfJoining', label: 'Date of Joining', width: 14 },
  { key: 'gender', label: 'Gender', width: 8 },
  { key: 'salStructure', label: 'Sal Structure', width: 12, uiHidden: true },
  { key: 'category', label: 'Category', width: 11 },
  { key: 'fixedGross', label: 'Fixed Gross', numeric: true, width: 12, total: 'fixedGross' },
  { key: 'fixedBasic', label: 'BASIC', numeric: true, width: 11 },
  { key: 'fixedHra', label: 'HRA', numeric: true, width: 10 },
  { key: 'fixedLta', label: 'LTA', numeric: true, width: 9 },
  { key: 'fixedMediAllow', label: 'MEDI ALLOW', numeric: true, width: 12 },
  { key: 'fixedEduAllow', label: 'EDU ALLOW', numeric: true, width: 11 },
  { key: 'actualGross', label: 'ACTUAL GROSS', numeric: true, width: 13, total: 'actualGross' },
  { key: 'salCalDays', label: 'Sal Cal Days', width: 12 },
  { key: 'lopAvailed', label: 'LOP Availed', width: 12 },
  { key: 'payDays', label: 'Pay Days', width: 10 },
  { key: 'earnedBasic', label: 'BASIC', numeric: true, width: 11 },
  { key: 'earnedHra', label: 'HRA', numeric: true, width: 10 },
  { key: 'earnedLta', label: 'LTA', numeric: true, width: 9 },
  { key: 'earnedMediAllow', label: 'MEDI ALLOW', numeric: true, width: 12 },
  { key: 'earnedEduAllow', label: 'EDU ALLOW', numeric: true, width: 11 },
  { key: 'earnedAddHra', label: 'ADD HRA', numeric: true, width: 10 },
  { key: 'totalEarning', label: 'Total Earning', numeric: true, width: 13, total: 'totalEarning' },
  { key: 'canteenDed', label: 'CANTEEN DE', numeric: true, width: 11 },
  { key: 'lwf', label: 'LWF', numeric: true, width: 9 },
  { key: 'mobileDed', label: 'MOBILE DED', numeric: true, width: 11 },
  { key: 'otherDed', label: 'OTHER DED', numeric: true, width: 10 },
  { key: 'mediclaim', label: 'MEDICLAIM', numeric: true, width: 11 },
  { key: 'salaryAdv', label: 'SALARY ADV', numeric: true, width: 11 },
  { key: 'snacksDed', label: 'SNACKS DED', numeric: true, width: 11 },
  { key: 'pf', label: 'PF', numeric: true, width: 10 },
  { key: 'esi', label: 'ESI', numeric: true, width: 9 },
  { key: 'pt', label: 'PT', numeric: true, width: 8 },
  { key: 'tds', label: 'TDS', numeric: true, width: 9 },
  { key: 'otherDeduction', label: 'Other Deduction', numeric: true, width: 13 },
  { key: 'totalDeduction', label: 'Total Deduction', numeric: true, width: 13, total: 'totalDeduction' },
  { key: 'netAmount', label: 'Net Amount', numeric: true, width: 13, total: 'netAmount' },
  { key: 'bankAccountNumber', label: 'Bank A/c No', width: 18, uiHidden: true },
  { key: 'bankIfsc', label: 'Bank IFSC', width: 13, uiHidden: true },
  { key: 'bankName', label: 'Bank Name', width: 22, uiHidden: true },
  { key: 'remark', label: 'Remark', width: 14 },
];

/** Columns actually rendered in the on-screen table. */
const VISIBLE_COLUMNS = REGISTER_COLUMNS.filter((c) => !c.uiHidden);

/** The identity columns stay pinned while the rest scrolls (same idea as the OT register). */
const STICKY_COLS: Record<string, { left: number; width: number }> = {
  slNo: { left: 0, width: 44 },
  employeeCode: { left: 44, width: 72 },
  employeeName: { left: 116, width: 170 },
};
const STICKY_TOTAL = 286;

function stickyStyle(key: string, isHeader: boolean): CSSProperties {
  const s = STICKY_COLS[key];
  if (!s) return {};
  return {
    position: 'sticky',
    left: s.left,
    minWidth: s.width,
    maxWidth: s.width,
    zIndex: isHeader ? 3 : 1,
    backgroundColor: 'var(--bg-card)',
    boxShadow: s.left + s.width === STICKY_TOTAL ? '1px 0 0 var(--border-main)' : undefined,
  };
}

const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const days = (n: number) => Number.isInteger(n) ? String(n) : n.toFixed(2);

const NOW = new Date();

export default function SalaryRegisterPage() {
  const toast = useToast();
  const [year, setYear] = usePersistedState('year', NOW.getUTCFullYear());
  const [month, setMonth] = usePersistedState('month', NOW.getUTCMonth() + 1);
  const [search, setSearch] = usePersistedState('search', '');
  const [data, setData] = useState<RegisterData | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);

  const yearOptions = useMemo(
    () => Array.from({ length: 6 }, (_, i) => ({ value: NOW.getUTCFullYear() - i, label: String(NOW.getUTCFullYear() - i) })),
    []
  );

  const load = useCallback(async (y: number, m: number, s: string) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ year: String(y), month: String(m) });
      if (s.trim()) params.set('search', s.trim());
      const res = await fetch(`/api/reports/payroll/salary-register?${params}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load the register');
      setData(j);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load the register');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void Promise.resolve().then(() => load(year, month, search));
  }, [year, month, search, load]);

  // Dropdowns slice the loaded register; the period / search above still refetch.
  // Department / designation / category / structure come from the row; employee
  // type from the employee directory.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<RegisterRow>[]>(() => [
    { key: 'department', label: 'Departments', get: (r) => r.department },
    { key: 'designation', label: 'Designations', get: (r) => r.designation },
    ...(directory.byId.size > 0
      ? ([{ key: 'employeeType', label: 'Employee Types', get: (r) => directory.byId.get(r.employeeId)?.employeeType }] as FilterDef<RegisterRow>[])
      : []),
    { key: 'category', label: 'Categories', get: (r) => r.category },
    { key: 'salStructure', label: 'Structures', get: (r) => r.salStructure },
  ], [directory]);
  const tableFilters = useTableFilters(data?.rows ?? [], filterDefs);
  const shownRows = tableFilters.filtered;
  // Totals row follows the dropdowns; unfiltered it is the API's own totals.
  const shownTotals = useMemo<Totals | null>(() => {
    if (!data) return null;
    if (tableFilters.activeCount === 0) return data.totals;
    const sum = (k: keyof Totals) => shownRows.reduce((t, r) => t + (k === 'headcount' ? 1 : (r[k as keyof RegisterRow] as number)), 0);
    return {
      fixedGross: sum('fixedGross'),
      actualGross: sum('actualGross'),
      totalEarning: sum('totalEarning'),
      totalDeduction: sum('totalDeduction'),
      netAmount: sum('netAmount'),
      headcount: shownRows.length,
    };
  }, [data, tableFilters.activeCount, shownRows]);

  /** Full-column export spec — always the complete KUN layout, never the UI subset. */
  function exportSpec() {
    if (!data || !shownTotals) return null;
    const titleRows = [
      ['KUN AEROSPACE PRIVATE LIMITED'],
      ['NO.22&23, AMBATTUR INDUSTRIAL ESTATE, CHENNAI - 600 058'],
      ['SALARY REGISTER'],
      [],
    ];
    const rows: Cell[][] = shownRows.map((r) =>
      REGISTER_COLUMNS.map((c) => {
        const v = r[c.key];
        if (v === null || v === undefined) return '';
        if (typeof v === 'number') return Number(c.numeric && !Number.isInteger(v) ? v.toFixed(2) : v);
        return String(v);
      })
    );
    const totalRow: Cell[] = REGISTER_COLUMNS.map((c) => (c.total ? Number(shownTotals[c.total].toFixed(2)) : ''));
    totalRow[0] = 'TOTAL';
    return { titleRows, rows, totalRow };
  }

  async function onExportXlsx() {
    const spec = exportSpec();
    if (!spec) return;
    setExporting(true);
    try {
      await downloadXlsx(`salary_register_${year}_${String(month).padStart(2, '0')}.xlsx`, {
        name: 'Salary Export',
        titleRows: spec.titleRows,
        header: REGISTER_COLUMNS.map((c) => c.label),
        rows: spec.rows,
        totalRow: spec.totalRow,
        widths: REGISTER_COLUMNS.map((c) => c.width),
        numericColumns: REGISTER_COLUMNS.map((c, i) => (c.numeric ? i : -1)).filter((i) => i >= 0),
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not build the Excel file');
    } finally {
      setExporting(false);
    }
  }

  function onExportCsv() {
    const spec = exportSpec();
    if (!spec) return;
    const csv = buildCsv({
      titleRows: spec.titleRows,
      header: REGISTER_COLUMNS.map((c) => c.label),
      rows: spec.rows,
      totalRow: spec.totalRow,
    });
    downloadCsv(`salary_register_${year}_${String(month).padStart(2, '0')}.csv`, csv);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Reports · Payroll"
        title="Salary Register"
        description="The monthly salary register — fixed structure, earned components, deductions and net, per employee, in the company's filed format."
        actions={
          <div className="flex gap-2">
            <Link
              href="/reports/payroll/detail"
              className="inline-flex items-center rounded-lg px-3 py-1.5 text-xs"
              style={{ background: 'var(--bg-subtle)', color: 'var(--text-primary)' }}
            >
              Component detail view
            </Link>
            <Button variant="secondary" size="sm" onClick={onExportCsv} disabled={!data?.rows.length}>Export CSV</Button>
            <Button variant="primary" size="sm" onClick={() => void onExportXlsx()} disabled={!data?.rows.length || exporting}>Export Excel</Button>
          </div>
        }
      />

      <SectionCard title="Period" description="One register per payroll period. The latest processed run for the month is used.">
        <div className="flex flex-wrap items-end gap-4">
          <div className="w-40">
            <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Month</div>
            <SearchableSelect options={MONTH_OPTIONS} value={month} onChange={(v) => setMonth(Number(v))} />
          </div>
          <div className="w-28">
            <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Year</div>
            <SearchableSelect options={yearOptions} value={year} onChange={(v) => setYear(Number(v))} />
          </div>
          <div className="min-w-56 flex-1">
            <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Search employee</div>
            <input
              className="h-9 w-full rounded-md border px-3 text-sm"
              style={{ background: 'var(--bg-card)', borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
              placeholder="Name or code…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {data?.run && (
            <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Run #{data.run.id} · {data.run.status} · {data.totals.headcount} paid
            </div>
          )}
        </div>
      </SectionCard>

      <SectionCard
        title={`Register — ${MONTH_OPTIONS[month - 1].label} ${year}`}
        description="Pinned left columns; scroll right for the full set. Exports always carry every column."
      >
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : !data?.run ? (
          <Alert tone="info">No payroll run exists for this period — run payroll first.</Alert>
        ) : !data.rows.length ? (
          <Alert tone="info">No employees in this run{search ? ' match the search' : ''}.</Alert>
        ) : (
          <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {tableFilters.controls}
          </div>
          <div className="overflow-x-auto rounded-md" style={{ border: '1px solid var(--border-main)' }}>
            <table className="min-w-full text-xs">
              <thead>
                <tr style={{ background: 'var(--bg-subtle)' }}>
                  {VISIBLE_COLUMNS.map((c) => (
                    <th
                      key={String(c.key)}
                      className="whitespace-nowrap px-2 py-2 text-left font-semibold"
                      style={{ ...stickyStyle(String(c.key), true), color: 'var(--text-secondary)' }}
                    >
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shownRows.map((r) => (
                  <tr key={r.employeeId} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                    {VISIBLE_COLUMNS.map((c) => {
                      const v = r[c.key];
                      const display =
                        v === null || v === undefined || v === ''
                          ? '—'
                          : typeof v === 'number'
                            ? c.numeric
                              ? (c.key === 'salCalDays' || c.key === 'lopAvailed' ? days(v) : money(v))
                              : String(v)
                            : String(v);
                      return (
                        <td
                          key={String(c.key)}
                          className="whitespace-nowrap px-2 py-1.5"
                          style={{ ...stickyStyle(String(c.key), false), ...(c.numeric ? { textAlign: 'right' } : {}) }}
                        >
                          {display}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 font-semibold" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-main)' }}>
                  {VISIBLE_COLUMNS.map((c) => (
                    <td
                      key={String(c.key)}
                      className="whitespace-nowrap px-2 py-2"
                      style={{ ...stickyStyle(String(c.key), false), ...(c.numeric ? { textAlign: 'right' } : {}) }}
                    >
                      {c.total && shownTotals ? money(shownTotals[c.total]) : c.key === 'slNo' ? 'TOTAL' : ''}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
          </>
        )}
      </SectionCard>
    </div>
  );
}
