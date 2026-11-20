/**
 * Bulk Upload Benefits — the "manual entry + bulk upload" path the BRD
 * asked for on Double Machine Allowance / Attendance Bonus / Extra Work
 * Allowance / Referral Bonus (no approval chain was specified for these,
 * unlike Mispunch/OT/Leave — HR just enters/uploads and it lands on the
 * payslip). Works for any earning/deduction salary component, not just
 * those four — one row per employee, applied via the same
 * PayrollLineComponent.isAdhoc mechanism the single-line Add Ad-hoc Line
 * action and Apply Canteen/Petrol both use, just looped client-side over
 * the uploaded rows and posted to the existing per-line adhoc endpoint.
 */

'use client';

import { useState, useEffect, useCallback, useMemo, useRef, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import * as XLSX from 'xlsx';
import { Alert, Button, ConfirmDialog, DataTable, PageHeader, PreviewButton, SectionCard, StatusBadge, StatusFilterTabs, type BadgeTone, type Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { orgFilterDefs } from '@/components/payroll/orgFilterDefs';
import FilePicker from '@/components/ui/FilePicker';
import Icon from '@/components/layout/NavIcons';
import { downloadTemplateWithDropdowns, templateBlobWithDropdowns, type DropdownRule } from '@/lib/templateDownload';

interface RunLine {
  id: number;
  employee: { oldEmployeeCode: string | null; firstName: string; lastName: string };
}
interface RunResponse {
  id: number;
  status: string;
  lines: RunLine[];
}
interface SalaryComponentOption {
  id: number;
  code: string;
  name: string;
  type: string;
}

interface UploadRow {
  id: number;
  row: number;
  employeeCode: string;
  componentCode: string;
  amount: number;
  employeeName?: string;
  status: 'ready' | 'applying' | 'applied' | 'failed';
  error?: string;
}

const TEMPLATE_COLUMNS = ['Emp ID', 'Component Code', 'Amount'];
const TEMPLATE_FILENAME = 'payroll-bulk-adhoc-template.xlsx';

const UPLOAD_ROW_TONE: Record<UploadRow['status'], BadgeTone> = {
  ready: 'info',
  applying: 'warning',
  applied: 'success',
  failed: 'danger',
};

const UPLOAD_STATUSES = ['ready', 'applying', 'applied', 'failed'];
const UPLOAD_TONES = { ready: 'default', applying: 'warning', applied: 'success', failed: 'danger' } as const;
const getUploadStatus = (r: UploadRow) => r.status;
const COMPONENT_DEF: FilterDef<UploadRow> = { key: 'component', label: 'Components', get: (r) => r.componentCode };

function BulkAdhocContent() {
  const runId = useSearchParams().get('runId');
  const [run, setRun] = useState<RunResponse | null>(null);
  const [components, setComponents] = useState<SalaryComponentOption[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<UploadRow[]>([]);
  const [running, setRunning] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [applyConfirmOpen, setApplyConfirmOpen] = useState(false);

  // Discards a stale response rather than letting it clobber a later one —
  // React dev-mode's StrictMode double-invoke otherwise fires two real
  // requests on mount. Same fetchSeqRef pattern as Daily Attendance.
  const fetchSeqRef = useRef(0);

  const fetchData = useCallback(async () => {
    if (!runId) return;
    const seq = ++fetchSeqRef.current;
    setError(null);
    try {
      const [runRes, compRes] = await Promise.all([fetch(`/api/payroll/runs/${runId}`), fetch('/api/masters/salary-components?limit=500')]);
      const runJson = await runRes.json().catch(() => null);
      if (!runRes.ok) throw new Error(runJson?.error ?? 'Failed to load payroll run');
      const compJson = await compRes.json().catch(() => null);
      if (!compRes.ok) throw new Error(compJson?.error ?? 'Failed to load salary components');
      if (seq !== fetchSeqRef.current) return;
      setRun(runJson);
      setComponents((compJson.data ?? []).filter((c: SalaryComponentOption) => c.type === 'earning' || c.type === 'deduction'));
      setLoaded(true);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load');
      setLoaded(true);
    }
  }, [runId]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const templateWorkbook = () => {
    const wb = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([TEMPLATE_COLUMNS, ['EMP001', 'DOUBLE_MACHINE', '500']]);
    sheet['!cols'] = TEMPLATE_COLUMNS.map(() => ({ wch: 22 }));
    XLSX.utils.book_append_sheet(wb, sheet, 'Ad-hoc Lines');

    const compRows = [['Component Code', 'Name', 'Type'], ...components.map((c) => [c.code, c.name, c.type])];
    const compSheet = XLSX.utils.aoa_to_sheet(compRows);
    compSheet['!cols'] = [{ wch: 20 }, { wch: 30 }, { wch: 12 }];
    XLSX.utils.book_append_sheet(wb, compSheet, 'Valid Component Codes');

    return wb;
  };
  // Drop-downs (2026-11-20): Component Code from the Valid Component Codes sheet
  // (the salary component master), Emp ID from this run's employees.
  const templateDropdowns = (): DropdownRule[] => [
    { sheet: 'Ad-hoc Lines', header: 'Component Code', source: { sheet: 'Valid Component Codes', header: 'Component Code' } },
    { sheet: 'Ad-hoc Lines', header: 'Emp ID', values: (run?.lines ?? []).map((l) => l.employee.oldEmployeeCode ?? '').filter(Boolean) },
  ];
  const downloadTemplate = () => void downloadTemplateWithDropdowns(templateWorkbook(), TEMPLATE_FILENAME, templateDropdowns());
  const templateBlob = async () => templateBlobWithDropdowns(templateWorkbook(), templateDropdowns(), { fileName: TEMPLATE_FILENAME });

  const handleFile = async (file: File) => {
    setFileError(null);
    setRows([]);
    if (!run) return;
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const parsed: Record<string, unknown>[] = XLSX.utils.sheet_to_json(sheet, { defval: '' });
    if (parsed.length === 0) {
      setFileError('No rows found in the uploaded file.');
      return;
    }

    const lineByEmployeeCode = new Map(run.lines.map((l) => [l.employee.oldEmployeeCode ?? '', l]));
    const componentByCode = new Map(components.map((c) => [c.code, c]));

    const built: UploadRow[] = parsed.map((r, i) => {
      const employeeCode = String(r['Emp ID'] ?? r['Employee Code'] ?? '').trim();
      const componentCode = String(r['Component Code'] ?? '').trim();
      const amount = Number(r['Amount']);
      const line = lineByEmployeeCode.get(employeeCode);
      const component = componentByCode.get(componentCode);

      let error: string | undefined;
      if (!line) error = `Emp ID "${employeeCode}" not found in this run`;
      else if (!component) error = `Component code "${componentCode}" not found`;
      else if (!Number.isFinite(amount) || amount <= 0) error = 'Amount must be a positive number';

      return {
        id: i,
        row: i + 2,
        employeeCode,
        componentCode,
        amount,
        employeeName: line ? `${line.employee.firstName} ${line.employee.lastName}` : undefined,
        status: error ? 'failed' : 'ready',
        error,
      };
    });
    setRows(built);
  };

  const runUpload = async () => {
    if (!run) return;
    const lineByEmployeeCode = new Map(run.lines.map((l) => [l.employee.oldEmployeeCode ?? '', l]));
    const componentByCode = new Map(components.map((c) => [c.code, c]));
    setRunning(true);
    try {
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (r.status !== 'ready') continue;
        setRows((prev) => prev.map((row, idx) => (idx === i ? { ...row, status: 'applying' } : row)));
        const line = lineByEmployeeCode.get(r.employeeCode);
        const component = componentByCode.get(r.componentCode);
        if (!line || !component) continue;
        try {
          const res = await fetch(`/api/payroll/runs/${run.id}/lines/${line.id}/adhoc`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ salaryComponentId: component.id, amount: r.amount }),
          });
          if (!res.ok) throw new Error((await res.json()).error ?? 'Failed');
          setRows((prev) => prev.map((row, idx) => (idx === i ? { ...row, status: 'applied' } : row)));
        } catch (err) {
          setRows((prev) => prev.map((row, idx) => (idx === i ? { ...row, status: 'failed', error: err instanceof Error ? err.message : 'Failed' } : row)));
        }
      }
    } finally {
      setRunning(false);
    }
  };

  const columns: Column<UploadRow>[] = [
    { key: 'row', label: 'Row' },
    { key: 'employeeCode', label: 'Emp ID', render: (r) => `${r.employeeCode}${r.employeeName ? ` — ${r.employeeName}` : ''}` },
    { key: 'componentCode', label: 'Component' },
    { key: 'amount', label: 'Amount' },
    {
      key: 'status',
      label: 'Status',
      render: (r) => <StatusBadge tone={UPLOAD_ROW_TONE[r.status]} dot>{r.status}</StatusBadge>,
    },
    { key: 'error', label: 'Details', render: (r) => r.error ?? '' },
  ];

  const tabs = useStatusTabs(rows, getUploadStatus, { statuses: UPLOAD_STATUSES, tones: UPLOAD_TONES });
  // Upload rows carry the employee code (old code), so org dimensions resolve through the directory by code.
  const dir = useEmployeeDirectory();
  const filterDefs = useMemo(
    () => [...orgFilterDefs<UploadRow>(dir, (r) => dir.byCode.get(r.employeeCode), ['department', 'designation']), COMPONENT_DEF],
    [dir],
  );
  const f = useTableFilters(tabs.filtered, filterDefs);

  if (!runId) return <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Open this page from Salary Processing (needs a runId).</p>;
  if (error) {
    return <Alert tone="danger">{error}</Alert>;
  }
  if (!loaded) return <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</p>;

  const readyCount = rows.filter((r) => r.status === 'ready').length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Payroll"
        title="Bulk Upload Benefits"
        description="One row per employee — applies as an ad-hoc line on their payslip for this run only."
        actions={
          <Link
            href="/payroll/processing/salary"
            className="inline-flex items-center rounded-xl border px-4 py-2.5 text-sm font-semibold transition hover:bg-[var(--bg-hover)]"
            style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}
          >
            Back to Salary Processing
          </Link>
        }
      />

      <SectionCard title="Upload file" description="Download the template, fill one row per employee, then choose the completed file.">
        <div className="space-y-3">
          <div className="flex gap-2">
            <PreviewButton size="sm" source={templateBlob} title="Bulk ad-hoc payroll template" fileName={TEMPLATE_FILENAME} />
            <Button variant="primary" size="sm" leftIcon={<Icon name="download" size={14} />} onClick={downloadTemplate}>
              Download Template
            </Button>
          </div>
          <FilePicker
            accept=".xlsx,.xls"
            fileName={fileName}
            hint=".xlsx or .xls — columns: Emp ID, Component Code, Amount"
            onChange={(f) => {
              setFileName(f?.name ?? null);
              if (f) handleFile(f);
            }}
          />
          {fileError && <Alert tone="danger">{fileError}</Alert>}
        </div>
      </SectionCard>

      {rows.length > 0 && (
        <SectionCard
          title="Upload preview"
          count={rows.length}
          description={`${readyCount} ready to apply`}
          actions={
            <Button variant="primary" size="sm" loading={running} disabled={running || readyCount === 0} onClick={() => setApplyConfirmOpen(true)}>
              {running ? 'Applying…' : `Apply ${readyCount} Line(s)`}
            </Button>
          }
        >
          <StatusFilterTabs tabs={tabs} />
          <DataTable columns={columns} data={f.filtered} filters={f.controls} emptyMessage={tabs.value ? `No ${tabs.value} rows.` : 'No rows.'} />
        </SectionCard>
      )}

      <ConfirmDialog
        title="Apply Ad-hoc Entries"
        message={`Apply ${readyCount} ad-hoc entries to this payroll run?`}
        isOpen={applyConfirmOpen}
        onConfirm={runUpload}
        onClose={() => setApplyConfirmOpen(false)}
        confirmLabel="Apply"
      />
    </div>
  );
}

export default function BulkAdhocPage() {
  return (
    <Suspense fallback={null}>
      <BulkAdhocContent />
    </Suspense>
  );
}
