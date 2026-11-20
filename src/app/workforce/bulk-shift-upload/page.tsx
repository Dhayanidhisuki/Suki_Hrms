/**
 * Bulk Shift Upload — admin uploads a CSV/Excel file to create shift
 * assignment overrides in bulk. Expected columns: employeeCode, date, shiftCode
 *
 * UI pass (2026-09): 3-step layout (template → upload → results), drag-and-drop
 * zone, result KPIs and an errors-first result table. Endpoint unchanged.
 */

'use client';

import { useState, useRef, useMemo } from 'react';
import Link from 'next/link';
import { PageHeader, Alert, StatusBadge, SectionCard, StatusFilterTabs, Button, Stepper, KPICard, KPIGrid, EmptyState, ConfirmDialog, PreviewButton, useToast } from '@/components/ui';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import Icon from '@/components/layout/NavIcons';
import * as XLSX from 'xlsx';
import { templateBlobWithDropdowns } from '@/lib/templateDownload';

interface UploadResult {
  row: number;
  employeeCode: string;
  date: string;
  shiftCode: string;
  status: 'ok' | 'error';
  message?: string;
}

// Row outcomes from the API; the page opens on the failures.
const RESULT_STATUSES = ['error', 'ok'];
const RESULT_LABELS = { error: 'Errors', ok: 'Applied' };
const RESULT_TONES = { error: 'danger', ok: 'success' } as const;
const getResultStatus = (r: UploadResult) => r.status;

const UploadIcon = () => <Icon name="upload" size={28} strokeWidth={1.75} />;
const FileIcon = () => <Icon name="document" size={18} strokeWidth={2} />;

/**
 * The template — shared by Download and the in-app Preview. Excel since
 * 2026-11-20 so shiftCode can be a drop-down of the Shift master codes, read
 * fresh at each download (a CSV can't carry a drop-down; CSV uploads still work).
 */
const templateBlob = async () => {
  const shifts = await fetch('/api/masters/shift-masters?limit=500&status=active')
    .then((r) => (r.ok ? r.json() : { data: [] }))
    .then((j: { data?: { code: string }[] }) => (j.data ?? []).map((s) => s.code))
    .catch(() => [] as string[]);
  const wb = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    ['employeeCode', 'date', 'shiftCode'],
    ['RC027', '2026-07-20', shifts[0] ?? 'GENERAL'],
    ['RC028', '2026-07-20', shifts[1] ?? shifts[0] ?? 'MORNING'],
  ]);
  sheet['!cols'] = [{ wch: 16 }, { wch: 14 }, { wch: 18 }];
  XLSX.utils.book_append_sheet(wb, sheet, 'Shifts');
  return templateBlobWithDropdowns(wb, [{ sheet: 'Shifts', header: 'shiftCode', values: shifts }], { fileName: 'bulk-shift-template' });
};

const formatBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

