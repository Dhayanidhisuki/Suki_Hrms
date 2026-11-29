/**
 * Question sheet upload (Online Learning BRD FR-3, FR-4): pick a group, add to
 * or replace its questions, upload the sheet. A sheet with mistakes is listed
 * row by row and nothing is saved until it is fixed.
 */

'use client';

import { useState, type ReactNode } from 'react';
import { CircleAlert, Download, FileSpreadsheet, FolderInput, RefreshCw, Upload } from 'lucide-react';
import { Alert, Button, OverlayModal, SearchableSelect } from '@/components/ui';

interface Props {
  open: boolean;
  onClose: () => void;
  groups: Array<{ id: number; name: string }>;
  initialGroupId?: number | null;
  /** Offer "+ New group" with this name filled in (course builder: the lesson's title). */
  newGroupName?: string;
  onUploaded: (groupId: number) => void;
}

const fileSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`);

function Caption({ children }: { children: ReactNode }) {
  return <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>{children}</span>;
}

export default function QuestionSheetUpload({ open, onClose, groups, initialGroupId, newGroupName, onUploaded }: Props) {
  // -1 = make a new group first (named below).
  const [groupId, setGroupId] = useState<number | ''>(initialGroupId ?? (newGroupName != null ? -1 : ''));
  const [newName, setNewName] = useState(newGroupName ?? '');
  const [mode, setMode] = useState<'APPEND' | 'REPLACE'>('APPEND');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Array<{ row: number; message: string }>>([]);
  const [done, setDone] = useState<string | null>(null);

  const reset = () => { setFile(null); setError(null); setRowErrors([]); setDone(null); };
  const close = () => { reset(); onClose(); };

  const upload = async () => {
    if (!groupId || !file || (groupId === -1 && !newName.trim())) return;
    setBusy(true);
    setError(null);
    setRowErrors([]);
    setDone(null);
    try {
      let target = groupId;
      if (target === -1) {
        const g = await fetch('/api/question-bank-groups', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: newName.trim() }) });
        const gb = await g.json().catch(() => ({}));
        if (!g.ok) { setError(gb.error ?? 'Could not create the group'); return; }
        target = gb.id;
        setGroupId(gb.id);
      }
      const fd = new FormData();
      fd.append('file', file);
      fd.append('mode', mode);
      const res = await fetch(`/api/question-bank-groups/${target}/upload`, { method: 'POST', body: fd });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? 'Upload failed');
        setRowErrors(Array.isArray(body.errors) ? body.errors : []);
        return;
      }
      setDone(`${body.created} question${body.created === 1 ? '' : 's'} added${body.retired ? `, ${body.retired} earlier question${body.retired === 1 ? '' : 's'} retired` : ''}.`);
      setFile(null);
      onUploaded(Number(target));
    } finally {
      setBusy(false);
    }
  };

  const hasRowErrors = rowErrors.length > 0;
  const fileInput = (
    <input type="file" accept=".xlsx,.xls,.csv" className="sr-only"
      // Cleared on open so picking the same (corrected) file again still counts as a change.
      onClick={(e) => { e.currentTarget.value = ''; }}
      onChange={(e) => { reset(); setFile(e.target.files?.[0] ?? null); }} />
  );

  return (
    <OverlayModal
      open={open}
      onClose={close}
      title="Upload questions"
      subtitle="One sheet per lesson test or final test. Nothing is saved while any row has a mistake."
      size="lg"
      headerAction={
        <Button size="xs" variant="ghost" onClick={() => { window.open('/api/question-bank-groups/template', '_blank', 'noopener'); }}>
          <Download className="h-3.5 w-3.5" /> Template
        </Button>
      }
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {hasRowErrors ? 'Fix the rows in the sheet, then upload it again.' : '.xlsx or .csv · use the template columns'}
          </span>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={close}>Close</Button>
            <Button variant="primary" disabled={!groupId || !file || busy || (groupId === -1 && !newName.trim())} onClick={() => void upload()}>
              {hasRowErrors ? <RefreshCw className="h-4 w-4" /> : <Upload className="h-4 w-4" />}
              {busy ? 'Checking…' : hasRowErrors ? 'Upload corrected sheet' : 'Upload'}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4 pb-2">
        {/* Target group */}
        <div className="rounded-xl p-4" style={{ backgroundColor: 'var(--bg-subtle)' }}>
          <label className="block">
            <Caption>Question group</Caption>
            <SearchableSelect value={groupId} options={[{ label: '+ New group', value: -1 }, ...groups.map((g) => ({ label: g.name, value: g.id }))]} onChange={(v) => setGroupId(v === '' ? '' : Number(v))} placeholder="Choose the group (e.g. Fire safety – lesson 1)" />
          </label>
          {groupId === -1 && (
            <label className="mt-3 block">
              <Caption>New group name</Caption>
              <input className="form-control" value={newName} maxLength={200} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. React Fundamentals – Lesson 1" />
            </label>
          )}
        </div>

        {/* Sheet */}
        <div>
          <Caption>Sheet (.xlsx or .csv)</Caption>
          {file ? (
            <div className="flex items-center gap-3 rounded-xl border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)' }}>
                <FileSpreadsheet className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{file.name}</p>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{fileSize(file.size)}</p>
              </div>
              <label className="shrink-0 cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors hover:bg-[var(--bg-hover)] focus-within:ring-2 focus-within:ring-[var(--primary)]" style={{ color: 'var(--primary)' }}>
                Change file
                {fileInput}
              </label>
            </div>
          ) : (
            <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed px-4 py-6 text-center transition-colors hover:bg-[var(--bg-hover)] focus-within:ring-2 focus-within:ring-[var(--primary)]"
              style={{ borderColor: 'var(--border-strong)' }}>
              <FolderInput className="h-6 w-6" style={{ color: 'var(--primary)' }} />
              <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Choose the question sheet</span>
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Download the template above if you don&apos;t have one.</span>
              {fileInput}
            </label>
          )}
        </div>

        {done && <Alert tone="success">{done}</Alert>}

        {error && hasRowErrors ? (
          <div className="space-y-3">
            <div className="flex gap-3 rounded-xl border p-4" style={{ borderColor: 'var(--color-danger)', backgroundColor: 'var(--color-danger-bg)' }} role="alert">
              <CircleAlert className="mt-0.5 h-5 w-5 shrink-0" style={{ color: 'var(--color-danger)' }} />
              <div className="min-w-0 text-sm" style={{ color: 'var(--color-danger-text)' }}>
                <p className="font-semibold">Nothing saved — fix {rowErrors.length} row{rowErrors.length === 1 ? '' : 's'} and upload again</p>
                <p className="mt-0.5 text-xs">{error}</p>
              </div>
            </div>
            <div>
              <p className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                Rows to fix
                <span className="rounded-full px-1.5 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger-text)' }}>{rowErrors.length}</span>
              </p>
              <ul className="max-h-72 space-y-1.5 overflow-auto pr-1">
                {rowErrors.map((e, i) => (
                  <li key={i} className="flex items-start gap-3 rounded-lg border px-3 py-2" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                    <span className="shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums" style={{ backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger-text)', boxShadow: 'inset 0 0 0 1px var(--color-danger)' }}>
                      Row {e.row}
                    </span>
                    <span className="min-w-0 text-sm" style={{ color: 'var(--text-primary)' }}>{e.message}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : error ? (
          <Alert tone="danger">{error}</Alert>
        ) : null}

        {/* Add to / replace */}
        <div className="rounded-xl p-4" style={{ backgroundColor: 'var(--bg-subtle)' }}>
          <Caption>What to do with the group&apos;s questions</Caption>
          <div role="radiogroup" className="grid gap-3 sm:grid-cols-2">
            {([
              { value: 'APPEND', title: 'Add to the group', hint: 'The sheet\'s questions are added to the ones already there.' },
              { value: 'REPLACE', title: 'Replace the group\'s questions', hint: 'The questions now in the group are retired and the sheet takes their place.' },
            ] as const).map((o) => {
              const on = mode === o.value;
              return (
                <label key={o.value} className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors"
                  style={{ borderColor: on ? 'var(--primary)' : 'var(--border-main)', backgroundColor: on ? 'var(--primary-light)' : 'var(--bg-card)' }}>
                  <input type="radio" className="mt-0.5" style={{ accentColor: 'var(--primary)' }} checked={on} onChange={() => setMode(o.value)} />
                  <span>
                    <span className="block text-sm font-semibold" style={{ color: on ? 'var(--primary)' : 'var(--text-primary)' }}>{o.title}</span>
                    <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>{o.hint}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      </div>
    </OverlayModal>
  );
}
