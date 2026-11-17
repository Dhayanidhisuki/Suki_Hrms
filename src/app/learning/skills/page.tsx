'use client';

import { useState, useEffect, useMemo } from 'react';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, PageHeader, StatusBadge, StatusFilterTabs } from '@/components/ui';
import type { Column, FieldDef } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';

/**
 * Skills master — the hands-on abilities an online course can build
 * ("Skill it builds") and a training program / question can be tagged with.
 * Competencies (Competency Management) are a separate list; the Skill Matrix
 * shows both.
 */
interface Skill {
  id: number;
  code: string | null;
  name: string;
  category: string | null;
  description: string | null;
  isActive: boolean;
}

const ACTIVE_STATUSES = ['ACTIVE', 'INACTIVE'];
const ACTIVE_TONES = { inactive: 'neutral' } as const;
const getSkillStatus = (r: Skill) => (r.isActive ? 'ACTIVE' : 'INACTIVE');

const SKILL_FILTERS: FilterDef<Skill>[] = [
  { key: 'category', label: 'Categories', get: (r) => r.category ?? '' },
];

export default function SkillsPage() {
  const [records, setRecords] = useState<Skill[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const tabs = useStatusTabs(records, getSkillStatus, { statuses: ACTIVE_STATUSES, tones: ACTIVE_TONES });
  const f = useTableFilters(tabs.filtered, SKILL_FILTERS);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/skills');
        if (!res.ok) throw new Error('Failed to load skills');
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

  const categories = useMemo(
    () => [...new Set(records.map((r) => r.category).filter((c): c is string => !!c))].sort(),
    [records],
  );

  const fields: FieldDef[] = useMemo(() => [
    { name: 'name', label: 'Skill Name', type: 'text', required: true, placeholder: 'e.g. Machine Setup' },
    { name: 'code', label: 'Code', type: 'text', placeholder: 'e.g. SK-SETUP', helpText: 'Optional, up to 20 characters' },
    {
      name: 'category', label: 'Category', type: 'text', placeholder: 'e.g. Production',
      helpText: categories.length ? `Existing: ${categories.join(', ')}` : 'Optional, groups related skills',
    },
    { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
    { name: 'description', label: 'Description', type: 'textarea', placeholder: 'What a person with this skill can do' },
  ], [categories]);

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
    const payload = {
      name: String(values.name ?? '').trim(),
      code: text(values.code),
      category: text(values.category),
      description: text(values.description),
      isActive: values.isActive !== false,
    };
    const url = editingId ? `/api/skills/${editingId}` : '/api/skills';
    const res = await fetch(url, {
      method: editingId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw saveError(await res.json().catch(() => null), 'Save failed');
    setRefresh((n) => n + 1);
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/skills/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      setError((await res.json().catch(() => null))?.error ?? 'Delete failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const columns: Column<Skill>[] = [
    { key: 'name', label: 'Skill', sortable: true, className: 'font-medium' },
    { key: 'code', label: 'Code', sortable: true, render: (r) => r.code ?? '—' },
    { key: 'category', label: 'Category', sortable: true, render: (r) => r.category ?? '—' },
    { key: 'description', label: 'Description', render: (r) => r.description ?? '—' },
    {
      key: 'isActive', label: 'Status',
      render: (r) => <StatusBadge tone={r.isActive ? 'success' : 'neutral'}>{r.isActive ? 'Active' : 'Inactive'}</StatusBadge>,
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Skills"
        description="Hands-on skills an online course can build and a training program can be tagged with. Competencies are kept separately under Competency Management."
        actions={
          <Button
            variant="primary"
            onClick={() => { setEditingId(null); setInitialValues({ isActive: true }); setModalOpen(true); }}
          >
            + Add Skill
          </Button>
        }
      />

      <KPIGrid columns={3}>
        <KPICard label="Skills" value={records.length} tone="info" />
        <KPICard label="Active" value={records.filter((r) => r.isActive).length} tone="success" />
        <KPICard label="Categories" value={categories.length} tone="accent" />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <StatusFilterTabs tabs={tabs} />
      <DataTable
        variant="card"
        clientPaging
        columns={columns}
        data={f.filtered}
        loading={loading}
        filters={f.controls}
        searchPlaceholder="Search skills..."
        emptyMessage={tabs.value ? `No ${tabs.value.toLowerCase()} skills.` : 'No skills yet. Add one with + Add Skill.'}
        onEdit={(r) => {
          setEditingId(r.id);
          setInitialValues({
            name: r.name,
            code: r.code ?? '',
            category: r.category ?? '',
            description: r.description ?? '',
            isActive: r.isActive,
          });
          setModalOpen(true);
        }}
        onDelete={(r) => setDeleteId(r.id)}
      />

      <FormModal
        title={editingId ? 'Edit Skill' : 'Add Skill'}
        fields={fields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'}
        layout="two-column"
      />

      <ConfirmDialog
        title="Delete Skill"
        message="Remove this skill? Courses and programs already linked to it keep their link, but it will no longer appear in pick lists."
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
