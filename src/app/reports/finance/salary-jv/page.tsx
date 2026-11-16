/**
 * Reports > Finance > Salary JV — the KUN "COPY-TABLE" journal: GL code /
 * GL name / Dr / Cr for a payroll run, handed to Finance for booking into
 * the ERP. The GL mapping editor below sets the company's payable/expense
 * ledger accounts (per-component expense GLs live on Masters → Salary
 * Components).
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { MonthlyRunPeriod, Alert, Button, DataTable, PageHeader, PreviewButton, SearchableSelect, SectionCard, useToast, type Column, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { downloadUrl } from '@/lib/downloadUrl';
import { inr } from '@/lib/payrollSummaryTypes';
import RunStatusNotice from '@/components/payroll/RunStatusNotice';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';

interface Run { id: number; year: number; month: number; status: string }
interface JvRow { id: number; glCode: string; glName: string; dr: number; cr: number }
interface GlMapRow { key: string; label: string; glCode: string; glName: string }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function GlMappingEditor({ onSaved }: { onSaved: () => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<GlMapRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    fetch('/api/masters/payable-gls')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j) => setRows(j.data ?? []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  const setRow = (key: string, patch: Partial<GlMapRow>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/masters/payable-gls', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows: rows.map((r) => ({ key: r.key, glCode: r.glCode.trim(), glName: r.glName.trim() })) }),
      });
      const j = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(j.error ?? 'Save failed');
      toast.success('GL mapping saved');
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return null;
  return (
    <SectionCard title="GL account mapping" description="Ledger accounts the JV books each bucket to. Per-component expense GLs are set on the salary component itself (Masters → Salary Components).">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-[var(--text-muted)]">
            <th className="py-2 pr-4">JV bucket</th>
            <th className="py-2 pr-2 w-44">GL Code</th>
            <th className="py-2">GL Name</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td className="py-1 pr-4">{r.label}</td>
              <td className="py-1 pr-2">
                <input
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-2 py-1.5 font-mono text-xs"
                  value={r.glCode}
                  onChange={(e) => setRow(r.key, { glCode: e.target.value })}
                  placeholder="e.g. 502010101001"
                />
              </td>
              <td className="py-1">
                <input
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-2 py-1.5"
                  value={r.glName}
                  onChange={(e) => setRow(r.key, { glName: e.target.value })}
                  placeholder={r.label}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3">
        <Button variant="primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save GL mapping'}</Button>
      </div>
    </SectionCard>
  );
}

export default function SalaryJvPage() {
  const toast = useToast();
  const arrangeExport = useReportExportOrder();
  const [runs, setRuns] = useState<Run[]>([]);
  const [runId, setRunId] = useState<number | null>(null);
  const [rows, setRows] = useState<JvRow[]>([]);
  const [voucher, setVoucher] = useState('');
  const [totals, setTotals] = useState<{ dr: number; cr: number } | null>(null);
  const [loading, setLoading] = useState(false);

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
      const res = await fetch(`/api/reports/finance/salary-jv?runId=${id}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load');
      setRows(j.rows ?? []);
      setVoucher(j.voucher ?? '');
      setTotals(j.totals ?? null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
      setRows([]);
      setTotals(null);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (runId) void Promise.resolve().then(() => load(runId));
  }, [runId, load]);

  const columns = useMemo<Column<JvRow>[]>(() => [
    { key: 'glCode', label: 'GL Code No', render: (r) => <span className="font-mono text-xs">{r.glCode}</span> },
    { key: 'glName', label: 'GL Name' },
    { key: 'dr', label: 'Dr', numeric: true, numericValue: (r) => r.dr, render: (r) => (r.dr ? inr(r.dr) : '') },
    { key: 'cr', label: 'Cr', numeric: true, numericValue: (r) => r.cr, render: (r) => (r.cr ? inr(r.cr) : '') },
  ], []);

  const runOptions = runs.map((r) => ({ label: `${MONTHS[r.month - 1]} ${r.year} · ${r.status}`, value: r.id }));
  const unmapped = rows.filter((r) => r.glCode === '(unmapped)').length;

  return (
    <div className="space-y-4">
      <PageHeader title="Salary JV (COPY-TABLE)" description="Monthly salary journal voucher for Finance — GL code, Dr and Cr per ledger account." />
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-72">
          <SearchableSelect options={runOptions} value={runId ?? undefined} onChange={(v) => setRunId(v === '' ? null : Number(v))} placeholder="Select payroll run" />
        </div>
        <MonthlyRunPeriod run={runs.find((r) => r.id === Number(runId))} />
        {(() => {
          const exportHref = arrangeExport.url(`/api/reports/finance/salary-jv?runId=${runId}&format=csv`);
          return (
            <>
              <PreviewButton size="md" disabled={!runId} source={xlsxPreviewSource(exportHref, { title: 'Salary JV (COPY-TABLE)', fileName: `salary-jv-${runId}.xlsx` })} title="Salary JV (COPY-TABLE)" fileName={`salary-jv-${runId}.xlsx`} />
              <ExportExcelButton source={exportHref} title={'Salary JV (COPY-TABLE)'} fileName={`salary-jv-${runId}.xlsx`} variant="secondary" disabled={!runId} size="md" />
              <Button variant="secondary" disabled={!runId} onClick={() => downloadUrl(exportHref)}>CSV</Button>
            </>
          );
        })()}
      </div>

      {unmapped > 0 && (
        <Alert tone="warning">{unmapped} JV line(s) have no GL account mapped — set them in the mapping table below so the export carries real codes.</Alert>
      )}

      <RunStatusNotice status={runs.find((r) => r.id === runId)?.status} />
      <SectionCard title={voucher || 'Journal voucher'}>
        <DataTable zebra columns={columns} data={rows} loading={loading} emptyMessage="No payable lines in this run" />
        {totals && (
          <div className="mt-3 flex justify-end gap-8 text-sm font-semibold">
            <span>Total Dr: {inr(totals.dr)}</span>
            <span>Total Cr: {inr(totals.cr)}</span>
            {Math.abs(totals.dr - totals.cr) <= 0.005
              ? <span className="text-[var(--success)]">Balanced ✓</span>
              : <span className="text-[var(--danger)]">Out of balance</span>}
          </div>
        )}
      </SectionCard>

      <GlMappingEditor onSaved={() => runId && load(runId)} />
    </div>
  );
}
