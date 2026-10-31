/**
 * OT & Other Incentive Register — three views over one month's payroll run:
 *
 *   Register    — one row per employee, matching the column set of KUN's
 *                 manual "Overtime Salary Register" workbook exactly.
 *   Department  — one row per department, every column a sum of the register
 *                 above. Derived server-side from the same rows, so the two
 *                 can never disagree. NOTE the workbook's own summary sheet
 *                 mislabels two of these: its "Cumulative" is the MONTHLY OT
 *                 incentive and its "Shift Cont" is the OT WEEKLY incentive.
 *                 Both are labelled honestly here.
 *   Trend       — trailing 12 months, one row per incentive category.
 *
 * Excel export mirrors the workbook's own layout (company/address/title rows
 * above the header, column widths) so the output can drop straight into the
 * existing filing.
 */

'use client';

import { Fragment, useState, useEffect, useCallback, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import { downloadXlsx, buildCsv, downloadCsv, type Cell } from '@/lib/payroll/incentiveExport';
import {
  Alert,
  Button,
  OverlayModal,
  PageHeader,
  SearchableSelect,
  SectionCard,
  Spinner,
} from '@/components/ui';
import { ReportChartCard, ReportStackedBarChart } from '@/components/ui/ReportCharts';
import Icon from '@/components/layout/NavIcons';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { usePersistedState } from '@/hooks/usePersistedState';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';

type OcSource = 'payroll' | 'manual' | 'none';

/** Per-cell provenance, produced alongside the value in otIncentiveRegister.ts. */
interface CellExplain {
  source: string;
  formula?: string;
  notes?: string[];
}

interface RegisterRow {
  employeeId: number;
  slNo: number;
  employeeCode: string;
  employeeName: string;
  monthYearLabel: string;
  category: string | null;
  department: string | null;
  designation: string | null;
  dateOfJoining: string | null;
  gender: string | null;
  basic: number;
  otHours: number;
  otValue: number | null;
  otAmount: number;
  otMonthlyIncentive: number;
  otWeeklyIncentive: number;
  doubleMachineIncentive: number;
  attendanceBonus: number;
  shiftIncentive: number;
  employeeReferral: number;
  extraWork: number;
  petrolAllowance: number;
  performanceIncentive: number;
  totOcEarnings: number;
  ocEmployeeEsi: number;
  ocEmployerEsi: number;
  totOcNet: number;
  bankAccountNumber: string | null;
  bankIfsc: string | null;
  bankName: string | null;
  remarks: string;
  sources: { doubleMachineIncentive: OcSource; attendanceBonus: OcSource; shiftIncentive: OcSource };
  explain: Record<string, CellExplain>;
  otStale: boolean;
  storedOtAmount: number | null;
}

interface DepartmentRow {
  department: string;
  otHours: number;
  otAmount: number;
  otMonthlyIncentive: number;
  otWeeklyIncentive: number;
  doubleMachineIncentive: number;
  attendanceBonus: number;
  extraWork: number;
  employeeReferral: number;
  shiftIncentive: number;
  totOcEarnings: number;
}

interface Totals {
  otHours: number; otAmount: number; otMonthlyIncentive: number; otWeeklyIncentive: number;
  doubleMachineIncentive: number; attendanceBonus: number; shiftIncentive: number;
  employeeReferral: number; extraWork: number;
  petrolAllowance: number; performanceIncentive: number; totOcEarnings: number;
  ocEmployeeEsi: number; ocEmployerEsi: number; totOcNet: number;
}

interface RegisterData {
  run: { id: number; year: number; month: number; status: string } | null;
  rows: RegisterRow[];
  totals: Totals;
  departmentSummary: DepartmentRow[];
  staleOtRows: number;
  heldRows: number;
  offRunRows: number;
  esiRates: { employee: number; employer: number } | null;
}

interface TrendData {
  periods: { year: number; month: number; label: string; hasRun: boolean }[];
  rows: { category: string; values: (number | null)[] }[];
}

const MONTH_OPTIONS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
].map((label, i) => ({ value: i + 1, label }));

const VIEW_OPTIONS: { value: 'register' | 'department' | 'trend'; label: string }[] = [
  { value: 'register', label: 'Register' },
  { value: 'department', label: 'Department Summary' },
  { value: 'trend', label: '12-Month Trend' },
];

