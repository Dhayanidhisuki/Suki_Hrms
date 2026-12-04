/**
 * Shared statutory register — powers Payroll > Statutory > {PF, ESI, LWF,
 * TDS} and the matching Reports > Statutory leaves. Month picker drives
 * /api/reports/statutory/[type]; HOLD lines render greyed and excluded from
 * totals; CSV export streams the same endpoint with format=csv.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { MonthlyRunPeriod, Alert, Button, DataTable, PageHeader, PreviewButton, SearchableSelect, SectionCard, Spinner, StatusFilterTabs, useToast, type Column, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { exportMatch, type Cell } from '@/lib/reportXlsx';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { orgFilterDefs } from './orgFilterDefs';
import { downloadUrl } from '@/lib/downloadUrl';
import { inr } from '@/lib/payrollSummaryTypes';
import { EMP_ID_LABEL, empId } from '@/lib/employeeId';
import RunStatusNotice from '@/components/payroll/RunStatusNotice';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';

interface Run {
  id: number;
  year: number;
  month: number;
  status: string;
}

interface RegisterRow {
  id: number;
  employeeId: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  employeeName: string;
  department: string | null;
  unit: string | null;
  status: string;
  holdReason: string | null;
  gross: number;
  employeeShare: number;
  employerShare: number | null;
  total: number;
  // Suki PF layout only (layout === 'suki').
  esiNumber?: string | null;
  uanNumber?: string | null;
  designation?: string | null;
  employmentType?: string | null;
  goalSeekGross?: number;
  basicDa?: number;
  hra?: number;
  others?: number;
  pfEmployee?: number;
  eps?: number;
  edli?: number;
  esiEmployee?: number;
  esiEmployer?: number;
  ctc?: number;
  netPayable?: number;
}

type SukiTotals = Partial<Record<'goalSeekGross' | 'basicDa' | 'hra' | 'others' | 'pfEmployee' | 'eps' | 'edli' | 'esiEmployee' | 'esiEmployer' | 'ctc' | 'netPayable', number>>;

interface RegisterResponse {
  run: Run;
  layout?: 'suki';
  rows: RegisterRow[];
  totals: { gross: number; employeeShare: number; employerShare: number; total: number; count: number } & SukiTotals;
  filingGaps?: { reason: string; employees: string[] } | null;
}

/** One Suki register column: heading, value for the Excel file, and the table cell. */
interface SukiCol {
  key: keyof RegisterRow | 'serial';
  label: string;
  money?: boolean;
  value: (r: RegisterRow, serial: number) => string | number;
}

const sukiMoney = (key: keyof RegisterRow, label: string): SukiCol => ({ key, label, money: true, value: (r) => Number(r[key] ?? 0) });

// Suki's PF register column set — the order and headings Suki files with.
// Serial Number counts the rows currently shown (tab + filters), from 1.
const SUKI_PF_COLS: SukiCol[] = [
  { key: 'serial', label: 'Serial Number', value: (_r, s) => s },
  { key: 'employeeCode', label: EMP_ID_LABEL, value: (r) => empId(r) },
  { key: 'employeeName', label: 'Employee Name', value: (r) => r.employeeName },
  { key: 'esiNumber', label: 'Member ID(ESI)', value: (r) => r.esiNumber || '' },
  { key: 'uanNumber', label: 'UAN No(PF)', value: (r) => r.uanNumber || '' },
  { key: 'designation', label: 'Designation', value: (r) => r.designation ?? '' },
  { key: 'employmentType', label: 'Employment Type', value: (r) => r.employmentType ?? '' },
  sukiMoney('goalSeekGross', 'Goal Seek - Gross Salary'),
  sukiMoney('basicDa', 'Master Gross - Basic+DA'),
  sukiMoney('hra', 'HRA 30%'),
  sukiMoney('others', 'Others Allowances 20 %'),
  sukiMoney('gross', 'Gross Salary'),
  sukiMoney('pfEmployee', 'EPF -12% Employee Contbu.n.'),
  sukiMoney('eps', 'PF-EPS 8.33% Employer Contribution - (15,000)'),
  sukiMoney('edli', 'PF - EDLI - 3.67% Employer Contribution'),
  sukiMoney('esiEmployee', 'ESI - 0.75%Employee Contribution'),
  sukiMoney('esiEmployer', 'ESI - 3.25%Employer Contribution'),
  sukiMoney('ctc', 'CTC'),
  sukiMoney('netPayable', 'Net payable after TDS'),
];

