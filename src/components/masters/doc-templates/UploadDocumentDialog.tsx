/**
 * Upload document: a Word (.docx) or PDF letter is read into editable
 * sections; the admin sees what was found (sections, placeholders matched to
 * HRMS data, a salary table, letterhead lines left out) and opens it in the
 * editor as a draft. Nothing goes live until it is published.
 */

'use client';

import { useState } from 'react';
import { AlertTriangle, CheckCircle2, FileText } from 'lucide-react';
import { Alert, Button, OverlayModal, StatusBadge } from '@/components/ui';
import FilePicker from '@/components/ui/FilePicker';
import type { LetterContent } from '@/lib/doc-templates/content';

type Report = {
  content: LetterContent;
  sections: number;
  placeholders: { name: string; source: string | null }[];
  salaryTable: boolean;
  skippedLines: number;
  warnings: string[];
  fileName: string;
};

export default function UploadDocumentDialog({ open, docType, label, onClose, onImported }: {
  open: boolean;
  docType: string;
  label: string;
  onClose: () => void;
  onImported: (content: LetterContent, fileName: string) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<Report | null>(null);

  const close = () => {
    setFile(null);
    setReport(null);
    setError(null);
    onClose();
  };

  const read = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.set('file', file);
      const res = await fetch(`/api/masters/document-templates/${docType}/import`, { method: 'POST', body });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) return setError(j.error ?? 'The file could not be read');
      setReport(j as Report);
    } finally {
      setBusy(false);
    }
  };

  const matched = report?.placeholders.filter((p) => p.source) ?? [];
  const unmatched = report?.placeholders.filter((p) => !p.source) ?? [];
  const step = report ? 3 : file ? 2 : 1;

  return (
    <OverlayModal open={open} onClose={close} title={`Upload document — ${label}`} subtitle="Word (.docx) keeps formatting best; a PDF’s text is read line by line." size="lg">
      <div className="space-y-4">
        <div className="flex flex-wrap gap-1.5 text-xs">
          {['Choose file', 'Read it', 'Review', 'Edit and publish'].map((s, i) => (
            <span
              key={s}
              className="rounded-full px-2.5 py-0.5 font-medium"
              style={i + 1 < step ? { background: 'var(--color-success-light, #e7f6ec)', color: 'var(--color-success)' } : i + 1 === step ? { background: 'var(--primary-light, #e8f3ff)', color: 'var(--primary)' } : { background: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
            >
              {i + 1}. {s}
            </span>
          ))}
        </div>

        {!report && (
          <>
            <FilePicker
              accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              fileName={file?.name ?? null}
              hint="Word (.docx) or PDF, up to 10 MB. Keep {{Placeholders}} like {{Employee Name}} in the text — they are matched to HRMS data."
              onChange={(f) => { setFile(f); setError(null); }}
            />
            {error && <Alert tone="danger">{error}</Alert>}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={close}>Cancel</Button>
              <Button variant="primary" disabled={!file || busy} onClick={() => void read()}>{busy ? 'Reading…' : 'Read document'}</Button>
            </div>
          </>
        )}

        {report && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>File</div>
                <div className="flex items-center gap-1.5 text-sm" style={{ color: 'var(--text-primary)' }}><FileText className="h-4 w-4" />{report.fileName}</div>
              </div>
              <div className="rounded-lg border px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Opens as</div>
                <div className="text-sm" style={{ color: 'var(--text-primary)' }}>{label} — new draft</div>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>The published version keeps printing until you publish</div>
              </div>
            </div>
            <div className="divide-y rounded-lg border text-sm" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
              <Row label="Title" value={report.content.title || '—'} />
              <Row label="Sections" value={`${report.sections}: ${report.content.sections.map((s) => s.heading).join(', ')}`} />
              <Row label="Placeholders matched" value={`${matched.length} of ${report.placeholders.length}`} tone={unmatched.length ? undefined : 'ok'} />
              {unmatched.length > 0 && (
                <Row
                  label="Not matched"
                  value={<span className="flex flex-wrap justify-end gap-1">{unmatched.map((p) => <StatusBadge key={p.name} tone="warning" size="xs">{`{{${p.name}}}`}</StatusBadge>)}</span>}
                  tone="warn"
                />
              )}
              <Row label="Salary table" value={report.salaryTable ? 'Becomes the locked salary block' : 'None found'} />
              {report.skippedLines > 0 && <Row label="Letterhead and footer" value={`${report.skippedLines} line(s) left out`} />}
            </div>
            {unmatched.length > 0 && (
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Rename unmatched placeholders in the editor using the Placeholder menu, or they print empty.
              </p>
            )}
            {report.warnings.map((w) => <Alert key={w} tone="warning">{w}</Alert>)}
            <div className="flex items-center justify-between">
              <Button variant="ghost" onClick={() => { setReport(null); }}>Back</Button>
              <Button variant="primary" onClick={() => { onImported(report.content, report.fileName); close(); }}>Open in editor</Button>
            </div>
          </>
        )}
      </div>
    </OverlayModal>
  );
}

function Row({ label, value, tone }: { label: string; value: React.ReactNode; tone?: 'ok' | 'warn' }) {
  return (
    <div className="flex items-start justify-between gap-3 px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
      <span className="flex items-center gap-1.5" style={{ color: 'var(--text-secondary, var(--text-primary))' }}>
        {tone === 'ok' && <CheckCircle2 className="h-3.5 w-3.5" style={{ color: 'var(--color-success)' }} />}
        {tone === 'warn' && <AlertTriangle className="h-3.5 w-3.5" style={{ color: 'var(--color-warning)' }} />}
        {label}
      </span>
      <span className="text-right">{value}</span>
    </div>
  );
}