/**
 * Register columns, in the workbook's exact order.
 *
 * `uiHidden` keeps a column out of the on-screen table only — every export
 * (CSV and Excel) always writes the full set, so the downloaded file stays a
 * drop-in replacement for the manual workbook. `total` names the totals field
 * to show for that column in the footer.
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
  { key: 'monthYearLabel', label: 'Month/Year', width: 11 },
  { key: 'category', label: 'Category', width: 11 },
  { key: 'department', label: 'Department', width: 16 },
  { key: 'designation', label: 'Designation', width: 18 },
  { key: 'dateOfJoining', label: 'Date of Joining', width: 14 },
  { key: 'gender', label: 'Gender', width: 8 },
  { key: 'basic', label: 'Basic (Th)', numeric: true, width: 11 },
  { key: 'otHours', label: 'OT Hrs', numeric: true, width: 9, total: 'otHours' },
  { key: 'otValue', label: 'OT Value', numeric: true, width: 10, uiHidden: true },
  { key: 'otAmount', label: 'OT Amount', numeric: true, width: 12, total: 'otAmount' },
  { key: 'otMonthlyIncentive', label: 'OT Mon Incentive', numeric: true, width: 15, total: 'otMonthlyIncentive' },
  { key: 'otWeeklyIncentive', label: 'OT Weekly Inc', numeric: true, width: 13, total: 'otWeeklyIncentive' },
  { key: 'doubleMachineIncentive', label: 'DM_INC', numeric: true, width: 12, total: 'doubleMachineIncentive' },
  { key: 'attendanceBonus', label: 'ATT_BONUS', numeric: true, width: 12, total: 'attendanceBonus' },
  { key: 'shiftIncentive', label: 'Shift Incentive', numeric: true, width: 13, total: 'shiftIncentive' },
  { key: 'employeeReferral', label: 'Employee Referral', numeric: true, width: 16, total: 'employeeReferral' },
  { key: 'petrolAllowance', label: 'Petrol Allowance', numeric: true, width: 14, total: 'petrolAllowance' },
  { key: 'performanceIncentive', label: 'Performance Incentive', numeric: true, width: 18, total: 'performanceIncentive' },
  { key: 'totOcEarnings', label: 'Tot OC Ear', numeric: true, width: 12, uiHidden: true, total: 'totOcEarnings' },
  { key: 'ocEmployeeEsi', label: 'OC Empl ESI', numeric: true, width: 12, uiHidden: true, total: 'ocEmployeeEsi' },
  { key: 'ocEmployerEsi', label: 'OC Emplr ESI', numeric: true, width: 12, uiHidden: true, total: 'ocEmployerEsi' },
  { key: 'totOcNet', label: 'Tot OC Net', numeric: true, width: 12, uiHidden: true, total: 'totOcNet' },
  { key: 'bankAccountNumber', label: 'Bank A/c No', width: 18, uiHidden: true },
  { key: 'bankIfsc', label: 'Bank IFSC', width: 13, uiHidden: true },
  { key: 'bankName', label: 'Bank Name', width: 22, uiHidden: true },
  { key: 'remarks', label: 'Remarks', width: 14 },
];

/** Columns actually rendered in the on-screen table. */
const VISIBLE_COLUMNS = REGISTER_COLUMNS.filter((c) => !c.uiHidden);

/**
 * The identity columns stay pinned while the rest scrolls.
 *
 * This table is ~2,500px wide against a typical 1,400px viewport, so reading a
 * figure on the right meant scrolling until the employee it belonged to had
 * gone off screen. Left offsets are cumulative and declared here once, because
 * a mismatch between the header and the body shows up as a visible seam.
 */
const STICKY_COLS: Record<string, { left: number; width: number }> = {
  slNo: { left: 0, width: 44 },
  employeeCode: { left: 44, width: 72 },
  employeeName: { left: 116, width: 170 },
};
const STICKY_TOTAL = 286;

/** Shared by <th> and <td> so the pinned columns line up exactly. */
function stickyStyle(key: string, isHeader: boolean, backgroundColor = 'var(--bg-card)'): CSSProperties {
  const s = STICKY_COLS[key];
  if (!s) return {};
  return {
    position: 'sticky',
    left: s.left,
    minWidth: s.width,
    maxWidth: s.width,
    zIndex: isHeader ? 3 : 1,
    // Opaque, or the scrolling columns show through the pinned ones.
    backgroundColor,
    boxShadow: s.left + s.width === STICKY_TOTAL ? '1px 0 0 var(--border-main)' : undefined,
  };
}

/** Which register column each OC source flag belongs to. */
const SOURCE_KEYS: Partial<Record<keyof RegisterRow, keyof RegisterRow['sources']>> = {
  doubleMachineIncentive: 'doubleMachineIncentive',
  attendanceBonus: 'attendanceBonus',
  shiftIncentive: 'shiftIncentive',
};

const DEPARTMENT_COLUMNS: { key: keyof DepartmentRow; label: string; hint?: string }[] = [
  { key: 'department', label: 'Department' },
  { key: 'otHours', label: 'OT Hrs' },
  { key: 'otAmount', label: 'OT' },
  { key: 'otMonthlyIncentive', label: 'OT Mon Incentive', hint: 'the workbook calls this "Cumulative"' },
  { key: 'otWeeklyIncentive', label: 'OT Weekly Inc', hint: 'the workbook calls this "Shift Cont"' },
  { key: 'doubleMachineIncentive', label: 'DM_INC' },
  { key: 'attendanceBonus', label: 'ATT_BONUS' },
  { key: 'extraWork', label: 'Extra Work', hint: 'no per-employee source exists — always zero' },
  { key: 'employeeReferral', label: 'Employee Referral' },
  { key: 'shiftIncentive', label: 'Shift Incentive' },
  { key: 'totOcEarnings', label: 'Tot OC Ear' },
];

const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const hours = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Column label for an explain key, for the provenance panel's headings. */
const LABEL_FOR: Record<string, string> = Object.fromEntries(
  REGISTER_COLUMNS.map((c) => [String(c.key), c.label])
);

/**
 * Provenance panel. One component, two modes: a single cell, or every
 * explained column in the row. Rendered as a panel rather than a positioned
 * popover because this table is 21 columns wide and horizontally scrolled —
 * an anchored popover would land off-screen as often as not.
 */
