'use client';

import { useState, useEffect, useMemo } from 'react';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, PageHeader, StatusBadge, StatusFilterTabs } from '@/components/ui';
import type { BadgeTone, Column, FieldDef } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';

interface Resource { id: number; name: string; resourceType: string | null; quantity: number; status: string; venueId: number | null; serialNumber: string | null; }

const fields: FieldDef[] = [
  { name: 'name', label: 'Resource Name', type: 'text', required: true, placeholder: 'e.g. Epson Projector 1' },
  { name: 'resourceType', label: 'Type', type: 'select', info: 'What kind of item this is. Pick Other if none fits.', options: [{ label: 'Projector', value: 'PROJECTOR' }, { label: 'Laptop', value: 'LAPTOP' }, { label: 'Camera', value: 'CAMERA' }, { label: 'Microphone', value: 'MIC' }, { label: 'Machine', value: 'MACHINE' }, { label: 'Lab Equipment', value: 'LAB' },{ label: 'Software License', value: 'SOFTWARE' }, { label: 'Other', value: 'OTHER' }] },
  { name: 'venueId', label: 'Venue', type: 'select', typeToSearch: true, placeholder: 'Optional',
    info: 'The training room where this item is kept. Leave empty if it moves around or is not tied to a room.' },
  { name: 'serialNumber', label: 'Serial / License No.', type: 'text',
    info: 'The serial number on the item, or the licence key for software. Helps tell two same items apart. Leave empty if none.' },
  { name: 'quantity', label: 'Quantity', type: 'number', defaultValue: 1,
    info: 'How many of this item you have. Example: 5 for five laptops of the same model.' },
  { name: 'status', label: 'Status', type: 'select', info: 'Available can be booked for a session. Maintenance or Retired items cannot be booked.', options: [{ label: 'Available', value: 'AVAILABLE' }, { label: 'Booked', value: 'BOOKED' }, { label: 'Maintenance', value: 'MAINTENANCE' }, { label: 'Retired', value: 'RETIRED' }] },
  { name: 'notes', label: 'Notes', type: 'textarea' },
];

const STATUS_TONE: Record<string, BadgeTone> = {
  AVAILABLE: 'success',
  BOOKED: 'warning',
  MAINTENANCE: 'info',
  RETIRED: 'neutral',
};

const RESOURCE_STATUSES = ['AVAILABLE', 'BOOKED', 'MAINTENANCE', 'RETIRED'];
const RESOURCE_TONES = { maintenance: 'warning', retired: 'neutral' } as const;
const getResourceStatus = (r: Resource) => r.status;

const RESOURCE_FILTERS: FilterDef<Resource>[] = [
  { key: 'type', label: 'Types', get: (r) => r.resourceType },
];

export default function ResourcesPage() {
  const [records, setRecords] = useState<Resource[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const [venues, setVenues] = useState<{ value: number; label: string }[]>([]);
  const venueText = (id: number | null) => (id == null ? '' : venues.find((v) => v.value === id)?.label ?? `#${id}`);
  const formFields: FieldDef[] = useMemo(() => fields.map((fd) => (fd.name === 'venueId' ? { ...fd, options: venues } : fd)), [venues]);

  useEffect(() => {
    fetch('/api/training-venues?limit=500')
      .then((r) => (r.ok ? r.json() : []))
      .then((list: { id: number; name: string }[]) => setVenues(Array.isArray(list) ? list.map((v) => ({ value: v.id, label: v.name })) : []))
      .catch(() => setVenues([]));
  }, []);

  const tabs = useStatusTabs(records, getResourceStatus, { statuses: RESOURCE_STATUSES, tones: RESOURCE_TONES });
  const f = useTableFilters(tabs.filtered, RESOURCE_FILTERS);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/training-resources');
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
    const url = editingId ? `/api/training-resources/${editingId}` : '/api/training-resources';
    const res = await fetch(url, { method: editingId ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) });
    if (!res.ok) throw saveError(await res.json().catch(() => null), 'Save failed');
    setRefresh((n) => n + 1);
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/training-resources/${id}`, { method: 'DELETE' });
    if (!res.ok) { setError((await res.json()).error ?? 'Delete failed'); return; }
    setRefresh((n) => n + 1);
  };

  const columns: Column<Resource>[] = [
    { key: 'name', label: 'Resource', sortable: true },
    { key: 'resourceType', label: 'Type', render: (r) => r.resourceType ?? '—' },
    { key: 'venueId', label: 'Venue', render: (r) => venueText(r.venueId) || '—', sortValue: (r) => venueText(r.venueId) },
    { key: 'quantity', label: 'Qty' },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge tone={STATUS_TONE[r.status] ?? 'neutral'}>{r.status}</StatusBadge> },
    { key: 'serialNumber', label: 'Serial', render: (r) => r.serialNumber ?? '—' },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Masters · Learning"
        title="Training Resources"
        description="Equipment, licences and venues used to deliver training."
        actions={
          <Button variant="primary" onClick={() => { setEditingId(null); setInitialValues({}); setModalOpen(true); }}>
            + Add Resource
          </Button>
        }
      />

      <KPIGrid columns={3}>
        <KPICard label="Resources" value={records.length} tone="info" />
        <KPICard label="Available" value={records.filter((r) => r.status === "AVAILABLE").length} tone="success" />
        <KPICard label="Booked" value={records.filter((r) => r.status === "BOOKED").length} tone="warning" />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <StatusFilterTabs tabs={tabs} />
      <DataTable variant="card" clientPaging columns={columns} data={f.filtered} loading={loading} filters={f.controls} emptyMessage={tabs.value ? `No ${tabs.value} resources.` : 'No resources found.'} onEdit={(row) => {
        setEditingId(row.id);
        setInitialValues({ name: row.name, resourceType: row.resourceType ?? '', venueId: row.venueId ?? '', serialNumber: row.serialNumber ?? '', quantity: row.quantity, status: row.status });
        setModalOpen(true);
      }} onDelete={(row) => setDeleteId(row.id)} />

      <FormModal
        title={editingId ? 'Edit Resource' : 'Add Resource'}
        fields={formFields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'}
        layout="two-column"
      />

      <ConfirmDialog
        title="Delete Resource"
        message="Are you sure?"
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