function sukiPfColumns(serialOf: Map<number, number>): Column<RegisterRow>[] {
  return SUKI_PF_COLS.map((c): Column<RegisterRow> => {
    if (c.key === 'serial') {
      return { key: 'serial', label: c.label, numeric: true, numericValue: (r) => serialOf.get(r.id) ?? 0, render: (r) => serialOf.get(r.id) ?? '' };
    }
    if (c.key === 'employeeCode') {
      return { key: 'employeeCode', label: c.label, sortable: true, sortValue: (r) => empId(r) || null, render: (r) => <span className="font-mono text-xs">{empId(r)}</span> };
    }
    if (c.money) {
      return { key: c.key, label: c.label, numeric: true, numericValue: (r) => Number(c.value(r, 0)), render: (r) => inr(Number(c.value(r, 0))) };
    }
    return { key: c.key, label: c.label, render: (r) => c.value(r, 0) || '—' };
  });
}

/**
 * The Suki register as [headers, rows] for Export Excel — the rows on screen, numbered, plus a TOTAL row.
 * Amounts go in as "1620.00" text: the Excel builder types a column as money from a
 * decimal point, and some of Suki's headings ("EPF -12% … Contbu.n.") don't read as money.
 */
function sukiPfTable(rows: readonly RegisterRow[]): readonly [string[], Cell[][]] {
  const cell = (c: SukiCol, r: RegisterRow, serial: number): Cell => (c.money ? Number(c.value(r, serial)).toFixed(2) : c.value(r, serial));
  const body: Cell[][] = rows.map((r, i) => SUKI_PF_COLS.map((c) => cell(c, r, i + 1)));
  const total: Cell[] = SUKI_PF_COLS.map((c, i) => {
    if (i === 0) return 'TOTAL';
    if (i === 1) return `${rows.length} employees`;
    return c.money ? rows.reduce((t, r) => t + Number(c.value(r, 0)), 0).toFixed(2) : '';
  });
  return [SUKI_PF_COLS.map((c) => c.label), [...body, total]] as const;
}

// Payroll-line statuses collapse to what matters for a statutory filing: lines that
// count toward the totals (OK + PROCESSED) vs lines held out of them.
const REGISTER_BUCKETS = ['payable', 'hold'];
const REGISTER_LABELS = { payable: 'Payable', hold: 'On Hold' };
const REGISTER_TONES = { payable: 'success', hold: 'warning' } as const;
const getRegisterBucket = (r: RegisterRow) => (['OK', 'PROCESSED', 'PAID'].includes(r.status.toUpperCase()) ? 'payable' : r.status);

