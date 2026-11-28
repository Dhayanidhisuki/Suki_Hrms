'use client';

import { useState, useEffect } from 'react';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, PageHeader } from '@/components/ui';
import type { Column, FieldDef } from '@/components/ui';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';

interface Trainer {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  isExternal: boolean;
  vendor: string | null;
  commercialRate: string | number | null;
  contractDetails?: string | null;
}

const fields: FieldDef[] = [
  { name: 'name', label: 'Trainer Name', type: 'text', required: true },
  { name: 'email', label: 'Email', type: 'email' },
  { name: 'phone', label: 'Phone', type: 'text' },
  { name: 'isExternal', label: 'External Trainer', type: 'checkbox', info: 'Tick when the trainer comes from outside the company, e.g. a supplier engineer or consultant. Leave unticked for your own staff, such as a line supervisor who trains operators.' },
  { name: 'vendor', label: 'Vendor / Agency', type: 'text', info: 'The firm the external trainer comes from, e.g. the machine supplier or a safety training agency. Leave empty for internal trainers.' },
  { name: 'commercialRate', label: 'Commercial Rate', type: 'number', info: 'The agreed fee in rupees for this trainer, as per the contract (for example per day or per session). Kept for reference. Leave empty for internal trainers.' },
  { name: 'contractDetails', label: 'Contract Details', type: 'textarea', info: 'Short notes on the agreement, e.g. contract period, what the fee covers, travel paid or not. Leave empty if there is no contract.' },
];

const TRAINER_FILTERS: FilterDef<Trainer>[] = [
  { key: 'type', label: 'Types', get: (r) => (r.isExternal ? 'External' : 'Internal') },
  { key: 'vendor', label: 'Vendors', get: (r) => r.vendor, width: 'w-48' },
];

export default function TrainersPage() {
  const [records, setRecords] = useState<Trainer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const f = useTableFilters(records, TRAINER_FILTERS);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/trainers?full=1');
        if (!res.ok) throw new Error('Failed to fetch');
        const json: Trainer[] = await res.json();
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

  const handleEdit = (row: Trainer) => {
    setEditingId(row.id);
    setInitialValues({
      name: row.name,
      email: row.email ?? '',
      phone: row.phone ?? '',
      isExternal: row.isExternal,
      vendor: row.vendor ?? '',
      commercialRate: row.commercialRate != null ? Number(row.commercialRate) : '',
      // Loaded so an edit doesn't send it back empty and wipe it.
      contractDetails: row.contractDetails ?? '',
    });
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const url = editingId ? `/api/trainers/${editingId}` : '/api/trainers';
    const method = editingId ? 'PUT' : 'POST';
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) });
    if (!res.ok) {
      const err = await res.json();
      throw saveError(err, 'Save failed');
    }
    setRefresh((n) => n + 1);
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/trainers/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      setError(err.error ?? 'Delete failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const columns: Column<Trainer>[] = [
    { key: 'name', label: 'Trainer', sortable: true },
    { key: 'isExternal', label: 'Type', render: (r) => (r.isExternal ? 'External' : 'Internal') },
    { key: 'email', label: 'Email', render: (r) => r.email ?? '—' },
    { key: 'phone', label: 'Phone', render: (r) => r.phone ?? '—' },
    { key: 'vendor', label: 'Vendor', render: (r) => r.vendor ?? '—' },
    { key: 'commercialRate', label: 'Rate', render: (r) => (r.commercialRate != null ? `₹${Number(r.commercialRate).toLocaleString('en-IN')}` : '—') },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Masters · Learning"
        title="Trainers"
        description="Internal and external trainers, with vendor and commercial details. Trainers added here can be picked when you schedule a training."
        actions={
          <Button variant="primary" onClick={handleAdd}>
            + Add Trainer
          </Button>
        }
      />

      <KPIGrid columns={3}>
        <KPICard label="Trainers" value={records.length} tone="info" />
        <KPICard label="Internal" value={records.filter((r) => !r.isExternal).length} tone="success" />
        <KPICard label="External" value={records.filter((r) => r.isExternal).length} tone="warning" />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <DataTable variant="card" clientPaging columns={columns} data={f.filtered} loading={loading} filters={f.controls} onEdit={handleEdit} onDelete={(row) => setDeleteId(row.id)} />

      <FormModal
        title={editingId ? 'Edit Trainer' : 'Add Trainer'}
        fields={fields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'}
        layout="two-column"
      />

      <ConfirmDialog
        title="Delete Trainer"
        message="Are you sure you want to delete this trainer?"
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
