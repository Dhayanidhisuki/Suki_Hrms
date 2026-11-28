/**
 * Question sheet upload (Online Learning BRD FR-3, FR-4): pick a group, add to
 * or replace its questions, upload the sheet. A sheet with mistakes is listed
 * row by row and nothing is saved until it is fixed.
 */

'use client';

import { useState } from 'react';
import { Download, Upload } from 'lucide-react';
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
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={close}>Close</Button>
          <Button variant="primary" disabled={!groupId || !file || busy || (groupId === -1 && !newName.trim())} onClick={() => void upload()}>
            <Upload className="h-4 w-4" /> {busy ? 'Checking…' : 'Upload'}
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <label className="block text-xs">
          <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Question group</span>
          <SearchableSelect value={groupId} options={[{ label: '+ New group', value: -1 }, ...groups.map((g) => ({ label: g.name, value: g.id }))]} onChange={(v) => setGroupId(v === '' ? '' : Number(v))} placeholder="Choose the group (e.g. Fire safety – lesson 1)" />
        </label>
        {groupId === -1 && (
          <label className="block text-xs">
            <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>New group name</span>
            <input className="form-control" value={newName} maxLength={200} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. React Fundamentals – Lesson 1" />
          </label>
        )}
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex cursor-pointer items-center gap-2"><input type="radio" checked={mode === 'APPEND'} onChange={() => setMode('APPEND')} /> Add to the group</label>
          <label className="flex cursor-pointer items-center gap-2"><input type="radio" checked={mode === 'REPLACE'} onChange={() => setMode('REPLACE')} /> Replace the group&apos;s questions</label>
        </div>
        <label className="block text-xs">
          <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Sheet (.xlsx or .csv)</span>
          <input type="file" accept=".xlsx,.xls,.csv" className="form-control" onChange={(e) => { reset(); setFile(e.target.files?.[0] ?? null); }} />
        </label>
        {done && <Alert tone="success">{done}</Alert>}
        {error && <Alert tone="danger">{error}</Alert>}
        {rowErrors.length > 0 && (
          <div className="max-h-72 overflow-auto rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
            <table className="w-full text-sm">
              <thead>
                <tr style={{ backgroundColor: 'var(--bg-subtle)' }}>
                  <th className="w-16 px-3 py-2 text-left text-xs font-semibold">Row</th>
                  <th className="px-3 py-2 text-left text-xs font-semibold">What to fix</th>
                </tr>
              </thead>
              <tbody>
                {rowErrors.map((e, i) => (
                  <tr key={i} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                    <td className="px-3 py-1.5 tabular-nums">{e.row}</td>
                    <td className="px-3 py-1.5" style={{ color: 'var(--color-danger)' }}>{e.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </OverlayModal>
  );
}