// Department and Unit come on the register row; Designation and Employee Type are added from the directory.
const REGISTER_ROW_FILTERS: FilterDef<RegisterRow>[] = [
  { key: 'department', label: 'Departments', get: (r) => r.department },
  { key: 'unit', label: 'Units', get: (r) => r.unit },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export default function StatutoryRegisterPage({ type, title, hasEmployerShare }: {
  type: 'pf' | 'esi' | 'lwf' | 'tds';
  title: string;
  hasEmployerShare: boolean;
}) {
  const toast = useToast();
  // The register CSV follows the table as the user arranged it (Columns menu /
  // header drag). The ECR / MC / LWF filing files keep their fixed layout.
  const arrangeExport = useReportExportOrder();
  const [runs, setRuns] = useState<Run[]>([]);
  const [runId, setRunId] = useState<number | null>(null);
  const [data, setData] = useState<RegisterResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const registerRows = useMemo(() => data?.rows ?? [], [data]);
  const tabs = useStatusTabs(registerRows, getRegisterBucket, { statuses: REGISTER_BUCKETS, labels: REGISTER_LABELS, tones: REGISTER_TONES });
  const dir = useEmployeeDirectory();
  const filterDefs = useMemo(
    () => [...REGISTER_ROW_FILTERS, ...orgFilterDefs<RegisterRow>(dir, (r) => dir.byId.get(r.employeeId), ['designation', 'employeeType'])],
    [dir],
  );
  const f = useTableFilters(tabs.filtered, filterDefs);
  // What the export names and keeps: the status tab plus the dropdowns.
  const exportFilters = [...(tabs.value ? [{ label: 'Status', value: (REGISTER_LABELS as Record<string, string>)[tabs.value] ?? tabs.value }] : []), ...f.active];

  useEffect(() => {
    fetch('/api/payroll/runs')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j) => {
        const list: Run[] = (j.data ?? j ?? []).filter((r: Run) => ['CALCULATED', 'APPROVED', 'LOCKED', 'POSTED'].includes(r.status));
        setRuns(list);
        if (list.length) setRunId(list[0].id);
      })
      .catch(() => {});
  }, []);

  const load = useCallback(async (id: number) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/statutory/${type}?runId=${id}`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to load register');
      }
      setData(await res.json());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load register');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [type, toast]);

  useEffect(() => {
    // Defer the load (and its setLoading) out of the effect's synchronous
    // pass — react-hooks/set-state-in-effect.
    if (runId) queueMicrotask(() => void load(runId));
  }, [runId, load]);

  const isSuki = data?.layout === 'suki';
  const serialOf = useMemo(() => new Map(f.filtered.map((r, i) => [r.id, i + 1])), [f.filtered]);
  const columns = useMemo<Column<RegisterRow>[]>(() => {
    if (isSuki) return sukiPfColumns(serialOf);
    const cols: Column<RegisterRow>[] = [
      { key: 'employeeCode', label: EMP_ID_LABEL, sortable: true, sortValue: (r) => empId(r) || null, render: (r) => <span className="font-mono text-xs">{empId(r)}</span> },
      { key: 'employeeName', label: 'Employee' },
      { key: 'department', label: 'Department', render: (r) => r.department ?? '—' },
      { key: 'gross', label: 'Gross', numeric: true, numericValue: (r) => r.gross, render: (r) => inr(r.gross) },
      { key: 'employeeShare', label: 'Employee Share', numeric: true, numericValue: (r) => r.employeeShare, render: (r) => inr(r.employeeShare) },
    ];
    if (hasEmployerShare) {
      cols.push({ key: 'employerShare', label: 'Employer Share', numeric: true, numericValue: (r) => r.employerShare ?? 0, render: (r) => inr(r.employerShare ?? 0) });
    }
    cols.push({ key: 'total', label: 'Total', numeric: true, numericValue: (r) => r.total, render: (r) => inr(r.total) });
    // Plain text so the rich-table mode badges the state and greys the reason.
    cols.push({ key: 'status', label: 'Status', render: (r) => (r.holdReason ? `${r.status} · ${r.holdReason}` : r.status) });
    return cols;
  }, [hasEmployerShare, isSuki, serialOf]);

  const run = data?.run;

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Payroll · Statutory" title={`${title} Register`} description={`${title} amounts as computed in the selected payroll run.`} />

      <SectionCard title="Payroll Run">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-64">
            <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Run</div>
            <SearchableSelect
              options={runs.map((r) => ({ label: `${MONTHS[r.month - 1]} ${r.year} — ${r.status}`, value: r.id }))}
              value={runId ?? ''}
              onChange={(v) => setRunId(v === '' ? null : Number(v))}
              placeholder="Select a run…"
            />
          </div>
          <MonthlyRunPeriod run={runs.find((r) => r.id === Number(runId))} />
          {run && isSuki && (
            // Suki: one formatted Excel of the register as shown — no CSV / ECR buttons.
            <>
              <PreviewButton
                source={xlsxPreviewSource(() => sukiPfTable(f.filtered), { title: `${title} Register — ${MONTHS[run.month - 1]} ${run.year}`, fileName: `${type}-register-${run.year}-${run.month}.xlsx`, filters: exportFilters, arrange: arrangeExport.table })}
                title={`${title} Register — ${MONTHS[run.month - 1]} ${run.year}`}
                fileName={`${type}-register-${run.year}-${run.month}.xlsx`}
              />
              <ExportExcelButton source={() => sukiPfTable(f.filtered)} title={`${title} Register — ${MONTHS[run.month - 1]} ${run.year}`} fileName={`${type}-register-${run.year}-${run.month}.xlsx`} size="sm" filters={exportFilters} arrange={arrangeExport.table} />
            </>
          )}
          {run && !isSuki && (
            <>
              <PreviewButton
                source={xlsxPreviewSource(arrangeExport.url(`/api/reports/statutory/${type}?runId=${run.id}&format=csv`), { title: `${title} Register — ${MONTHS[run.month - 1]} ${run.year}`, fileName: `${type}-register-${run.year}-${run.month}.xlsx` , filters: exportFilters, match: exportMatch(registerRows, f.filtered) })}
                title={`${title} Register — ${MONTHS[run.month - 1]} ${run.year}`}
                fileName={`${type}-register-${run.year}-${run.month}.xlsx`}
              />
              <ExportExcelButton source={arrangeExport.url(`/api/reports/statutory/${type}?runId=${run.id}&format=csv`)} title={`${title} Register — ${MONTHS[run.month - 1]} ${run.year}`} fileName={`${type}-register-${run.year}-${run.month}.xlsx`} variant="secondary" size="sm" filters={exportFilters} match={exportMatch(registerRows, f.filtered)} />
              {type === 'pf' && (
                <PreviewButton
                  label="Preview ECR"
                  source={`/api/reports/statutory/${type}?runId=${run.id}&format=ecr`}
                  title={`PF ECR File — ${MONTHS[run.month - 1]} ${run.year}`}
                  fileName={`ECR_${run.year}_${run.month}.txt`}
                />
              )}
              {type === 'pf' && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => downloadUrl(`/api/reports/statutory/${type}?runId=${run.id}&format=ecr`)}
                >
                  Download ECR File
                </Button>
              )}
              {type === 'esi' && (
                <PreviewButton
                  label="Preview MC"
                  source={`/api/reports/statutory/${type}?runId=${run.id}&format=mc`}
                  title={`ESI MC File — ${MONTHS[run.month - 1]} ${run.year}`}
                  fileName={`ESI_MC_${run.year}_${run.month}.csv`}
                />
              )}
              {type === 'esi' && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => downloadUrl(`/api/reports/statutory/${type}?runId=${run.id}&format=mc`)}
                >
                  Download MC File
                </Button>
              )}
              {type === 'lwf' && (
                <PreviewButton
                  label="Preview LWF Filing"
                  source={`/api/reports/statutory/${type}?runId=${run.id}&format=lwf`}
                  title={`LWF Filing — ${MONTHS[run.month - 1]} ${run.year}`}
                  fileName={`lwf-filing-${run.year}-${run.month}.csv`}
                />
              )}
              {type === 'lwf' && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => downloadUrl(`/api/reports/statutory/${type}?runId=${run.id}&format=lwf`)}
                >
                  Download LWF Filing CSV
                </Button>
              )}
            </>
          )}
        </div>
      </SectionCard>

      <SectionCard title={`${title} — ${run ? `${MONTHS[run.month - 1]} ${run.year}` : ''}`}>
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : !data ? (
          <p className="py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Pick a payroll run to see the register.</p>
        ) : (
          <>
            <RunStatusNotice status={run?.status} />
            {data.filingGaps && (
              <div className="mb-3">
                <Alert tone="warning">
                  {data.filingGaps.reason}
                  <div className="mt-1 text-xs">{data.filingGaps.employees.join(' · ')}</div>
                </Alert>
              </div>
            )}
            <StatusFilterTabs tabs={tabs} />
            <DataTable
              columns={columns}
              data={f.filtered}
              filters={f.controls}
              emptyMessage={tabs.value ? `No ${REGISTER_LABELS[tabs.value as keyof typeof REGISTER_LABELS]?.toLowerCase() ?? tabs.value} lines in this run.` : 'No payroll lines in this run.'}
            />
            {data.rows.length > 0 && (
              <div className="mt-3 flex flex-wrap justify-end gap-6 border-t pt-3 text-sm font-semibold" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                <span>{data.totals.count} payable employees</span>
                <span>Gross: {inr(data.totals.gross)}</span>
                {isSuki ? (
                  <>
                    <span>EPF 12%: {inr(data.totals.pfEmployee ?? 0)}</span>
                    <span>EPS: {inr(data.totals.eps ?? 0)}</span>
                    <span>EDLI: {inr(data.totals.edli ?? 0)}</span>
                    <span>ESI (Emp): {inr(data.totals.esiEmployee ?? 0)}</span>
                    <span>ESI (Er): {inr(data.totals.esiEmployer ?? 0)}</span>
                    <span>CTC: {inr(data.totals.ctc ?? 0)}</span>
                    <span>Net: {inr(data.totals.netPayable ?? 0)}</span>
                  </>
                ) : (
                  <>
                    <span>Employee: {inr(data.totals.employeeShare)}</span>
                    {hasEmployerShare && <span>Employer: {inr(data.totals.employerShare)}</span>}
                    <span>Total: {inr(data.totals.total)}</span>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </SectionCard>
    </div>
  );
}
