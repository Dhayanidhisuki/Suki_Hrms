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
  practicalSignOff: boolean;
  practicalChecklistId: number | null;
  validityMonths: number | null;
  expiryAction: string | null;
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
  const [checklists, setChecklists] = useState<Array<{ id: number; name: string }>>([]);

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
    void fetch('/api/training-checklists').then((r) => (r.ok ? r.json() : null)).then((j) => {
      if (mounted && j) setChecklists((Array.isArray(j) ? j : j.data ?? []).map((c: { id: number; name: string }) => ({ id: c.id, name: c.name })));
    }).catch(() => {});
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
      info: 'A group name for related skills, used to filter the Skill Matrix and reports. Example: Welding, Machining, Safety. Leave empty if you do not group skills.',
    },
    { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
    { name: 'description', label: 'Description', type: 'textarea', placeholder: 'What a person with this skill can do' },
    // Learning masters (2026-11-28): hands-on check and how long a level lasts.
    {
      name: 'practicalSignOff', label: 'Needs practical sign-off', type: 'checkbox',
      helpText: 'A test alone does not raise the level — the supervisor checks the employee on the shop floor first.',
      info: 'Tick for skills that must be seen done, not just answered. Example: Forklift driving — after the test, the level rises only when the supervisor ticks the practical checklist. Leave unticked if the test score is enough.',
    },
    {
      name: 'practicalChecklistId', label: 'Practical checklist', type: 'select',
      options: [{ label: '— Choose —', value: 0 }, ...checklists.map((c) => ({ label: c.name, value: c.id }))],
      helpText: 'What the supervisor ticks (Assessment Setup → Practical Checklists).',
      info: 'The list of tasks the supervisor watches the employee do before signing off. Example: "Checks brakes", "Lifts pallet safely". Make it first under Practical Checklists with type Practical sign-off.',
      showIf: (v) => v.practicalSignOff === true,
    },
    { name: 'validityMonths', label: 'Level valid for (months)', type: 'number', min: 1, max: 240, placeholder: 'Never expires', helpText: 'e.g. 12 for a yearly safety refresher. Blank = never expires.', info: 'How long a level stays valid after it is reached. When the time is up, the rule below applies and a refresher becomes due. Leave empty if the skill does not need a refresher.' },
    {
      name: 'expiryAction', label: 'When it expires', type: 'select',
      options: [{ label: 'Drop one level', value: 'DROP_LEVEL' }, { label: 'Keep the level, show as expired', value: 'FLAG' }],
      showIf: (v) => !!Number(v.validityMonths),
      info: 'Drop one level = the employee goes down one level until they retrain (e.g. Level 3 becomes Level 2). Keep the level, show as expired = the level stays but is marked expired on the Skill Matrix.',
    },
  ], [categories, checklists]);

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
    const payload = {
      name: String(values.name ?? '').trim(),
      code: text(values.code),
      category: text(values.category),
      description: text(values.description),
      isActive: values.isActive !== false,
      practicalSignOff: values.practicalSignOff === true,
      practicalChecklistId: values.practicalSignOff === true && Number(values.practicalChecklistId) ? Number(values.practicalChecklistId) : null,
      validityMonths: Number(values.validityMonths) || null,
      expiryAction: Number(values.validityMonths) ? String(values.expiryAction || 'DROP_LEVEL') : null,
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
    {
      key: 'rules', label: 'Level rules',
      render: (r) => (
        <div className="flex flex-wrap gap-1">
          {r.practicalSignOff && <StatusBadge tone="warning">Practical sign-off</StatusBadge>}
          {r.validityMonths ? <StatusBadge tone="info">Valid {r.validityMonths} mo · {r.expiryAction === 'FLAG' ? 'flag' : 'drop 1 level'}</StatusBadge> : null}
          {!r.practicalSignOff && !r.validityMonths && <span style={{ color: 'var(--text-muted)' }}>Test score only</span>}
        </div>
      ),
    },
    {
      key: 'isActive', label: 'Status',
      render: (r) => <StatusBadge tone={r.isActive ? 'success' : 'neutral'}>{r.isActive ? 'Active' : 'Inactive'}</StatusBadge>,
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Masters · Learning"
        title="Skills"
        description="The skills your roles need. For each one: does it need a practical sign-off on the shop floor, and how long does a level last before a refresher is due."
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
            practicalSignOff: r.practicalSignOff,
            practicalChecklistId: r.practicalChecklistId ?? 0,
            validityMonths: r.validityMonths ?? '',
            expiryAction: r.expiryAction ?? 'DROP_LEVEL',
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
