/**
 * Rating Scale — BRD §21 (configurable, never hard-coded) and §12.
 *
 * A goal set's final score is its weighted achievement % (capped by the
 * cycle, 0-120 by default), so each band is a range on that % scale:
 * e.g. A+ Outstanding 90-120, A Excellent 75-89.99 … D Poor 0-39.99.
 * HR Finalisation maps the score to the band it falls in, and HR may
 * override the band per employee there.
 */

'use client';

import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Button, ConfirmDialog, DataTable, FormModal, PageHeader, SectionCard, StatusBadge,
  type Column, type FieldDef,
} from '@/components/ui';

interface Band {
  id: number;
  code: string;
  label: string;
  grade: string;
  minScore: string;
  maxScore: string;
  sortOrder: number;
  guidelinePct: string | null;
  isActive: boolean;
  _count: { goalSets: number };
}

const fields: FieldDef[] = [
  { name: 'code', label: 'Code', type: 'text', required: true, placeholder: 'e.g. OUTSTANDING' },
  { name: 'grade', label: 'Grade', type: 'text', required: true, placeholder: 'e.g. A+' },
  { name: 'label', label: 'Label', type: 'text', required: true, placeholder: 'e.g. Outstanding' },
  { name: 'sortOrder', label: 'Display Order', type: 'number', defaultValue: 0, helpText: 'Lower numbers show first' },
  { name: 'minScore', label: 'Min Achievement %', type: 'number', required: true },
  { name: 'maxScore', label: 'Max Achievement %', type: 'number', required: true, helpText: 'Ranges of active bands must not overlap' },
  { name: 'guidelinePct', label: 'Distribution Guideline %', type: 'number', helpText: 'Optional — share of employees expected in this band, checked at calibration (warn only)' },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
];

/** The 5-band example from BRD §12, restated on the achievement % scale. */
const SUGGESTED = [
  { code: 'OUTSTANDING', grade: 'A+', label: 'Outstanding', minScore: 90, maxScore: 120, sortOrder: 1 },
  { code: 'EXCELLENT', grade: 'A', label: 'Excellent', minScore: 75, maxScore: 89.99, sortOrder: 2 },
  { code: 'GOOD', grade: 'B', label: 'Good', minScore: 60, maxScore: 74.99, sortOrder: 3 },
  { code: 'AVERAGE', grade: 'C', label: 'Needs Improvement', minScore: 40, maxScore: 59.99, sortOrder: 4 },
  { code: 'POOR', grade: 'D', label: 'Poor', minScore: 0, maxScore: 39.99, sortOrder: 5 },
];

