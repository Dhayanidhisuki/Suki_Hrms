/**
 * Bulk applicant upload, the same steps as Employees bulk upload: download the
 * template, upload it, see which rows pass, download the error rows to fix, or
 * import the good ones. All checks run on the server, so a row here passes exactly
 * the rules of adding one applicant by hand.
 */

'use client';

import { useState } from 'react';
import * as XLSX from 'xlsx';
import { Alert, Button, Checkbox, OverlayModal, StatusBadge, useToast } from '@/components/ui';
import FilePicker from '@/components/ui/FilePicker';
import { APPLICANT_COLUMNS, readApplicantRows, type RawApplicantRow } from '@/lib/recruitment/applicant-bulk';
import { hintStyle } from './formStyles';

interface RowResult { row: number; ok: boolean; errors: string[]; applicationNo?: string }
interface BulkReport { dryRun: boolean; total: number; ok: number; failed: number; created: number; results: RowResult[] }

export default function BulkUploadDialog({ open, onClose, onImported }: { open: boolean; onClose: () => void; onImported: () => void }) {
  const toast = useToast();
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<RawApplicantRow[]>([]);
  const [report, setReport] = useState<BulkReport | null>(null);
  const [sendEmail, setSendEmail] = useState(false);
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setFileName(null);
    setRows([]);
    setReport(null);
    setSendEmail(false);
  };
  const close = () => { reset(); onClose(); };

  const post = async (body: Record<string, unknown>): Promise<BulkReport> => {
    const res = await fetch('/api/recruitment/candidates/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? 'Upload failed');
    return json;
  };

  const pick = async (file: File | null) => {
    setReport(null);
    setRows([]);
    setFileName(file?.name ?? null);
    if (!file) return;
    setBusy(true);
    try {
      const parsed = readApplicantRows(await file.arrayBuffer());
      if (parsed.length === 0) throw new Error('The file has no applicant rows.');
      setRows(parsed);
      setReport(await post({ rows: parsed, dryRun: true }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not read this file. Use the template.');
      setFileName(null);
    } finally {
      setBusy(false);
    }
  };

  const importRows = async () => {
    setBusy(true);
    try {
      const done = await post({ rows, dryRun: false, sendEmail });
      setReport(done);
      if (done.created > 0) {
        toast.success(`${done.created} applicant${done.created === 1 ? '' : 's'} added`);
        onImported();
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  };

  const downloadErrors = () => {
    if (!report) return;
    const bad = new Map(report.results.filter((r) => !r.ok).map((r) => [r.row, r.errors.join('; ')]));
    const headers = APPLICANT_COLUMNS.map((c) => c.header);
    const data = rows
      .filter((r) => bad.has(Number(r.__row)))
      .map((r) => [...headers.map((h) => String(r[h] ?? '')), bad.get(Number(r.__row)) ?? '']);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[...headers, 'Problem'], ...data]), 'Applicants');
    XLSX.writeFile(wb, 'applicant-bulk-upload-errors.xlsx');
  };

  const failed = report?.results.filter((r) => !r.ok) ?? [];
  const imported = report && !report.dryRun;

  return (
    <OverlayModal
      open={open}
      title="Bulk Upload Applicants"
      subtitle="Add many applicants at once from an Excel file."
      onClose={close}
      size="lg"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" onClick={() => { window.location.href = '/api/recruitment/candidates/bulk'; }} className="text-sm font-medium hover:underline" style={{ color: 'var(--primary)' }}>Download template</button>
          <div className="flex gap-2">
            {imported ? (
              <Button variant="primary" onClick={close}>Done</Button>
            ) : (
              <>
                <Button variant="secondary" onClick={close}>Cancel</Button>
                <Button variant="primary" onClick={() => void importRows()} loading={busy} disabled={!report || report.ok === 0}>
                  {report && report.ok > 0 ? `Import ${report.ok} applicant${report.ok === 1 ? '' : 's'}` : 'Import'}
                </Button>
              </>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {!imported && (
          <>
            <ol className="list-decimal space-y-1 pl-5 text-sm" style={hintStyle}>
              <li>Download the template and fill one person per row.</li>
              <li>Upload it here. Nothing is saved yet: every row is checked first.</li>
              <li>Import the rows that pass. Download the rest to fix and upload again.</li>
            </ol>
            <FilePicker accept=".xlsx,.xls" fileName={fileName} hint="Excel file (.xlsx), up to 1000 applicants" onChange={(f) => void pick(f)} />
          </>
        )}

        {busy && !report && <p className="text-sm" style={hintStyle}>Checking the file…</p>}

        {report && (
          <div className="flex flex-wrap items-center gap-2 text-sm" style={{ color: 'var(--text-primary)' }}>
            {imported ? (
              <StatusBadge tone="success" dot>{report.created} added</StatusBadge>
            ) : (
              <StatusBadge tone={report.ok > 0 ? 'success' : 'neutral'} dot>{report.ok} ready to import</StatusBadge>
            )}
            {report.failed > 0 && <StatusBadge tone="danger" dot>{report.failed} with problems</StatusBadge>}
            {failed.length > 0 && (
              <button type="button" onClick={downloadErrors} className="text-sm font-medium hover:underline" style={{ color: 'var(--primary)' }}>
                Download rows with problems
              </button>
            )}
          </div>
        )}

        {report && failed.length > 0 && (
          <div className="max-h-60 overflow-y-auto rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
            <table className="w-full text-sm">
              <thead>
                <tr style={{ color: 'var(--text-muted)' }}>
                  <th className="w-16 px-3 py-2 text-left font-medium">Row</th>
                  <th className="px-3 py-2 text-left font-medium">Problem</th>
                </tr>
              </thead>
              <tbody>
                {failed.map((r) => (
                  <tr key={r.row} className="border-t" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                    <td className="px-3 py-2 align-top">{r.row}</td>
                    <td className="px-3 py-2">{r.errors.join('; ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {report?.dryRun && report.ok > 0 && (
          <Checkbox checked={sendEmail} onChange={setSendEmail} label="Email each new applicant the “Application Received” message" />
        )}
        {imported && report.failed > 0 && <Alert tone="warning">Rows with problems were not added. Fix them and upload again.</Alert>}
      </div>
    </OverlayModal>
  );
}