function ExplainPanel({
  row, field, onClose, onShowAll,
}: {
  row: RegisterRow;
  field: string | null;
  onClose: () => void;
  onShowAll: () => void;
}) {
  const keys = field ? [field] : REGISTER_COLUMNS.map((c) => String(c.key)).filter((k) => row.explain?.[k]);
  return (
    <OverlayModal
      open
      title={field ? LABEL_FOR[field] ?? field : 'Full breakdown'}
      subtitle={`${row.employeeCode} — ${row.employeeName} · ${row.monthYearLabel}`}
      onClose={onClose}
      size="lg"
      headerAction={field ? (
        <Button size="xs" variant="secondary" onClick={onShowAll}>
          Show full breakdown
        </Button>
      ) : undefined}
    >
      <div className="space-y-3 pb-4">
        {keys.map((k) => {
          const e = row.explain?.[k];
          if (!e) return null;
          const raw = (row as unknown as Record<string, unknown>)[k];
          const shown = raw === null || raw === undefined || raw === ''
            ? '—'
            : typeof raw === 'number'
              ? (k === 'otHours' ? hours(raw) : money(raw))
              : String(raw);
          return (
            <div key={k} className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {LABEL_FOR[k] ?? k}
                </span>
                <span className="text-sm tabular-nums" style={{ color: 'var(--text-primary)' }}>{shown}</span>
              </div>
              <p className="mt-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                <strong style={{ color: 'var(--text-primary)' }}>Source:</strong> {e.source}
              </p>
              {e.formula && (
                <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                  <strong style={{ color: 'var(--text-primary)' }}>Working:</strong>{' '}
                  <span className="tabular-nums">{e.formula}</span>
                </p>
              )}
              {e.notes && e.notes.length > 0 && (
                <ul className="mt-1 list-disc pl-5 text-xs" style={{ color: 'var(--text-muted)' }}>
                  {e.notes.map((nte, i) => <li key={i}>{nte}</li>)}
                </ul>
              )}
            </div>
          );
        })}
        {keys.length === 0 && (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Nothing to explain for this column — it is copied straight from the employee record.
          </p>
        )}
      </div>
    </OverlayModal>
  );
}

