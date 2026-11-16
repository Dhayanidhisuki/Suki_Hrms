/**
 * Shared statutory register — powers Payroll > Statutory > {PF, ESI, LWF,
 * TDS} and the matching Reports > Statutory leaves. Month picker drives
 * /api/reports/statutory/[type]; HOLD lines render greyed and excluded from
 * totals; CSV export streams the same endpoint with format=csv.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { MonthlyRunPeriod, Alert, Button, DataTable, PageHeader, PreviewButton, SearchableSelect, SectionCard, Spinner, StatusFilterTabs, useToast, type Column, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { exportMatch } from '@/lib/reportXlsx';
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
}

interface RegisterResponse {
  run: Run;
  rows: RegisterRow[];
  totals: { gross: number; employeeShare: number; employerShare: number; total: number; count: number };
  filingGaps?: { reason: string; employees: string[] } | null;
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

  const columns = useMemo<Column<RegisterRow>[]>(() => {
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
  }, [hasEmployerShare]);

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
          {run && (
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
                <span>Employee: {inr(data.totals.employeeShare)}</span>
                {hasEmployerShare && <span>Employer: {inr(data.totals.employerShare)}</span>}
                <span>Total: {inr(data.totals.total)}</span>
              </div>
            )}
          </>
        )}
      </SectionCard>
    </div>
  );
}
