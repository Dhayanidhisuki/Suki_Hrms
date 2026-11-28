'use client';

import { useState, useEffect } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, PageHeader, StatusBadge } from '@/components/ui';
import { useModuleStats } from '@/hooks/useModuleStats';
import type { Column, FieldDef } from '@/components/ui';

interface SkillLevel {
  id: number;
  levelNumber: number;
  name: string;
  description: string | null;
  color: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface ApiResponse {
  data: SkillLevel[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

const fields: FieldDef[] = [
  { name: 'levelNumber', label: 'Level Number', type: 'number', required: true, helpText: 'e.g. 1 for Awareness, 5 for Expert', info: 'The rank of this level on the scale. Higher number means more skill. Skill gaps are worked out by comparing these numbers, e.g. required 3 and current 1 is a gap of 2. Each number can be used only once.' },
  { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'e.g. Beginner' },
  { name: 'description', label: 'Description', type: 'textarea', placeholder: 'Optional description of this level' },
  { name: 'color', label: 'Color (hex)', type: 'text', placeholder: 'e.g. #22c55e', info: 'Colour of the badge shown for this level on the Skill Matrix, e.g. green for Expert. Leave empty for a plain grey badge.' },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
];

export default function SkillLevelsPage() {
  const [records, setRecords] = useState<SkillLevel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = usePersistedState('search', '');
  const [page, setPage] = useState(1);
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });

  const { stats, refetch: refetchStats } = useModuleStats('skill-levels');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  // Bumped after a save / delete to reload the list.
  const [refresh, setRefresh] = useState(0);

  // Loads inside the effect (same pattern as the Programs page) and ignores a
  // reply that arrives after the page / search has changed or the page closed.
  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ page: String(page), limit: String(pager.limit), ...(search ? { search } : {}) });
        const res = await fetch(`/api/skill-levels?${params}`);
        if (!res.ok) throw new Error('Failed to fetch');
        const json: ApiResponse = await res.json();
        if (!active) return;
        setRecords(json.data);
        setPagination(json.pagination);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unknown error');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [page, pager.limit, search, refresh]);

  const handleAdd = () => {
    setEditingId(null);
    setInitialValues({ levelNumber: 1, isActive: true });
    setModalOpen(true);
  };

  const handleEdit = (row: SkillLevel) => {
    setEditingId(row.id);
    setInitialValues({
      levelNumber: row.levelNumber,
      name: row.name,
      description: row.description ?? '',
      color: row.color ?? '',
      isActive: row.isActive,
    });
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const payload = {
      ...values,
      description: values.description || null,
      color: values.color || null,
      levelNumber: Number(values.levelNumber),
    };

    const url = editingId ? `/api/skill-levels/${editingId}` : '/api/skill-levels';
    const method = editingId ? 'PUT' : 'POST';

    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const err = await res.json();
      throw saveError(err, 'Save failed');
    }

    setRefresh((n) => n + 1);
    refetchStats();
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/skill-levels/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      setError(err.error ?? 'Delete failed');
      return;
    }
    setRefresh((n) => n + 1);
    refetchStats();
  };

  const columns: Column<SkillLevel>[] = [
    { key: 'levelNumber', label: 'Level', sortable: true, className: 'font-medium' },
    { key: 'name', label: 'Name', sortable: true },
    { key: 'description', label: 'Description', render: (row) => row.description ?? '—' },
    {
      key: 'color',
      label: 'Color',
      render: (row) =>
        row.color ? (
          <span
            className="inline-block h-5 w-5 rounded border"
            style={{ backgroundColor: row.color, borderColor: 'var(--border-main)' }}
            title={row.color}
          />
        ) : (
          '—'
        ),
    },
    {
      key: 'isActive',
      label: 'Status',
      render: (row) => (
        <StatusBadge tone={row.isActive ? 'success' : 'danger'}>
          {row.isActive ? 'Active' : 'Inactive'}
        </StatusBadge>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Masters · Learning"
        title="Skill Levels"
        description="Proficiency levels used to rate employee skills and competencies. Set up the scale once (for example 1 to 5); skills, requirements, score bands and courses then pick from it."
        actions={
          <Button variant="primary" onClick={handleAdd}>
            + Add Skill Level
          </Button>
        }
      />

      <KPIGrid columns={3}>
        <KPICard label="Total Levels" value={stats.total} tone="info" />
        <KPICard label="Active" value={stats.active ?? 0} tone="success" />
        <KPICard label="Inactive" value={stats.inactive ?? 0} tone="danger" />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <DataTable
        variant="card"
        columns={columns}
        data={records}
        pagination={pagination}
        loading={loading}
        searchValue={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        onPageChange={setPage}
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => {
          pager.setPageSize(n);
          setPage(1);
        }}
        onEdit={handleEdit}
        onDelete={(row) => setDeleteId(row.id)}
        searchPlaceholder="Search by name..."
      />

      <FormModal
        title={editingId ? 'Edit Skill Level' : 'Add Skill Level'}
        fields={fields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'}
      />

      <ConfirmDialog
        title="Delete Skill Level"
        message="Are you sure you want to soft-delete this skill level?"
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
