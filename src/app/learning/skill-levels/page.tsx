'use client';

import { useState, useEffect } from 'react';
import { ChevronRight, Pencil, Plus } from 'lucide-react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, PageHeader, SectionCard, StatusBadge } from '@/components/ui';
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
  { name: 'color', label: 'Color', type: 'color', placeholder: 'Pick a colour, or type e.g. #22c55e', info: 'Colour of the badge shown for this level on the Skill Matrix, e.g. green for Expert. Click the swatch to pick one, or type a hex code. Clear the box for a plain grey badge.' },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
];

/** A level's own stored colour (data), or the neutral token when it has none ("plain grey badge"). */
const levelColor = (c: string | null | undefined) => (c && c.trim() ? c.trim() : 'var(--text-subtle)');

/** "L3" chip, outlined and tinted in the level's colour; the text stays on the theme's text token so it reads in both modes. */
function LevelChip({ level, size = 'sm' }: { level: Pick<SkillLevel, 'levelNumber' | 'color'>; size?: 'sm' | 'md' }) {
  const col = levelColor(level.color);
  return (
    <span
      className={`inline-flex items-center justify-center gap-1.5 rounded-md border font-semibold tabular-nums ${size === 'md' ? 'h-8 min-w-9 px-2 text-xs' : 'h-6 px-2 text-[11px]'}`}
      style={{
        borderColor: `color-mix(in srgb, ${col} 55%, var(--border-main))`,
        backgroundColor: `color-mix(in srgb, ${col} 12%, var(--bg-card))`,
        color: 'var(--text-primary)',
      }}
    >
      {size === 'sm' && <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: col }} aria-hidden />}
      L{level.levelNumber}
    </span>
  );
}

/**
 * The scale as connected steps, lowest first. Reads every active level (not the
 * table's current page / search), so it always shows the whole ladder.
 */
function LevelScale({ levels, loading, inactive, onEdit }: { levels: SkillLevel[]; loading: boolean; inactive: number; onEdit: (row: SkillLevel) => void }) {
  const steps = levels.filter((l) => l.isActive).sort((a, b) => a.levelNumber - b.levelNumber);
  const first = steps[0];
  const last = steps[steps.length - 1];

  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-primary)' }}>
            Level scale
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
            Lowest to highest. Skills, role requirements, score bands and courses all pick from this ladder.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {inactive > 0 && (
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {inactive} inactive not shown
            </span>
          )}
          {first && last && (
            <span
              className="inline-flex items-center rounded-md border px-2.5 py-1 text-[11px] font-semibold"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
            >
              {steps.length} {steps.length === 1 ? 'level' : 'levels'} · L{first.levelNumber} → L{last.levelNumber}
            </span>
          )}
        </div>
      </div>

      {loading && steps.length === 0 ? (
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-32 animate-pulse rounded-xl" style={{ backgroundColor: 'var(--bg-subtle)' }} />
          ))}
        </div>
      ) : steps.length === 0 ? (
        <div
          className="mt-4 rounded-xl border border-dashed px-4 py-8 text-center text-sm"
          style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}
        >
          No active levels yet. Add the first one (for example 1 · Learner) with Add level.
        </div>
      ) : (
        <ol className="mt-4 flex flex-col gap-2 lg:flex-row lg:items-stretch">
          {steps.map((l, i) => {
            const col = levelColor(l.color);
            const isTop = i === steps.length - 1;
            return (
              <li key={l.id} className="flex min-w-0 flex-1 flex-col items-stretch gap-2 lg:flex-row lg:items-center">
                <div
                  className="flex min-w-0 flex-1 flex-col self-stretch rounded-xl border p-4"
                  style={{
                    borderColor: `color-mix(in srgb, ${col} ${isTop ? 70 : 45}%, var(--border-main))`,
                    backgroundColor: `color-mix(in srgb, ${col} 7%, var(--bg-card))`,
                    boxShadow: isTop ? `0 0 0 3px color-mix(in srgb, ${col} 14%, transparent)` : undefined,
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <LevelChip level={l} />
                    <button
                      type="button"
                      onClick={() => onEdit(l)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
                      style={{ color: 'var(--text-muted)' }}
                      title={`Edit ${l.name}`}
                      aria-label={`Edit level ${l.levelNumber} · ${l.name}`}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </div>
                  <p className="mt-3 text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                    {l.name}
                  </p>
                  <p className="mt-1 line-clamp-3 text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                    {l.description || 'No description yet.'}
                  </p>
                </div>
                {!isTop && (
                  <ChevronRight
                    className="h-4 w-4 shrink-0 rotate-90 self-center lg:rotate-0"
                    style={{ color: 'var(--text-subtle)' }}
                    aria-hidden
                  />
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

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

  // The whole scale for the steps strip — independent of the table's page and search.
  const [scale, setScale] = useState<SkillLevel[]>([]);
  const [scaleLoading, setScaleLoading] = useState(true);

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

  useEffect(() => {
    let active = true;
    // Only the first load shows the skeleton; a refresh keeps the old steps until the new ones arrive.
    fetch('/api/skill-levels?limit=100')
      .then((r) => (r.ok ? r.json() : null))
      .then((j: ApiResponse | null) => { if (active && j) setScale(Array.isArray(j.data) ? j.data : []); })
      .catch(() => {})
      .finally(() => { if (active) setScaleLoading(false); });
    return () => { active = false; };
  }, [refresh]);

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
    { key: 'levelNumber', label: 'Level', sortable: true, render: (row) => <LevelChip level={row} size="md" /> },
    { key: 'name', label: 'Name', sortable: true, render: (row) => <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{row.name}</span> },
    {
      key: 'color',
      label: 'Colour',
      render: (row) =>
        row.color ? (
          <span
            className="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[11px] uppercase"
            style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}
            title={row.color}
          >
            <span className="h-3 w-3 rounded-full border" style={{ backgroundColor: row.color, borderColor: 'var(--border-main)' }} aria-hidden />
            {row.color}
          </span>
        ) : (
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Plain grey</span>
        ),
    },
    {
      key: 'description',
      label: 'Description',
      render: (row) =>
        row.description ? (
          <span className="block max-w-md text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{row.description}</span>
        ) : (
          '—'
        ),
    },
    {
      key: 'isActive',
      label: 'Status',
      render: (row) => (
        <StatusBadge tone={row.isActive ? 'success' : 'danger'} dot>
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
        description="The level scale every skill uses. Set this first."
        actions={
          <Button variant="primary" leftIcon={<Plus className="h-4 w-4" aria-hidden />} onClick={handleAdd}>
            Add level
          </Button>
        }
      />

      {error && <Alert tone="danger">{error}</Alert>}

      <LevelScale levels={scale} loading={scaleLoading} inactive={stats.inactive ?? 0} onEdit={handleEdit} />

      <SectionCard
        title="Level details"
        description="Name, badge colour and what each level means on the shop floor."
        count={loading ? undefined : pagination.total}
        flush
      >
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
          actionStyle="icon"
          searchPlaceholder="Search by name..."
          emptyMessage="No skill levels yet. Add the first one with Add level."
        />
      </SectionCard>

      <Alert tone="info">
        Skill gaps are worked out from the level numbers: required 3 and current 1 is a gap of 2. Each number can be used only once.
      </Alert>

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
