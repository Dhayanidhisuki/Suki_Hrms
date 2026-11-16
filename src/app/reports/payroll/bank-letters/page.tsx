/**
 * Reports > Payroll > Bank Statement (KUN "Bank Statement Report" format) —
 * salary credit grouped by bank: per bank the employee count, total net
 * payable and the employee list, rendered as bank-wise credit letters.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { MonthlyRunPeriod, Button, DataTable, PageHeader, PreviewButton, SearchableSelect, SectionCard, Spinner, useToast, type Column, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { downloadUrl } from '@/lib/downloadUrl';
import { formatDate } from '@/lib/format-date';
import { inr } from '@/lib/payrollSummaryTypes';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { Download } from 'lucide-react';
import RunStatusNotice from '@/components/payroll/RunStatusNotice';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';

interface Run { id: number; year: number; month: number; status: string }

interface BankGroup {
  id: number;
  bank: string;
  count: number;
  totalNet: number;
  employees: Array<{ code: string; name: string; account: string | null; ifsc: string | null; net: number }>;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export default function BankStatementPage() {
  const toast = useToast();
  const arrangeExport = useReportExportOrder();
  const [runs, setRuns] = useState<Run[]>([]);
  const [runId, setRunId] = useState<number | ''>('');
  const [run, setRun] = useState<Run | null>(null);
  const [rows, setRows] = useState<BankGroup[]>([]);
  const [total, setTotal] = useState<{ banks: number; count: number; net: number } | null>(null);
  const [openBank, setOpenBank] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch('/api/payroll/runs')
      .then(async (r) => {
        if (!r.ok) throw new Error('Failed to load runs');
        return r.json();
      })
      .then((j) => setRuns((j.data ?? j).filter((r: Run) => ['CALCULATED', 'APPROVED', 'LOCKED', 'POSTED'].includes(r.status))))
      .catch(() => toast.error('Failed to load payroll runs'));
  }, [toast]);

  const load = useCallback(async (id: number) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/payroll/bank-letters?runId=${id}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load bank statement');
      setRows(j.rows ?? []);
      setTotal(j.total ?? null);
      setRun(j.run ?? null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (runId) void load(Number(runId));
  }, [runId, load]);

  // One bank's salary credit request letter as PDF (the company template when uploaded).
  const letterUrl = useCallback(
    (bank: string) => `/api/reports/payroll/bank-letters?runId=${runId}&format=pdf&bank=${encodeURIComponent(bank)}`,
    [runId]
  );
  const letterPdf = useCallback((bank: string) => downloadUrl(letterUrl(bank)), [letterUrl]);

  const summaryColumns = useMemo<Column<BankGroup>[]>(() => [
    { key: 'bank', label: 'Bank', sortable: true, render: (r) => <span className="font-medium">{r.bank}</span> },
    { key: 'count', label: 'Employees', numeric: true, numericValue: (r) => r.count },
    { key: 'totalNet', label: 'Total Net Payable', numeric: true, numericValue: (r) => r.totalNet, render: (r) => <span className="font-semibold">{inr(r.totalNet)}</span> },
    {
      key: 'action', label: '',
      render: (r) => (
        <div className="flex items-center justify-end gap-2">
          <Button size="xs" variant={openBank === r.id ? 'primary' : 'secondary'} onClick={() => setOpenBank(openBank === r.id ? null : r.id)}>
            {openBank === r.id ? 'Hide' : 'View'} Letter
          </Button>
          {r.bank !== 'Missing bank details' && (
            <>
              <PreviewButton size="xs" source={letterUrl(r.bank)} title={`Salary Credit Letter — ${r.bank}`} fileName={`bank-letter-${r.bank}.pdf`} />
              <Button size="xs" variant="secondary" onClick={() => letterPdf(r.bank)}>
                <Download className="mr-1 inline h-3.5 w-3.5" />PDF
              </Button>
            </>
          )}
        </div>
      ),
    },
  ], [openBank, letterPdf, letterUrl]);

  interface EmpRow { id: number; code: string; name: string; account: string | null; ifsc: string | null; net: number }
  const empColumns = useMemo<Column<EmpRow>[]>(
    () => [
      { key: 'code', label: EMP_ID_LABEL, sortable: true, render: (e) => <span className="font-mono text-xs">{e.code}</span> },
      { key: 'name', label: 'Employee' },
      { key: 'account', label: 'Account No.', render: (e) => <span className="font-mono text-xs">{e.account ?? '—'}</span> },
      { key: 'ifsc', label: 'IFSC', render: (e) => <span className="font-mono text-xs">{e.ifsc ?? '—'}</span> },
      { key: 'net', label: 'Net', numeric: true, numericValue: (e) => e.net, render: (e) => inr(e.net) },
    ],
    []
  );

  const open = rows.find((r) => r.id === openBank);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Reports · Payroll"
        title="Bank Statement"
        description="Salary credit grouped by bank — the count, total net payable and employee list behind each bank's salary credit letter."
        actions={
          <>
            <div className="w-56">
              <SearchableSelect
                options={runs.map((r) => ({ value: r.id, label: `${r.year}-${String(r.month).padStart(2, '0')} (${r.status})` }))}
                value={runId}
                onChange={(v) => setRunId(v === '' ? '' : Number(v))}
                placeholder="Select a run…"
              />
            </div>
            <MonthlyRunPeriod run={runs.find((r) => r.id === Number(runId))} />
            {runId && (() => {
              const exportHref = arrangeExport.url(`/api/reports/payroll/bank-letters?runId=${runId}&format=csv`);
              return (
                <>
                  <PreviewButton source={xlsxPreviewSource(exportHref, { title: 'Bank Statement', fileName: `bank-statement-${runId}.xlsx` })} title="Bank Statement" fileName={`bank-statement-${runId}.xlsx`} />
                  <ExportExcelButton source={exportHref} title={'Bank Statement'} fileName={`bank-statement-${runId}.xlsx`} variant="primary" size="sm" />
                  <Button variant="secondary" size="sm" onClick={() => downloadUrl(exportHref)}>CSV</Button>
                </>
              );
            })()}
          </>
        }
      />

      {runId && (
        <>
          <RunStatusNotice status={run?.status} />
          <SectionCard title="Bank-wise Summary">
            {loading ? (
              <div className="flex justify-center py-10"><Spinner /></div>
            ) : (
              <DataTable zebra columns={summaryColumns} data={rows} emptyMessage="No payable lines in this run." />
            )}
          </SectionCard>

          {open && (
            <SectionCard title={`Salary Credit Letter — ${open.bank}`}>
              <div className="mx-auto max-w-3xl rounded-xl border-2 p-6 print:border-black" style={{ borderColor: 'var(--border-main)' }}>
                <div className="text-center">
                  <h2 className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>Salary Credit Letter</h2>
                  <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                    For the salary month of {run ? `${MONTHS[run.month - 1]} ${run.year}` : ''} · generated {formatDate(new Date().toISOString())}
                  </p>
                </div>
                <div className="mt-4 space-y-1 text-sm" style={{ color: 'var(--text-primary)' }}>
                  <p className="font-semibold">To,</p>
                  <p>The Branch Manager,</p>
                  <p>{open.bank}</p>
                </div>
                <div className="mt-4 text-sm leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                  <p>Dear Sir/Madam,</p>
                  <p className="mt-2">
                    We request you to credit the salaries of our <strong>{open.count}</strong> employee(s) whose accounts are held with your
                    bank, for a total of <strong>{inr(open.totalNet)}</strong>, as per the attached statement for the salary month
                    of {run ? `${MONTHS[run.month - 1]} ${run.year}` : ''}.
                  </p>
                </div>
                <div className="mt-5 flex justify-end gap-2">
                  {open.bank !== 'Missing bank details' && (
                    <PreviewButton variant="chip" className="print:hidden" source={letterUrl(open.bank)} title={`Salary Credit Letter — ${open.bank}`} fileName={`bank-letter-${open.bank}.pdf`} />
                  )}
                  {open.bank !== 'Missing bank details' && (
                    <button
                      className="rounded-lg border px-3 py-1 text-xs font-semibold print:hidden"
                      style={{ borderColor: 'var(--border-main)', color: 'var(--primary)' }}
                      onClick={() => letterPdf(open.bank)}
                    >
                      Download PDF
                    </button>
                  )}
                  <button
                    className="rounded-lg border px-3 py-1 text-xs print:hidden"
                    style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
                    onClick={() => window.print()}
                  >
                    Print Letter
                  </button>
                </div>
              </div>

              <div className="mt-4">
                <DataTable clientPaging zebra columns={empColumns} data={open.employees.map((e, i) => ({ id: i, ...e }))} emptyMessage="No employees." />
                <div className="mt-2 flex justify-end text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Total: {inr(open.totalNet)} ({open.count} employees)
                </div>
              </div>
            </SectionCard>
          )}

          {total && rows.length > 0 && (
            <p className="text-right text-xs" style={{ color: 'var(--text-muted)' }}>
              {total.banks} bank(s) · {total.count} employees · {inr(total.net)} total net payable
            </p>
          )}
        </>
      )}
    </div>
  );
}