export default function RatingScalesPage() {
  const [rows, setRows] = useState<Band[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [seeding, setSeeding] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/performance/rating-scales?all=1');
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Failed to load rating scale');
      setRows((await res.json()).data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void fetchData(); }, [fetchData]);

  const handleAdd = () => {
    setEditingId(null);
    setInitialValues({ isActive: true, sortOrder: rows.length + 1 });
    setModalOpen(true);
  };

  const handleEdit = (row: Band) => {
    setEditingId(row.id);
    setInitialValues({
      code: row.code,
      grade: row.grade,
      label: row.label,
      sortOrder: row.sortOrder,
      minScore: Number(row.minScore),
      maxScore: Number(row.maxScore),
      guidelinePct: row.guidelinePct != null ? Number(row.guidelinePct) : '',
      isActive: row.isActive,
    });
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const res = await fetch(editingId ? `/api/performance/rating-scales/${editingId}` : '/api/performance/rating-scales', {
      method: editingId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Save failed');
    setModalOpen(false);
    await fetchData();
  };

  const addSuggested = async () => {
    setSeeding(true);
    setError(null);
    const failures: string[] = [];
    for (const band of SUGGESTED) {
      const res = await fetch('/api/performance/rating-scales', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...band, isActive: true }),
      });
      if (!res.ok) failures.push(`${band.grade}: ${(await res.json().catch(() => ({}))).error ?? 'failed'}`);
    }
    setSeeding(false);
    if (failures.length) setError(failures.join(' · '));
    else setNotice('Added the suggested 5-band scale. Edit any band to match your policy.');
    await fetchData();
  };

  // IT-style soft bell curve. Matched to bands by order (best band first).
  const applyGuideline = async () => {
    const GUIDE = [10, 20, 40, 20, 10];
    const active = rows.filter((r) => r.isActive).sort((a, b) => Number(b.minScore) - Number(a.minScore));
    if (active.length !== GUIDE.length) {
      setError(`The 10/20/40/20/10 guideline needs exactly 5 active bands (you have ${active.length}). Set each band's guideline by editing it.`);
      return;
    }
    setSeeding(true);
    setError(null);
    for (let i = 0; i < active.length; i += 1) {
      const b = active[i];
      const res = await fetch(`/api/performance/rating-scales/${b.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: b.code, grade: b.grade, label: b.label, minScore: Number(b.minScore), maxScore: Number(b.maxScore), sortOrder: b.sortOrder, isActive: b.isActive, guidelinePct: GUIDE[i] }),
      });
      if (!res.ok) { setError((await res.json().catch(() => ({}))).error ?? 'Update failed'); break; }
    }
    setSeeding(false);
    setNotice('Distribution guideline 10 / 20 / 40 / 20 / 10 set, best band first. HR Finalisation now compares ratings against it.');
    await fetchData();
  };

  const columns: Column<Band>[] = [
    { key: 'grade', label: 'Grade', className: 'font-medium' },
    { key: 'label', label: 'Label' },
    { key: 'code', label: 'Code' },
    {
      key: 'range',
      label: 'Achievement % range',
      render: (r) => <span className="tabular-nums">{Number(r.minScore)} – {Number(r.maxScore)}</span>,
    },
    { key: 'guide', label: 'Guideline', render: (r) => (r.guidelinePct != null ? <span className="tabular-nums">{Number(r.guidelinePct)}%</span> : '—') },
    { key: 'used', label: 'Goal sets rated', render: (r) => <span className="tabular-nums">{r._count.goalSets}</span> },
    {
      key: 'isActive',
      label: 'Status',
      render: (r) => <StatusBadge tone={r.isActive ? 'success' : 'neutral'} dot>{r.isActive ? 'Active' : 'Inactive'}</StatusBadge>,
    },
  ];

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Performance" />
      <PageHeader
        eyebrow="Performance Masters"
        title="Rating Scale"
        description="Grade bands the final achievement % is mapped to at HR Finalisation. BRD §21."
        actions={
          <div className="flex flex-wrap gap-2">
            {!loading && rows.length === 0 && (
              <Button variant="secondary" disabled={seeding} onClick={() => void addSuggested()}>
                {seeding ? 'Adding…' : 'Add suggested 5 bands'}
              </Button>
            )}
            {rows.length > 0 && (
              <Button variant="secondary" disabled={seeding} onClick={() => void applyGuideline()}>Use 10/20/40/20/10 guideline</Button>
            )}
            <Button variant="primary" onClick={handleAdd}>+ Add Band</Button>
          </div>
        }
      />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      <SectionCard title="Bands" count={loading ? undefined : rows.length} flush>
        {error && <div className="p-3"><Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert></div>}
        <DataTable
          variant="card"
          columns={columns}
          data={rows}
          loading={loading}
          onEdit={handleEdit}
          onDelete={(row) => setDeleteId(row.id)}
          emptyMessage="No rating bands yet. Without them HR Finalisation cannot give a grade."
        />
      </SectionCard>
      <FormModal
        title={editingId ? 'Edit Band' : 'Add Band'}
        fields={fields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'}
        layout="two-column"
      />
      <ConfirmDialog
        isOpen={deleteId != null}
        title="Delete Band"
        message="This cannot be undone. A band already given to a goal set cannot be deleted — set it Inactive instead."
        onConfirm={async () => {
          if (deleteId != null) {
            const res = await fetch(`/api/performance/rating-scales/${deleteId}`, { method: 'DELETE' });
            if (!res.ok) setError((await res.json().catch(() => ({}))).error ?? 'Delete failed');
            else await fetchData();
          }
          setDeleteId(null);
        }}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
