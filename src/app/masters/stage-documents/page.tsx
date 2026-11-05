/**
 * Masters > Recruitment > Stage-wise Documents — choose which documents are required
 * before the offer letter and which before the joining letter, and who each applies to.
 * A document left at "Not required" can still be uploaded but holds nothing up.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, DataTable, PageHeader, StatusBadge, useToast, type Column } from '@/components/ui';
import { useMastersPermissions } from '@/hooks/useMastersPermissions';

interface DocRow {
  id: number;
  documentCode: string;
  documentName: string;
  category: string;
  mandatory: boolean;
  requiredStage: string | null;
  applicableTo: string | null;
}

type Choice = { stage: string; who: string };

const STAGES = [
  { value: 'NONE', label: 'Not required' },
  { value: 'BEFORE_OFFER', label: 'Before Offer Letter' },
  { value: 'BEFORE_JOINING', label: 'Before Joining Letter' },
];
const WHO = [
  { value: 'ALL', label: 'Everyone' },
  { value: 'Fresher', label: 'Freshers only' },
  { value: 'Experienced', label: 'Experienced only' },
];

/** Mandatory with no stage set means Before Offer, which is how they have always worked. */
const choiceOf = (d: DocRow): Choice => ({
  stage: d.mandatory ? d.requiredStage ?? 'BEFORE_OFFER' : 'NONE',
  who: d.applicableTo ?? 'ALL',
});

const selectClass = 'w-full rounded-lg border px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]';
const selectStyle = { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' } as const;

export default function StageDocumentsPage() {
  const toast = useToast();
  const { masters } = useMastersPermissions();
  const canEditDefinition = masters?.definition === true;
  const [rows, setRows] = useState<DocRow[]>([]);
  const [changes, setChanges] = useState<Record<number, Choice>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/masters/document-types/stages');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not load documents');
      setRows(json.data ?? []);
      setChanges({});
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not load documents');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { void load(); }, [load]);

  const current = useCallback((d: DocRow) => changes[d.id] ?? choiceOf(d), [changes]);

  const setChoice = (d: DocRow, patch: Partial<Choice>) => {
    const next = { ...current(d), ...patch };
    const original = choiceOf(d);
    setChanges((c) => {
      const copy = { ...c };
      if (next.stage === original.stage && next.who === original.who) delete copy[d.id];
      else copy[d.id] = next;
      return copy;
    });
  };

  const counts = useMemo(() => {
    const out = { BEFORE_OFFER: 0, BEFORE_JOINING: 0 };
    for (const d of rows) {
      const s = current(d).stage;
      if (s === 'BEFORE_OFFER' || s === 'BEFORE_JOINING') out[s] += 1;
    }
    return out;
  }, [rows, current]);

  const dirty = Object.keys(changes).length;

  const save = async () => {
    setSaving(true);
    try {
      const items = Object.entries(changes).map(([id, c]) => ({
        id: Number(id),
        requiredStage: c.stage === 'NONE' ? null : c.stage,
        applicableTo: c.who === 'ALL' ? null : c.who,
      }));
      const res = await fetch('/api/masters/document-types/stages', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not save');
      toast.success(json.message ?? 'Saved');
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  const columns: Column<DocRow>[] = [
    { key: 'documentCode', label: 'Code', className: 'font-medium whitespace-nowrap' },
    { key: 'documentName', label: 'Document' },
    { key: 'category', label: 'Category' },
    {
      key: 'stage',
      label: 'Required',
      render: (d) => (
        <select aria-label={`When ${d.documentName} is required`} className={selectClass} style={selectStyle} disabled={!canEditDefinition} value={current(d).stage} onChange={(e) => setChoice(d, { stage: e.target.value })}>
          {STAGES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
      ),
    },
    {
      key: 'who',
      label: 'Applies To',
      render: (d) => (
        <select aria-label={`Who ${d.documentName} applies to`} className={selectClass} style={selectStyle} disabled={!canEditDefinition} value={current(d).who} onChange={(e) => setChoice(d, { who: e.target.value })}>
          {WHO.map((w) => <option key={w.value} value={w.value}>{w.label}</option>)}
        </select>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Stage-wise Documents"
        description="Choose which documents must be verified before the offer letter, and which after the offer but before the joining letter."
        actions={canEditDefinition ? <Button variant="primary" onClick={() => void save()} loading={saving} disabled={dirty === 0}>{dirty > 0 ? `Save ${dirty} change${dirty === 1 ? '' : 's'}` : 'Save'}</Button> : undefined}
      />

      <div className="flex flex-wrap gap-2 text-sm">
        <StatusBadge tone="info" dot>Before Offer Letter: {counts.BEFORE_OFFER}</StatusBadge>
        <StatusBadge tone="accent" dot>Before Joining Letter: {counts.BEFORE_JOINING}</StatusBadge>
      </div>

      <Alert tone="info">
        Propose Selection waits for the Before Offer Letter documents. Issue Joining Letter waits for the Before Joining Letter documents. New document types are added under Document Types.
      </Alert>

      <DataTable columns={columns} data={rows} loading={loading} emptyMessage="No active document types. Add them under Document Types." />
    </div>
  );
}