export default function BulkShiftUploadPage() {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<{ created: number; errors: number; total: number; results: UploadResult[] } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [confirmUploadOpen, setConfirmUploadOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const resultRows = useMemo(() => result?.results ?? [], [result]);
  const resultTabs = useStatusTabs(resultRows, getResultStatus, { statuses: RESULT_STATUSES, labels: RESULT_LABELS, tones: RESULT_TONES, initial: 'error' });
  const setResultFilter = resultTabs.setValue;

  const step = result ? 'results' : file ? 'upload' : 'template';
  const completed = result ? ['template', 'upload'] : file ? ['template'] : [];

  const handleUpload = async () => {
    setConfirmUploadOpen(false);
    if (!file) {
      toast.warning('Please select a file first');
      return;
    }
    setUploading(true);
    setResult(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/workforce/bulk-shift-upload', {
        method: 'POST',
        body: formData,
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? 'Upload failed');
        return;
      }
      setResult(json);
      setResultFilter(json.errors > 0 ? 'error' : '');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const downloadTemplate = async () => {
    const url = URL.createObjectURL(await templateBlob());
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bulk-shift-template.xlsx';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000); // Safari cancels the download if revoked at once
  };

  const pickFile = (f: File | null | undefined) => {
    if (!f) return;
    setFile(f);
    setResult(null);
  };

  const reset = () => {
    setFile(null);
    setResult(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  // Upload report rows carry an employee code, a date and a shift code: slice by shift and month from the row,
  // and by Department / Designation / Employee Type via the employee directory (rows with an unknown code have none).
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<UploadResult>[]>(
    () => [
      ...(directory.byCode.size > 0
        ? ([
            { key: 'department', label: 'Departments', get: (r) => directory.byCode.get(r.employeeCode)?.department },
            { key: 'designation', label: 'Designations', get: (r) => directory.byCode.get(r.employeeCode)?.designation },
            { key: 'employeeType', label: 'Employee Types', get: (r) => directory.byCode.get(r.employeeCode)?.employeeType },
            { key: 'unit', label: 'Units', get: (r) => directory.byCode.get(r.employeeCode)?.unit },
          ] as FilterDef<UploadResult>[])
        : []),
      { key: 'shift', label: 'Shifts', get: (r) => r.shiftCode },
      { key: 'month', label: 'Months', get: (r) => monthKey(r.date), format: formatMonthKey, sort: 'desc' },
    ],
    [directory],
  );
  const resultFilters = useTableFilters(resultTabs.filtered, filterDefs);
  const visibleResults = resultFilters.filtered;

  const successRate = result && result.total > 0 ? Math.round((result.created / result.total) * 100) : 0;

  return (
    <div className="space-y-4">
      <MasterGroupTabs moduleLabel="Workforce" groupLabel="Attendance" />
      <PageHeader
        eyebrow="Time Office"
        title="Bulk Shift Upload"
        description="Create many shift overrides at once from a CSV or Excel file. Each row becomes a manual override for that employee and date, and the employee is notified."
        actions={
          <Link href="/workforce/shift-plan" className="inline-flex items-center rounded-lg border px-3 py-2 text-sm font-medium transition hover:brightness-95" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)', backgroundColor: 'var(--bg-card)' }}>
            View Shift Plan
          </Link>
        }
      />

      <SectionCard>
        <Stepper
          steps={[{ key: 'template', label: '1 · Prepare file' }, { key: 'upload', label: '2 · Upload' }, { key: 'results', label: '3 · Review results' }]}
          activeKey={step}
          completedKeys={completed}
        />
      </SectionCard>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[360px_1fr]">
        {/* Step 1: format */}
        <SectionCard title="File format" description="CSV or XLSX with exactly these headers in the first row.">
          <div className="overflow-hidden rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
            <table className="w-full text-xs">
              <thead>
                <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                  <th className="px-3 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Column</th>
                  <th className="px-3 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Example</th>
                </tr>
              </thead>
              <tbody style={{ color: 'var(--text-primary)' }}>
                {[
                  ['employeeCode', 'RC027', "Active employee's Reference ID (system code, not the Emp ID)"],
                  ['date', '2026-07-20', 'YYYY-MM-DD (Excel dates also accepted)'],
                  ['shiftCode', 'GENERAL', 'Code from Shift Master (drop-down in the template)'],
                ].map(([col, ex, hint]) => (
                  <tr key={col} style={{ borderTop: '1px solid var(--border-main)' }}>
                    <td className="px-3 py-2 align-top">
                      <code className="rounded px-1.5 py-0.5 font-mono text-[11px]" style={{ backgroundColor: 'var(--bg-subtle)' }}>{col}</code>
                      <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>{hint}</div>
                    </td>
                    <td className="px-3 py-2 align-top font-mono text-[11px] tabular-nums">{ex}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex gap-2">
            <PreviewButton source={templateBlob} title="Bulk shift upload template" fileName="bulk-shift-template.xlsx" />
            <Button size="sm" className="flex-1" onClick={() => void downloadTemplate()} leftIcon={<FileIcon />}>Download Excel template</Button>
          </div>
        </SectionCard>

        {/* Step 2: upload */}
        <SectionCard title="Upload" description="Drop the file here or browse. Existing overrides for the same employee/date are updated.">
          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { e.preventDefault(); setDragOver(false); pickFile(e.dataTransfer.files?.[0]); }}
            onClick={() => fileRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileRef.current?.click(); } }}
            className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition"
            style={{
              borderColor: dragOver ? 'var(--primary)' : file ? 'var(--color-success)' : 'var(--border-main)',
              backgroundColor: dragOver ? 'var(--primary-light)' : file ? 'var(--color-success-bg)' : 'var(--bg-subtle)',
            }}
          >
            <input ref={fileRef} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={(e) => pickFile(e.target.files?.[0])} />
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full" style={{ backgroundColor: 'var(--bg-card)', color: file ? 'var(--color-success)' : 'var(--primary)' }}>
              {file ? <FileIcon /> : <UploadIcon />}
            </div>
            {file ? (
              <>
                <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{file.name}</p>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>{formatBytes(file.size)} · click to choose a different file</p>
              </>
            ) : (
              <>
                <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Drag & drop your file here</p>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>or click to browse · .csv, .xlsx, .xls</p>
              </>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              {file ? 'Ready to upload.' : 'No file selected.'}
            </div>
            <div className="flex gap-2">
              {(file || result) && <Button onClick={reset} disabled={uploading}>Reset</Button>}
              <Button variant="primary" onClick={() => setConfirmUploadOpen(true)} disabled={!file} loading={uploading} leftIcon={!uploading ? <UploadIcon /> : undefined}>
                {uploading ? 'Uploading…' : 'Upload & apply'}
              </Button>
            </div>
          </div>
        </SectionCard>
      </div>

      {/* Step 3: results */}
      {result && (
        <>
          <KPIGrid columns={3}>
            <KPICard label="Rows Processed" value={result.total} tone="info" />
            <KPICard label="Overrides Created" value={result.created} subtitle={`${successRate}% success`} tone="success" />
            <KPICard label="Rows with Errors" value={result.errors} subtitle={result.errors > 0 ? 'fix and re-upload just these rows' : 'no errors'} tone={result.errors > 0 ? 'danger' : 'success'} />
          </KPIGrid>

          {result.errors === 0 ? (
            <Alert tone="success">All {result.created} rows applied successfully. Employees have been notified of their new shifts.</Alert>
          ) : (
            <Alert tone="warning">{result.errors} of {result.total} rows failed. Successful rows are already applied; correct the failed rows and upload them again.</Alert>
          )}

          <SectionCard
            title="Row results"
            count={visibleResults.length}
            flush
          >
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 pt-3">
              <StatusFilterTabs tabs={resultTabs} />
              <div className="flex flex-wrap items-center gap-2">{resultFilters.controls}</div>
            </div>
            {visibleResults.length === 0 ? (
              <EmptyState title="No rows to show" description={resultTabs.value === 'error' ? 'No rows failed — switch to "All" to review every row.' : undefined} compact />
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-xs">
                  <thead>
                    <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                      {['Row', 'Employee', 'Date', 'Shift', 'Status', 'Message'].map((h) => (
                        <th key={h} className="px-4 py-2.5 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody style={{ color: 'var(--text-primary)' }}>
                    {visibleResults.map((r, i) => {
                      const rowBg = i % 2 === 1 ? 'var(--bg-subtle)' : 'transparent';
                      return (
                        <tr
                          key={i}
                          style={{ borderTop: '1px solid var(--border-main)', backgroundColor: rowBg }}
                          className="transition-colors"
                          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
                          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = rowBg)}
                        >
                          <td className="px-4 py-2 tabular-nums" style={{ color: 'var(--text-secondary)' }}>#{r.row}</td>
                          <td className="px-4 py-2 font-medium">{r.employeeCode || <span style={{ color: 'var(--text-secondary)' }}>—</span>}</td>
                          <td className="px-4 py-2 font-mono tabular-nums">{r.date}</td>
                          <td className="px-4 py-2">{r.shiftCode ? <StatusBadge tone="neutral">{r.shiftCode}</StatusBadge> : '—'}</td>
                          <td className="px-4 py-2"><StatusBadge tone={r.status === 'ok' ? 'success' : 'danger'} dot>{r.status === 'ok' ? 'Applied' : 'Failed'}</StatusBadge></td>
                          <td className="px-4 py-2" style={{ color: r.status === 'ok' ? 'var(--text-secondary)' : 'var(--color-danger)' }}>{r.message ?? (r.status === 'ok' ? 'Override created, employee notified' : '')}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </>
      )}

      <ConfirmDialog
        title="Apply Bulk Shift Overrides"
        message={`Apply every row in "${file?.name ?? 'this file'}" as a shift override? Each row creates or replaces the override for that employee/date and notifies the employee immediately — this can't be bulk-undone.`}
        isOpen={confirmUploadOpen}
        onConfirm={handleUpload}
        onClose={() => setConfirmUploadOpen(false)}
        confirmLabel="Apply Overrides"
      />
    </div>
  );
}
