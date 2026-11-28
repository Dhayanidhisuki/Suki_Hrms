'use client';

import { useState, useEffect } from 'react';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, PageHeader } from '@/components/ui';
import type { Column, FieldDef } from '@/components/ui';

interface Venue {
  id: number;
  name: string;
  capacity: number | null;
  location: string | null;
  equipment: string | null;
}

const fields: FieldDef[] = [
  { name: 'name', label: 'Venue Name', type: 'text', required: true },
  { name: 'capacity', label: 'Capacity', type: 'number', info: 'How many people the room seats, e.g. 30 for the plant training hall. For reference when you plan a session; the seat limit itself is set on each session. Leave empty if not known.' },
  { name: 'location', label: 'Location', type: 'text', info: 'Where to find the venue, e.g. Plant 2, first floor, near the canteen. Leave empty if the venue name already says it.' },
  { name: 'equipment', label: 'Equipment Available', type: 'textarea', info: 'What the room has, e.g. projector, whiteboard, demo machine, PPE samples. Helps trainers pick the right room.' },
];

export default function TrainingVenuesPage() {
  const [records, setRecords] = useState<Venue[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/training-venues?full=1');
        if (!res.ok) throw new Error('Failed to fetch');
        const json: Venue[] = await res.json();
        if (mounted) setRecords(json);
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err.message : 'Unknown error');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => { mounted = false; };
  }, [refresh]);

  const handleAdd = () => {
    setEditingId(null);
    setInitialValues({});
    setModalOpen(true);
  };

  const handleEdit = (row: Venue) => {
    setEditingId(row.id);
    setInitialValues({
      name: row.name,
      capacity: row.capacity ?? '',
      location: row.location ?? '',
      equipment: row.equipment ?? '',
    });
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const url = editingId ? `/api/training-venues/${editingId}` : '/api/training-venues';
    const method = editingId ? 'PUT' : 'POST';
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) });
    if (!res.ok) {
      const err = await res.json();
      throw saveError(err, 'Save failed');
    }
    setRefresh((n) => n + 1);
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/training-venues/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      setError(err.error ?? 'Delete failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const columns: Column<Venue>[] = [
    { key: 'name', label: 'Venue', sortable: true },
    { key: 'location', label: 'Location', render: (r) => r.location ?? '—' },
    { key: 'capacity', label: 'Capacity', render: (r) => r.capacity ?? '—' },
    { key: 'equipment', label: 'Equipment', render: (r) => r.equipment ?? '—' },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Masters · Learning"
        title="Training Venues"
        description="Rooms and places where classroom sessions are held. Pick a venue here when you schedule an in-person session; online-only sessions do not need one."
        actions={<Button variant="primary" onClick={handleAdd}>+ Add Venue</Button>}
      />

      <KPIGrid columns={2}>
        <KPICard label="Venues" value={records.length} tone="info" />
        <KPICard label="Total Capacity" value={records.reduce((s, r) => s + (r.capacity ?? 0), 0)} tone="success" />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <DataTable variant="card" clientPaging columns={columns} data={records} loading={loading} onEdit={handleEdit} onDelete={(row) => setDeleteId(row.id)}
        searchPlaceholder="Search venues..." emptyMessage="No venues yet. Add one with + Add Venue." />

      <FormModal
        title={editingId ? 'Edit Venue' : 'Add Venue'}
        fields={fields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'}
      />

      <ConfirmDialog
        title="Delete Venue"
        message="Are you sure you want to delete this venue?"
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
