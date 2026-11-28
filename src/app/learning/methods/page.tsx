'use client';

import { useState, useEffect } from 'react';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, PageHeader, StatusBadge, StatusFilterTabs } from '@/components/ui';
import type { Column, FieldDef } from '@/components/ui';
import { codeField, AUTO_CODE_HELP } from '@/components/ui/codeField';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';

// §9: Training Method master — delivery/mode classification.
interface Method { id: number; code: string | null; name: string; delivery: string | null; mode: string | null; description: string | null; isActive: boolean; }

// Edit keeps the plain, editable code field; Add uses the shared one (blank =
// next MTD### in sequence).
const editCodeField: FieldDef = { name: 'code', label: 'Method Code', type: 'text', placeholder: 'e.g. CLS, E-LRN' };
const addCodeField: FieldDef = codeField({ label: 'Method Code', helpText: `e.g. CLS, E-LRN. ${AUTO_CODE_HELP}` });

const fields: FieldDef[] = [
  { name: 'name', label: 'Method Name', type: 'text', required: true },
  { name: 'delivery', label: 'Delivery', info: 'Who runs it: Internal for your own trainers, External for an outside provider. Leave empty if it can be either.', type: 'select', options: ['INTERNAL', 'EXTERNAL'].map((v) => ({ label: v, value: v })) },
  { name: 'mode', label: 'Mode', info: 'How people attend. Online hides the venue on a session, Offline hides the meeting link, Blended shows both. Leave empty to show both.', type: 'select', options: ['ONLINE', 'OFFLINE', 'BLENDED'].map((v) => ({ label: v, value: v })) },
  { name: 'description', label: 'Description', type: 'textarea' },
];

// Active / Inactive on `isActive`, filtered client-side with counts (replaces
// DataTable's built-in native select).
const ACTIVE_STATUSES = ['ACTIVE', 'INACTIVE'];
const ACTIVE_TONES = { inactive: 'neutral' } as const;
const getMethodStatus = (r: Method) => (r.isActive ? 'ACTIVE' : 'INACTIVE');

const METHOD_FILTERS: FilterDef<Method>[] = [
  { key: 'delivery', label: 'Deliveries', get: (r) => r.delivery },
  { key: 'mode', label: 'Modes', get: (r) => r.mode },
];

export default function MethodsPage() {
  const [records, setRecords] = useState<Method[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const tabs = useStatusTabs(records, getMethodStatus, { statuses: ACTIVE_STATUSES, tones: ACTIVE_TONES });
  const f = useTableFilters(tabs.filtered, METHOD_FILTERS);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/training-methods');
        if (!res.ok) throw new Error('Failed to fetch');
        const json = await res.json();
        if (mounted) setRecords(Array.isArray(json) ? json : json.data ?? []);
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err.message : 'Unknown error');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => { mounted = false; };
  }, [refresh]);

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const url = editingId ? `/api/training-methods/${editingId}` : '/api/training-methods';
    const res = await fetch(url, { method: editingId ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) });
    if (!res.ok) throw saveError(await res.json().catch(() => null), 'Save failed');
    setRefresh((n) => n + 1);
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/training-methods/${id}`, { method: 'DELETE' });
    if (!res.ok) { setError((await res.json()).error ?? 'Delete failed'); return; }
    setRefresh((n) => n + 1);
  };

  const columns: Column<Method>[] = [
    { key: 'code', label: 'Code', render: (r) => r.code ?? '—' },
    { key: 'name', label: 'Method', sortable: true },
    { key: 'delivery', label: 'Delivery', render: (r) => r.delivery ?? '—' },
    { key: 'mode', label: 'Mode', render: (r) => r.mode ?? '—' },
    { key: 'isActive', label: 'Active', render: (r) => <StatusBadge tone={r.isActive ? 'success' : 'neutral'}>{r.isActive ? 'Yes' : 'No'}</StatusBadge> },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Masters · Learning"
        title="Training Methods"
        description="Delivery and mode classification for training programs. Methods added here appear in the Method list when you schedule a session."
        actions={
          <Button variant="primary" onClick={() => { setEditingId(null); setInitialValues({}); setModalOpen(true); }}>
            + Add Method
          </Button>
        }
      />

      <KPIGrid columns={3}>
        <KPICard label="Methods" value={records.length} tone="info" />
        <KPICard label="Internal" value={records.filter((r) => r.delivery === 'INTERNAL').length} tone="info" />
        <KPICard label="Online" value={records.filter((r) => r.mode === 'ONLINE').length} tone="success" />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <StatusFilterTabs tabs={tabs} />
      <DataTable variant="card" clientPaging columns={columns} data={f.filtered} loading={loading} filters={f.controls} emptyMessage={tabs.value ? `No ${tabs.value} methods.` : 'No methods found.'} onEdit={(row) => {
        setEditingId(row.id);
        setInitialValues({ code: row.code ?? '', name: row.name, delivery: row.delivery ?? '', mode: row.mode ?? '', description: row.description ?? '' });
        setModalOpen(true);
      }} onDelete={(row) => setDeleteId(row.id)} />

      <FormModal
        title={editingId ? 'Edit Method' : 'Add Method'}
        fields={[editingId ? editCodeField : addCodeField, ...fields]}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'}
        layout="two-column"
      />

      <ConfirmDialog
        title="Delete Method"
        message="Are you sure?"
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
