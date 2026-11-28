'use client';

import { useState, useEffect } from 'react';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, PageHeader, StatusFilterTabs } from '@/components/ui';
import type { Column, FieldDef } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';

interface Mentor { id: number; name: string; role: string | null; expertise: string | null; email: string | null; phone: string | null; startDate: string | null; endDate: string | null; }

const fields: FieldDef[] = [
  { name: 'name', label: 'Mentor Name', type: 'text', required: true },
  { name: 'employeeId', label: 'Employee ID (internal)', type: 'number', info: 'Links the mentor to their employee record when they are on your staff. Leave empty for an outside mentor, such as a supplier expert.' },
  { name: 'role', label: 'Mentor Role', info: 'Buddy helps a new joiner settle in, Coach guides someone over weeks, SME (subject expert) teaches one skill, e.g. a senior welder for TIG welding.', type: 'select', options: [{ label: 'Buddy', value: 'Buddy' }, { label: 'Coach', value: 'Coach' }, { label: 'SME', value: 'SME' }] },
  { name: 'expertise', label: 'Expertise', type: 'text', info: 'Skills or areas this mentor can guide on, e.g. CNC setting, 5S, quality checks.' },
  { name: 'email', label: 'Email', type: 'email' },
  { name: 'phone', label: 'Phone', type: 'text' },
  { name: 'startDate', label: 'Start Date', type: 'date', info: 'From when this person is available as a mentor. Leave empty if open-ended.' },
  { name: 'endDate', label: 'End Date', type: 'date', info: 'Last day of the mentoring period. Leave empty if there is no fixed end.' },
  { name: 'expectedOutcome', label: 'Expected Outcome', type: 'text', info: 'What the mentee should be able to do at the end, e.g. run the line alone on night shift.' },
  { name: 'notes', label: 'Notes', type: 'textarea' },
];

// Derived from endDate (no end date, or one still in the future = Active), like the Active KPI.
const MENTOR_STATUSES = ['ACTIVE', 'ENDED'];
const MENTOR_TONES = { ended: 'neutral' } as const;
const getMentorStatus = (r: Mentor) => (!r.endDate || new Date(r.endDate) >= new Date() ? 'ACTIVE' : 'ENDED');

const MENTOR_FILTERS: FilterDef<Mentor>[] = [
  { key: 'role', label: 'Roles', get: (r) => r.role },
];

export default function MentorsPage() {
  const [records, setRecords] = useState<Mentor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const tabs = useStatusTabs(records, getMentorStatus, { statuses: MENTOR_STATUSES, tones: MENTOR_TONES });
  const f = useTableFilters(tabs.filtered, MENTOR_FILTERS);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/training-mentors');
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
    const url = editingId ? `/api/training-mentors/${editingId}` : '/api/training-mentors';
    const res = await fetch(url, { method: editingId ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) });
    if (!res.ok) throw saveError(await res.json().catch(() => null), 'Save failed');
    setRefresh((n) => n + 1);
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/training-mentors/${id}`, { method: 'DELETE' });
    if (!res.ok) { setError((await res.json()).error ?? 'Delete failed'); return; }
    setRefresh((n) => n + 1);
  };

  const columns: Column<Mentor>[] = [
    { key: 'name', label: 'Mentor', sortable: true },
    { key: 'role', label: 'Role', render: (r) => r.role ?? '—' },
    { key: 'expertise', label: 'Expertise', render: (r) => r.expertise ?? '—' },
    { key: 'email', label: 'Email', render: (r) => r.email ?? '—' },
    { key: 'endDate', label: 'Active Until', render: (r) => (r.endDate ? r.endDate.slice(0, 10) : '—') },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Masters · Learning"
        title="Mentors"
        description="Buddies, coaches and SMEs assigned to guide employees. Active mentors can be picked as the mentor on a training session."
        actions={
          <Button variant="primary" onClick={() => { setEditingId(null); setInitialValues({}); setModalOpen(true); }}>
            + Add Mentor
          </Button>
        }
      />

      <KPIGrid columns={2}>
        <KPICard label="Mentors" value={records.length} tone="info" />
        <KPICard label="Active" value={records.filter((r) => !r.endDate || new Date(r.endDate) >= new Date()).length} tone="success" />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <StatusFilterTabs tabs={tabs} />
      <DataTable variant="card" clientPaging columns={columns} data={f.filtered} loading={loading} filters={f.controls} emptyMessage={tabs.value ? `No ${tabs.value} mentors.` : 'No mentors found.'} onEdit={(row) => {
        setEditingId(row.id);
        setInitialValues({ name: row.name, role: row.role ?? '', expertise: row.expertise ?? '', email: row.email ?? '', phone: row.phone ?? '', startDate: row.startDate ? row.startDate.slice(0, 10) : '', endDate: row.endDate ? row.endDate.slice(0, 10) : '' });
        setModalOpen(true);
      }} onDelete={(row) => setDeleteId(row.id)} />

      <FormModal
        title={editingId ? 'Edit Mentor' : 'Add Mentor'}
        fields={fields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'}
        layout="two-column"
      />

      <ConfirmDialog
        title="Delete Mentor"
        message="Are you sure?"
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
