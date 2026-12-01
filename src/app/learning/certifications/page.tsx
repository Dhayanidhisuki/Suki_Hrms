'use client';

import { useState, useEffect } from 'react';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, PageHeader, StatusBadge } from '@/components/ui';
import type { Column, FieldDef } from '@/components/ui';

interface Certification { id: number; name: string; issuingBody: string | null; validityMonths: number | null; category: string | null; isMandatory: boolean; }

const fields: FieldDef[] = [
  { name: 'name', label: 'Certification Name', type: 'text', required: true },
  { name: 'issuingBody', label: 'Issuing Body', type: 'text', info: 'Who gives the certificate, e.g. the state factory inspectorate, BIS, or your own company for an in-house licence.' },
  { name: 'validityMonths', label: 'Validity (months)', type: 'number', info: 'How long the certificate stays valid after it is issued, e.g. 12 for a forklift licence. Leave empty if it never expires.' },
  { name: 'category', label: 'Category', type: 'text', info: 'A group name to sort certifications, e.g. Safety, Quality, Machine Operation.' },
  { name: 'isMandatory', label: 'Mandatory', type: 'checkbox', info: 'Tick when the job cannot be done without it, e.g. a crane operator licence. Leave unticked for nice-to-have certifications.' },
  { name: 'description', label: 'Description', type: 'textarea' },
];

export default function CertificationsPage() {
  const [records, setRecords] = useState<Certification[]>([]);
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
        const res = await fetch('/api/certification-masters');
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
    const url = editingId ? `/api/certification-masters/${editingId}` : '/api/certification-masters';
    const res = await fetch(url, { method: editingId ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) });
    if (!res.ok) throw saveError(await res.json().catch(() => null), 'Save failed');
    setRefresh((n) => n + 1);
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/certification-masters/${id}`, { method: 'DELETE' });
    if (!res.ok) { setError((await res.json()).error ?? 'Delete failed'); return; }
    setRefresh((n) => n + 1);
  };

  const columns: Column<Certification>[] = [
    { key: 'name', label: 'Certification', sortable: true },
    { key: 'issuingBody', label: 'Issuing Body', render: (r) => r.issuingBody ?? '—' },
    { key: 'validityMonths', label: 'Validity', render: (r) => (r.validityMonths ? r.validityMonths + ' mo' : '—') },
    { key: 'category', label: 'Category', render: (r) => r.category ?? '—' },
    { key: 'isMandatory', label: 'Mandatory', render: (r) => <StatusBadge tone={r.isMandatory ? 'warning' : 'neutral'}>{r.isMandatory ? 'Yes' : 'No'}</StatusBadge> },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Certification Types"
        description="Certifications employees can hold — issuing body, validity and whether they're mandatory. Pick one when issuing a certificate under Training Certificates: its name is printed and its validity sets the expiry date."
        actions={
          <Button variant="primary" onClick={() => { setEditingId(null); setInitialValues({}); setModalOpen(true); }}>
            + Add Certification
          </Button>
        }
      />

      <KPIGrid columns={2}>
        <KPICard label="Certifications" value={records.length} tone="info" />
        <KPICard label="Mandatory" value={records.filter((r) => r.isMandatory).length} tone="warning" />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <DataTable variant="card" clientPaging columns={columns} data={records} loading={loading} onEdit={(row) => {
        setEditingId(row.id);
        setInitialValues({ name: row.name, issuingBody: row.issuingBody ?? '', validityMonths: row.validityMonths ?? '', category: row.category ?? '', isMandatory: row.isMandatory });
        setModalOpen(true);
      }} onDelete={(row) => setDeleteId(row.id)} />

      <FormModal
        title={editingId ? 'Edit Certification' : 'Add Certification'}
        fields={fields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'}
        layout="two-column"
      />

      <ConfirmDialog
        title="Delete Certification"
        message="Are you sure?"
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