export default function OtOtherIncentiveReportPage() {
  const now = new Date();
  const [year, setYear] = usePersistedState('year', now.getFullYear());
  const [month, setMonth] = usePersistedState('month', now.getMonth() + 1);
  const [view, setView] = useState<'register' | 'department' | 'trend'>('register');
  const [department, setDepartment] = usePersistedState('department', '');
  const [search, setSearch] = usePersistedState('search', '');

  const [data, setData] = useState<RegisterData | null>(null);
  const [trend, setTrend] = useState<TrendData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // The provenance panel. `field` null means "every explained column in this
  // row" — the view for walking someone through one employee's figure.
  const [inspect, setInspect] = useState<{ row: RegisterRow; field: string | null } | null>(null);
  const [howOpen, setHowOpen] = useState(false);

  // Discards a stale response rather than letting it clobber a later one —
  // React dev-mode's StrictMode double-invoke otherwise fires two real
  // requests on mount. Same fetchSeqRef pattern as Daily Attendance.
  const fetchSeqRef = useRef(0);
  const load = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      if (view === 'trend') {
        const res = await fetch(`/api/reports/payroll/ot-other-incentive?year=${year}&month=${month}&view=trend`);
        const json = await res.json().catch(() => null);
        if (!res.ok) throw new Error(json?.error ?? 'Failed to load');
        if (seq !== fetchSeqRef.current) return;
        setTrend(json);
      } else {
        const res = await fetch(`/api/reports/payroll/ot-other-incentive?year=${year}&month=${month}`);
        const json = await res.json().catch(() => null);
        if (!res.ok) throw new Error(json?.error ?? 'Failed to load');
        if (seq !== fetchSeqRef.current) return;
        setData(json);
      }
    } catch (e) {
      if (seq !== fetchSeqRef.current) return;
      setError(e instanceof Error ? e.message : 'Failed to load');
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [year, month, view]);

  useEffect(() => { load(); }, [load]);

  const departments = useMemo(
    () => [...new Set((data?.rows ?? []).map((r) => r.department ?? '—'))].sort((a, b) => a.localeCompare(b)),
    [data]
  );

  // Extra register dropdowns (Department and the search box above are the
  // page's own). Designation / category / bank come from the row; employee type
  // from the employee directory. Register view only — the department summary is
  // already aggregated.
  const directory = useEmployeeDirectory();
  const extraDefs = useMemo<FilterDef<RegisterRow>[]>(() => [
    { key: 'designation', label: 'Designations', get: (r) => r.designation },
    ...(directory.byId.size > 0
      ? ([{ key: 'employeeType', label: 'Employee Types', get: (r) => directory.byId.get(r.employeeId)?.employeeType }] as FilterDef<RegisterRow>[])
      : []),
    { key: 'category', label: 'Categories', get: (r) => r.category },
    { key: 'bank', label: 'Banks', get: (r) => r.bankName },
  ], [directory]);
  const extraFilters = useTableFilters(data?.rows ?? [], extraDefs, { enabled: view === 'register' });

  // Filtering is client-side over the month's rows, and re-numbers Sl No so
  // the filtered view (and its export) reads as its own register.
  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return extraFilters.filtered
      .filter((r) => (department === '' || (r.department ?? '—') === department))
      .filter((r) => q === '' || r.employeeCode.toLowerCase().includes(q) || r.employeeName.toLowerCase().includes(q))
      .map((r, i) => ({ ...r, slNo: i + 1 }));
  }, [extraFilters.filtered, department, search]);

  const filteredTotals = useMemo(() => {
    const t: Totals = {
      otHours: 0, otAmount: 0, otMonthlyIncentive: 0, otWeeklyIncentive: 0,
      doubleMachineIncentive: 0, attendanceBonus: 0, shiftIncentive: 0,
      employeeReferral: 0, extraWork: 0, petrolAllowance: 0, performanceIncentive: 0,
      totOcEarnings: 0, ocEmployeeEsi: 0, ocEmployerEsi: 0, totOcNet: 0,
    };
    for (const r of filteredRows) {
      t.otHours += r.otHours; t.otAmount += r.otAmount;
      t.otMonthlyIncentive += r.otMonthlyIncentive; t.otWeeklyIncentive += r.otWeeklyIncentive;
      t.doubleMachineIncentive += r.doubleMachineIncentive; t.attendanceBonus += r.attendanceBonus;
      t.shiftIncentive += r.shiftIncentive; t.employeeReferral += r.employeeReferral;
      t.extraWork += r.extraWork; t.petrolAllowance += r.petrolAllowance;
      t.performanceIncentive += r.performanceIncentive; t.totOcEarnings += r.totOcEarnings;
      t.ocEmployeeEsi += r.ocEmployeeEsi; t.ocEmployerEsi += r.ocEmployerEsi; t.totOcNet += r.totOcNet;
    }
    return t;
  }, [filteredRows]);

  const filteredDepartments = useMemo(() => {
    if (department === '') return data?.departmentSummary ?? [];
    return (data?.departmentSummary ?? []).filter((d) => d.department === department);
  }, [data, department]);

  const monthLabel = MONTH_OPTIONS[month - 1]?.label.toUpperCase() ?? '';
  const isFiltered = department !== '' || search.trim() !== '' || (view === 'register' && extraFilters.activeCount > 0);

  /** Money/hours columns in REGISTER_COLUMNS order, for number formatting. */
  const registerNumericCols = REGISTER_COLUMNS
    .map((c, i) => (c.numeric ? i : -1))
    .filter((i) => i >= 0);
  const registerDateCols = [REGISTER_COLUMNS.findIndex((c) => c.key === 'dateOfJoining')].filter((i) => i >= 0);

  /** One spec drives both the .xlsx and the .csv, so they cannot disagree. */
  const buildExportSpec = () => {
    const titleRows = [
      ['KUN AEROSPACE PVT LTD'],
      ['NO.22&23, AMBATTUR INDUSTRIAL ESTATE,CHENNAI 58.'],
      [`OVERTIME SALARY REGISTER FOR THE MONTH OF ${monthLabel}'${year}`],
    ];

    if (view === 'trend' && trend) {
      return {
        name: 'Overtime Comparison',
        tag: 'trend',
        titleRows,
        header: ['SL.NO', 'Overtime Comparison', ...trend.periods.map((p) => p.label)],
        rows: trend.rows.map((r, i) => [i + 1, r.category, ...r.values] as Cell[]),
        widths: [7, 32, ...trend.periods.map(() => 14)],
        numericColumns: trend.periods.map((_, i) => i + 2),
        dateColumns: [],
      };
    }

    if (view === 'department') {
      return {
        name: 'Department Summary',
        tag: 'department',
        titleRows,
        header: DEPARTMENT_COLUMNS.map((c) => c.label),
        rows: filteredDepartments.map((d) => DEPARTMENT_COLUMNS.map((c) => d[c.key]) as Cell[]),
        totalRow: [
          'Grand Total', filteredTotals.otHours, filteredTotals.otAmount, filteredTotals.otMonthlyIncentive,
          filteredTotals.otWeeklyIncentive, filteredTotals.doubleMachineIncentive, filteredTotals.attendanceBonus,
          filteredTotals.extraWork, filteredTotals.employeeReferral, filteredTotals.shiftIncentive,
          filteredTotals.totOcEarnings,
        ] as Cell[],
        widths: [20, ...DEPARTMENT_COLUMNS.slice(1).map(() => 15)],
        numericColumns: DEPARTMENT_COLUMNS.map((_, i) => i).filter((i) => i > 0),
        dateColumns: [],
      };
    }

    return {
      name: 'Salary Export',
      tag: 'register',
      titleRows,
      header: REGISTER_COLUMNS.map((c) => c.label),
      rows: filteredRows.map((r) => REGISTER_COLUMNS.map((c) => {
        const v = r[c.key];
        // A blank numeric stays null, never '' — one empty string turns the
        // whole column into text and Excel stops summing it.
        if (v === null || v === undefined || v === '') return c.numeric ? null : '';
        if (c.key === 'dateOfJoining' && typeof v === 'string') return new Date(v);
        return typeof v === 'number' || typeof v === 'string' ? v : String(v);
      }) as Cell[]),
      // The on-screen table has a Total row; the export never did.
      totalRow: REGISTER_COLUMNS.map((c, i) => {
        if (i === 0) return `Total — ${filteredRows.length} employee(s)`;
        if (!c.total) return null;
        return filteredTotals[c.total];
      }) as Cell[],
      widths: REGISTER_COLUMNS.map((c) => c.width),
      numericColumns: registerNumericCols,
      dateColumns: registerDateCols,
      // Same three identity columns the on-screen table pins.
      freezeColumns: 3,
    };
  };

  const downloadExcel = async () => {
    const spec = buildExportSpec();
    try {
      await downloadXlsx(
        `overtime-salary-${spec.tag}-${year}-${String(month).padStart(2, '0')}.xlsx`,
        spec
      );
    } catch {
      setError('Could not build the Excel file. Try the CSV download instead.');
    }
  };

  /**
   * CSV is built from the same spec as the spreadsheet rather than going back
   * to the server, so the two downloads always carry identical rows, the same
   * totals row, and honour the filters currently applied on screen.
   */
  const downloadCsvFile = () => {
    const spec = buildExportSpec();
    downloadCsv(
      `overtime-salary-${spec.tag}-${year}-${String(month).padStart(2, '0')}.csv`,
      buildCsv(spec)
    );
  };

  const yearOptions = Array.from({ length: 6 }, (_, i) => now.getFullYear() - 4 + i);

  const clearFilters = () => {
    setDepartment('');
    setSearch('');
    extraFilters.reset();
  };

  /**
   * Empty body for either table. Distinguishes "the filters excluded
   * everything" from "this period genuinely has nothing" — without it the
   * table rendered a bare header and a totals row of zeros, which reads like
   * real data rather than an over-narrow filter.
   */
  const emptyBody = (colSpan: number, totalCount: number) => (
    <tr>
      <td colSpan={colSpan} className="px-2 py-8 text-center" style={{ color: 'var(--text-muted)' }}>
        {isFiltered && totalCount > 0 ? (
          <>
            <p style={{ color: 'var(--text-primary)' }}>No rows match the current filters.</p>
            <p className="mt-1 text-xs">
              {totalCount} employee{totalCount === 1 ? '' : 's'} on this payroll run —
              {' '}{[
                department ? `department "${department}"` : null,
                search.trim() ? `search "${search.trim()}"` : null,
                extraFilters.activeCount > 0 ? 'the dropdown filters' : null,
              ].filter(Boolean).join(' and ')} excluded {totalCount === 1 ? 'it' : 'them'}.
            </p>
            <ResetFiltersButton count={[(department !== ''), (search.trim() !== '')].filter(Boolean).length + extraFilters.activeCount} onClick={clearFilters} className="mt-2" />
          </>
        ) : (
          'No employees on this payroll run.'
        )}
      </td>
    </tr>
  );

  const incentiveChartData = useMemo(
    () =>
      filteredDepartments.map((d) => ({
        department: d.department,
        OT: d.otAmount,
        Monthly: d.otMonthlyIncentive,
        Weekly: d.otWeeklyIncentive,
        DM: d.doubleMachineIncentive,
        Attendance: d.attendanceBonus,
      })),
    [filteredDepartments]
  );

  const noRun = view !== 'trend' && !loading && !error && data !== null && data.run === null;
  const exportDisabled = loading || !!error || (view === 'trend' ? !trend : noRun || filteredRows.length === 0);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Reports"
        title="OT & Other Incentive Register"
        description="One month’s OT and incentive figures, the per-department summary, or the trailing 12-month trend — exports mirror the manual workbook."
        actions={
          <>
            <Button
              size="sm"
              variant="secondary"
              onClick={downloadCsvFile}
              disabled={exportDisabled}
              leftIcon={<Icon name="download" size={14} />}
            >
              Download CSV
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={downloadExcel}
              disabled={exportDisabled}
              leftIcon={<Icon name="export" size={14} />}
            >
              Download Excel
            </Button>
          </>
        }
      />

      <SectionCard>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 items-end">
          <Field label="Year">
            <SearchableSelect
              value={year}
              options={yearOptions.map((y) => ({ value: y, label: String(y) }))}
              onChange={(v) => { if (v !== '') setYear(Number(v)); }}
              placeholder="Year"
            />
          </Field>
          <Field label="Month">
            <SearchableSelect
              value={month}
              options={MONTH_OPTIONS}
              onChange={(v) => { if (v !== '') setMonth(Number(v)); }}
              placeholder="Month"
            />
          </Field>
          <Field label="View">
            <SearchableSelect
              value={view}
              options={VIEW_OPTIONS}
              onChange={(v) => { if (v !== '') setView(v as typeof view); }}
              placeholder="View"
            />
          </Field>
          {view !== 'trend' && (
            <>
              <Field label="Department">
                <SearchableSelect
                  value={department}
                  options={departments.map((d) => ({ value: d, label: d }))}
                  onChange={(v) => setDepartment(String(v))}
                  placeholder="All departments"
                />
              </Field>
              {view === 'register' && (
                <Field label="Employee">
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Code or name…"
                    className="form-control"
                  />
                </Field>
              )}
            </>
          )}
          {view === 'register' && (
            <div className="col-span-full flex flex-wrap items-center gap-2">
              {extraFilters.controls}
            </div>
          )}
        </div>
      </SectionCard>

      <section className="rounded-2xl border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
        <button
          onClick={() => setHowOpen((o) => !o)}
          aria-expanded={howOpen}
          className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium"
          style={{ color: 'var(--text-primary)' }}
        >
          <span className="inline-flex items-center gap-2">
            <Icon name="info" size={14} style={{ color: 'var(--primary)' }} /> How this report works
          </span>
          <Icon name={howOpen ? 'chevron-down' : 'chevron'} size={14} style={{ color: 'var(--text-muted)' }} />
        </button>
        {howOpen && (
          <div
            className="space-y-3 border-t px-4 py-4 text-xs leading-relaxed"
            style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)', backgroundColor: 'var(--bg-hover)' }}
          >
            <div>
              <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>Payroll-derived columns</p>
              <p>
                <strong>OT Hrs</strong>, <strong>OT Amount</strong> and <strong>OT Mon Incentive</strong> come from
                {' '}<code>computeEmployeeOtForMonth()</code> — the same function payroll itself calls. They carry
                payroll&rsquo;s attendance-status filter, the per-day threshold, rounding slab and daily cap, then the weekly
                and monthly caps, and the OT incentive slab is matched on the <em>capped</em> hours. They can never be
                substituted with a hand-keyed figure.
              </p>
            </div>
            <div>
              <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>Manually maintained columns</p>
              <p>
                <strong>DM_INC</strong>, <strong>ATT_BONUS</strong>, <strong>Shift Incentive</strong>,
                {' '}<strong>OT Weekly Inc</strong> and <strong>Employee Referral</strong> all originate in
                {' '}<strong>Workforce &rsaquo; Benefits &rsaquo; Double Machine Incentive</strong>. Payroll pays the rows marked
                complete and writes a component for each, and this report shows that component. OT Weekly Inc and
                Employee Referral have no payroll counterpart at all — there is no rule engine for either.
              </p>
            </div>
            <div>
              <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>What the accent colour means</p>
              <p>
                A figure shown in accent with a <strong>*</strong> was keyed in the Benefits module but payroll has
                <em> not</em> paid it for this period — usually because the row is not yet complete, or the run has not been
                recalculated. It will not appear on a payslip until it is.
              </p>
            </div>
            <div>
              <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>What &ldquo;hold&rdquo; does</p>
              <p>
                A Benefits entry marked <em>hold</em> pays <strong>zero</strong> across all five incentive columns and is
                excluded from the totals and the ESI split, on both the payslip and here. The keyed amounts stay visible on
                the Benefits screen itself. It is the only status that stops payment.
              </p>
            </div>
            <div>
              <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>Tracing any number</p>
              <p>
                Press <strong>i</strong> beside a figure for its source and working, or
                {' '}<strong>Show full breakdown</strong> for every column in that row at once — including the columns kept
                off-screen for width (OT Value, Tot OC Ear, both ESI columns, Tot OC Net).
              </p>
            </div>
          </div>
        )}
      </section>

      {loading && <div className="flex justify-center p-8"><Spinner /></div>}
      {error && <Alert tone="danger">{error}</Alert>}

      {noRun && (
        <SectionCard>
          <div className="py-8 text-center">
            <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
              No payroll run for {MONTH_OPTIONS[month - 1]?.label} {year}.
            </p>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
              Every OT figure in this register comes from the same calculation payroll runs, so there is
              nothing to show until payroll has been processed for this period. Run payroll first, then
              come back.
            </p>
          </div>
        </SectionCard>
      )}

      {!loading && !error && data?.run && data.heldRows > 0 && view !== 'trend' && (
        <Alert tone="info">
          <strong>{data.heldRows}</strong> {data.heldRows === 1 ? 'row is' : 'rows are'} marked{' '}
          <em>hold</em>{' '}in Workforce &rsaquo; Benefits &rsaquo; Double Machine Incentive, so every incentive column
          pays zero for {data.heldRows === 1 ? 'that employee' : 'those employees'}. The amounts on hold are still
          visible on that screen.
        </Alert>
      )}

      {!loading && !error && data?.run && data.offRunRows > 0 && view !== 'trend' && (
        <Alert tone="info">
          <strong>{data.offRunRows}</strong> {data.offRunRows === 1 ? 'employee has' : 'employees have'} a Benefits
          entry for this month but no payroll line. {data.offRunRows === 1 ? 'That row is' : 'Those rows are'} included
          and marked <em>NO PAYROLL LINE</em>, with no OT — the incentive is still owed, but it will not reach a
          payslip until they are on the run.
        </Alert>
      )}

      {!loading && !error && data?.run && data.staleOtRows > 0 && view !== 'trend' && (
        <Alert tone="warning">
          <strong>{data.staleOtRows}</strong> {data.staleOtRows === 1 ? 'employee’s' : 'employees’'} OT no longer
          matches the amount stored on their payroll line — attendance changed after this run was calculated.
          Those rows are marked <em>STALE</em>. Recalculate the run before paying from this register.
        </Alert>
      )}

      {!loading && !error && view !== 'trend' && data?.run && incentiveChartData.length > 0 && (
        <ReportChartCard title="Incentive Composition by Department">
          <ReportStackedBarChart
            data={incentiveChartData}
            xKey="department"
            series={[
              { key: 'OT', name: 'OT Amount', color: '#38bdf8' },
              { key: 'Monthly', name: 'OT Monthly Incentive', color: '#10b981' },
              { key: 'Weekly', name: 'OT Weekly Incentive', color: '#f59e0b' },
              { key: 'DM', name: 'Double Machine', color: '#a78bfa' },
              { key: 'Attendance', name: 'Attendance Bonus', color: '#f43f5e' },
            ]}
          />
        </ReportChartCard>
      )}

      {/* ── Register ── */}
      {!loading && !error && view === 'register' && data?.run && (
        <SectionCard
          title={`Register — ${MONTH_OPTIONS[month - 1]?.label} ${year}`}
          description={`${filteredRows.length} of ${data.rows.length} employees${isFiltered ? ' (filtered)' : ''}${data.esiRates ? ` · OC ESI at ${data.esiRates.employee}% employee / ${data.esiRates.employer}% employer` : ''}`}
          flush
        >
          {/* Key for the dot marker, at the top where it is read before the
              numbers — it used to be a footnote below a 2,500px-wide table. */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 pt-3 text-xs" style={{ color: 'var(--text-muted)' }}>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--primary)' }} />
              keyed in Benefits, not yet paid by payroll
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--text-muted)', opacity: 0.35 }} />
              zero
            </span>
          </div>
          {/* Only the table scrolls. The captions and footnotes used to sit
              inside this box and were clipped at the container edge. */}
          <div className="mt-2 overflow-x-auto">
          <table className="text-sm" style={{ minWidth: '1900px' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border-main)', backgroundColor: 'var(--bg-hover)' }}>
                {VISIBLE_COLUMNS.map((c) => (
                  <Fragment key={String(c.key)}>
                    <th
                      className={`px-2 py-2 text-xs font-semibold whitespace-nowrap ${c.numeric ? 'text-right' : 'text-left'}`}
                      style={{
                        color: 'var(--text-secondary)',
                        position: 'sticky', top: 0, zIndex: 2,
                        backgroundColor: 'var(--bg-hover)',
                        ...stickyStyle(String(c.key), true, 'var(--bg-hover)'),
                      }}
                    >
                      {c.label}
                    </th>
                    {c.key === 'employeeName' && (
                      <th
                        className="px-2 py-2 text-left text-xs font-semibold whitespace-nowrap"
                        style={{ color: 'var(--text-secondary)', position: 'sticky', top: 0, zIndex: 2, backgroundColor: 'var(--bg-hover)' }}
                      >
                        Breakdown
                      </th>
                    )}
                  </Fragment>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 && emptyBody(VISIBLE_COLUMNS.length + 1, data.rows.length)}
              {filteredRows.map((r, idx) => {
                const zebraBg = idx % 2 === 1 ? 'var(--bg-subtle)' : 'var(--bg-card)';
                return (
                <tr key={r.employeeId} className="group" style={{ borderTop: '1px solid var(--border-main)', backgroundColor: zebraBg }}>
                  {VISIBLE_COLUMNS.map((c) => {
                    const v = r[c.key];
                    const sourceKey = SOURCE_KEYS[c.key];
                    const source = sourceKey ? r.sources[sourceKey] : undefined;
                    // 40% of this grid is 0.00. Muting the zeros lets the real
                    // figures carry the eye instead of hiding among them.
                    const isZero = c.numeric && typeof v === 'number' && v === 0;
                    // Payroll's own component is the expected source once a
                    // run exists, so the marker flags the exception: a figure
                    // keyed in the Benefits module that payroll has not paid.
                    const fellBack = source === 'manual';
                    return (
                      <Fragment key={String(c.key)}>
                      <td
                        className={`px-2 py-1.5 whitespace-nowrap ${c.numeric ? 'text-right tabular-nums' : 'text-left'}`}
                        style={{
                          // One mechanism, not two. Colour AND opacity together
                          // produced two different greys depending on whether a
                          // cell was also a fallback.
                          color: isZero ? 'var(--text-muted)' : 'var(--text-primary)',
                          opacity: isZero ? 0.45 : 1,
                          ...stickyStyle(String(c.key), false, zebraBg),
                        }}
                        title={fellBack ? 'Keyed in Workforce > Benefits > Double Machine Incentive but not yet paid by payroll for this period' : undefined}
                      >
                        {v === null || v === undefined || v === ''
                          ? '—'
                          : c.numeric
                            ? (c.key === 'otHours' ? hours(v as number) : money(v as number))
                            : String(v)}
                        {/* A dot set apart from the digits, not an asterisk
                            glued to them where it read as a typo. */}
                        {fellBack && !isZero && (
                          <span
                            aria-hidden
                            className="ml-1.5 inline-block h-2 w-2 rounded-full align-middle"
                            style={{ backgroundColor: 'var(--primary)' }}
                          />
                        )}
                        {r.explain?.[String(c.key)] && (
                          <button
                            onClick={() => setInspect({ row: r, field: String(c.key) })}
                            title={`Where does this ${c.label} come from?`}
                            aria-label={`Explain ${c.label} for ${r.employeeName}`}
                            className="ml-1 rounded-full px-1 text-[10px] leading-none opacity-0 transition-opacity group-hover:opacity-50 hover:!opacity-100 focus:opacity-100"
                            style={{ border: '1px solid var(--border-main)', color: 'var(--text-muted)' }}
                          >
                            i
                          </button>
                        )}
                      </td>
                      {c.key === 'employeeName' && (
                        <td className="px-2 py-1.5 whitespace-nowrap">
                          <Button
                            size="xs"
                            variant="secondary"
                            onClick={() => setInspect({ row: r, field: null })}
                          >
                            Show full breakdown
                          </Button>
                        </td>
                      )}
                      </Fragment>
                    );
                  })}
                </tr>
                );
              })}
            </tbody>
            <tfoot hidden={filteredRows.length === 0}>
              <tr style={{ fontWeight: 600 }}>
                {VISIBLE_COLUMNS.flatMap((c) => c.key === 'employeeName' ? [c, null] : [c]).map((c, i) => c === null ? (
                  <td key="__breakdown" className="px-2 py-2" style={{ backgroundColor: 'var(--bg-hover)', borderTop: '2px solid var(--border-main)' }} />
                ) : (
                  <td
                    key={String(c.key)}
                    className={`px-2 py-2 whitespace-nowrap ${c.numeric ? 'text-right tabular-nums' : 'text-left'}`}
                    style={{
                      color: 'var(--text-primary)',
                      ...stickyStyle(String(c.key), false),
                      // Heavier ground + rule so the total does not read as
                      // just another data row when it scrolls into view.
                      backgroundColor: 'var(--bg-hover)',
                      borderTop: '2px solid var(--border-main)',
                    }}
                  >
                    {i === 0
                      ? `Total${isFiltered ? ' (filtered)' : ''}`
                      : c.total
                        ? (c.total === 'otHours' ? hours(filteredTotals[c.total]) : money(filteredTotals[c.total]))
                        : ''}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
          </div>
          <div className="px-4 pb-3">
            <p className="mt-2 max-w-4xl text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              DM_INC, ATT_BONUS, Shift Incentive, OT Weekly Inc and Employee Referral originate in{' '}
              <strong>Workforce &rsaquo; Benefits &rsaquo; Double Machine Incentive</strong> and are paid by payroll once the row is
              marked complete. A dot beside a figure means it was keyed there but payroll has <em>not</em> paid it for this
              period — it will not appear on a payslip until the row is completed and the run recalculated.
            </p>
            <p className="mt-1 max-w-4xl text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              Kept off screen for width, but always written to the CSV and Excel exports:{' '}
              {REGISTER_COLUMNS.filter((c) => c.uiHidden).map((c) => c.label).join(', ')}.
            </p>
          </div>
        </SectionCard>
      )}

      {/* ── Department summary ── */}
      {!loading && !error && view === 'department' && data?.run && (
        <SectionCard
          title={`Department Summary — ${MONTH_OPTIONS[month - 1]?.label} ${year}`}
          count={filteredDepartments.length}
          flush
        >
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-main)', backgroundColor: 'var(--bg-hover)' }}>
                  {DEPARTMENT_COLUMNS.map((c) => (
                    <th
                      key={String(c.key)}
                      className={`px-3 py-2 text-xs font-semibold whitespace-nowrap ${c.key === 'department' ? 'text-left' : 'text-right'}`}
                      style={{ color: 'var(--text-secondary)' }}
                      title={c.hint}
                    >
                      {c.label}{c.hint && <span aria-hidden className="ml-0.5" style={{ color: 'var(--text-muted)' }}>†</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredDepartments.length === 0 && emptyBody(DEPARTMENT_COLUMNS.length, data.departmentSummary.length)}
                {filteredDepartments.map((d, idx) => (
                  <tr key={d.department} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: idx % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                    {DEPARTMENT_COLUMNS.map((c) => (
                      <td key={String(c.key)} className={`px-3 py-1.5 whitespace-nowrap ${c.key === 'department' ? 'text-left' : 'text-right tabular-nums'}`} style={{ color: 'var(--text-primary)' }}>
                        {c.key === 'department' ? d.department : c.key === 'otHours' ? hours(d[c.key]) : money(d[c.key] as number)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot hidden={filteredDepartments.length === 0}>
                <tr style={{ borderTop: '2px solid var(--border-main)', fontWeight: 600, backgroundColor: 'var(--bg-subtle)' }}>
                  <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>Grand Total</td>
                  <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{hours(filteredTotals.otHours)}</td>
                  <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(filteredTotals.otAmount)}</td>
                  <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(filteredTotals.otMonthlyIncentive)}</td>
                  <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(filteredTotals.otWeeklyIncentive)}</td>
                  <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(filteredTotals.doubleMachineIncentive)}</td>
                  <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(filteredTotals.attendanceBonus)}</td>
                  <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(filteredTotals.extraWork)}</td>
                  <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(filteredTotals.employeeReferral)}</td>
                  <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(filteredTotals.shiftIncentive)}</td>
                  <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(filteredTotals.totOcEarnings)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="px-4 pb-3 pt-2 text-xs" style={{ color: 'var(--text-muted)' }}>
            † The manual workbook labels these columns &ldquo;Cumulative&rdquo; and &ldquo;Shift Cont&rdquo;. They are in fact the
            monthly OT incentive and the OT weekly incentive respectively — renamed here to match the register above.
            &ldquo;Extra Work&rdquo; has no per-employee source in the system and is always zero.
          </p>
        </SectionCard>
      )}

      {inspect && (
        <ExplainPanel
          row={inspect.row}
          field={inspect.field}
          onClose={() => setInspect(null)}
          onShowAll={() => setInspect({ row: inspect.row, field: null })}
        />
      )}

      {/* ── Trend ── */}
      {!loading && !error && view === 'trend' && trend && (
        <SectionCard
          title={`12-Month Trend — ending ${MONTH_OPTIONS[month - 1]?.label} ${year}`}
          count={trend.rows.length}
          flush
        >
          <div className="overflow-x-auto">
            <table className="text-sm" style={{ minWidth: '1100px' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-main)', backgroundColor: 'var(--bg-hover)' }}>
                  <th className="px-3 py-2 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>SL.NO</th>
                  <th className="px-3 py-2 text-left text-xs font-semibold whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>Overtime Comparison</th>
                  {trend.periods.map((p) => (
                    <th key={p.label} className="px-3 py-2 text-right text-xs font-semibold whitespace-nowrap" style={{ color: p.hasRun ? 'var(--text-secondary)' : 'var(--text-muted)' }}>
                      {p.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {trend.rows.map((r, i) => (
                  <tr
                    key={r.category}
                    style={{
                      borderTop: '1px solid var(--border-main)',
                      fontWeight: r.category === 'Total Amount' ? 600 : undefined,
                      backgroundColor: r.category === 'Total Amount' || i % 2 === 1 ? 'var(--bg-subtle)' : undefined,
                    }}
                  >
                    <td className="px-3 py-1.5" style={{ color: 'var(--text-primary)' }}>{i + 1}</td>
                    <td className="px-3 py-1.5 whitespace-nowrap" style={{ color: 'var(--text-primary)' }}>{r.category}</td>
                    {r.values.map((v, j) => (
                      <td key={j} className="px-3 py-1.5 text-right tabular-nums" style={{ color: v === null ? 'var(--text-muted)' : 'var(--text-primary)' }}>
                        {v === null ? '—' : money(v)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="px-4 pb-3 pt-2 text-xs" style={{ color: 'var(--text-muted)' }}>
            &ldquo;—&rdquo; marks a month with no payroll run. &ldquo;Total Amount&rdquo; is the sum of the incentive rows above it;
            &ldquo;LOP Salary Recovered&rdquo; is structured gross minus earned gross and sits outside that total.
          </p>
        </SectionCard>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
        {label}
      </label>
      {children}
    </div>
  );
}
