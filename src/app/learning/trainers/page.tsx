'use client';

import { useState, useEffect } from 'react';
import { BadgeCheck, Building2, Star, UserPlus, Users } from 'lucide-react';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, PageHeader, PersonCell, StatusBadge } from '@/components/ui';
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
  // Also on the full (?full=1) record; shown when filled, never edited here.
  expertise?: string | null;
  rating?: string | number | null;
  experienceYears?: number | null;
  isActive?: boolean;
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

/** "CNC Operation, Machine Set-up" → ['CNC Operation', 'Machine Set-up']. */
const skillsOf = (r: Trainer) => (r.expertise ?? '').split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
const ratingOf = (r: Trainer) => (r.rating != null && r.rating !== '' ? Number(r.rating) : null);

const muted = { color: 'var(--text-muted)' };

function TypePill({ external }: { external: boolean }) {
  return external
    ? <StatusBadge tone="info" size="sm"><BadgeCheck className="h-3 w-3" aria-hidden />External</StatusBadge>
    : <StatusBadge tone="accent" size="sm"><Building2 className="h-3 w-3" aria-hidden />Internal</StatusBadge>;
}

function SkillChips({ skills }: { skills: string[] }) {
  if (skills.length === 0) return <span style={muted}>—</span>;
  const shown = skills.slice(0, 2);
  const rest = skills.length - shown.length;
  return (
    <div className="flex max-w-[18rem] flex-wrap items-center gap-1" title={skills.join(', ')}>
      {shown.map((s) => (
        <span key={s} className="inline-flex max-w-[11rem] truncate rounded-md border px-2 py-0.5 text-[11.5px] font-medium"
          style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}>
          {s}
        </span>
      ))}
      {rest > 0 && <span className="rounded-md px-1.5 py-0.5 text-[11px] font-medium" style={muted}>+{rest} more</span>}
    </div>
  );
}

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

  const internalCount = records.filter((r) => !r.isExternal).length;
  const externalCount = records.length - internalCount;
  const ratings = records.map(ratingOf).filter((n): n is number => n != null && Number.isFinite(n));
  const avgRating = ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null;

  const columns: Column<Trainer>[] = [
    {
      key: 'name', label: 'Trainer', sortable: true,
      // Name first so it still sorts by name; email / phone ride along so search finds them.
      sortValue: (r) => [r.name, r.email, r.phone].filter(Boolean).join(' '),
      render: (r) => (
        <PersonCell name={r.name} photo={null} sub={[r.email, r.phone].filter(Boolean).join(' · ') || undefined} />
      ),
    },
    { key: 'isExternal', label: 'Type', sortValue: (r) => (r.isExternal ? 'External' : 'Internal'), render: (r) => <TypePill external={r.isExternal} /> },
    { key: 'expertise', label: 'Skills taught', icon: false, sortValue: (r) => r.expertise ?? null, render: (r) => <SkillChips skills={skillsOf(r)} /> },
    {
      key: 'vendor', label: 'Provider', sortable: true, sortValue: (r) => r.vendor ?? null,
      render: (r) => (
        <div className="min-w-0 max-w-[16rem]">
          {r.vendor
            ? <div className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>{r.vendor}</div>
            : <div style={muted}>{r.isExternal ? '—' : 'In-house'}</div>}
          {r.contractDetails && <div className="truncate text-[11.5px]" style={muted} title={r.contractDetails}>{r.contractDetails}</div>}
        </div>
      ),
    },
    {
      key: 'rating', label: 'Rating', numeric: true, sortable: true, icon: false,
      sortValue: (r) => ratingOf(r),
      numericValue: (r) => ratingOf(r) ?? 0,
      render: (r) => {
        const n = ratingOf(r);
        return (
          <div className="whitespace-nowrap text-right">
            {n == null
              ? <span style={muted}>—</span>
              : (
                <span className="inline-flex items-center gap-1 font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                  <Star className="h-3.5 w-3.5" style={{ color: 'var(--color-warning)', fill: 'var(--color-warning)' }} aria-hidden />
                  {n.toFixed(1)}
                </span>
              )}
            {r.experienceYears != null && <div className="text-[11.5px] tabular-nums" style={muted}>{r.experienceYears} yrs exp.</div>}
          </div>
        );
      },
    },
    {
      key: 'commercialRate', label: 'Rate', numeric: true, sortable: true,
      sortValue: (r) => (r.commercialRate != null ? Number(r.commercialRate) : null),
      numericValue: (r) => (r.commercialRate != null ? Number(r.commercialRate) : 0),
      render: (r) => (r.commercialRate != null ? `₹${Number(r.commercialRate).toLocaleString('en-IN')}` : '—'),
    },
    {
      key: 'isActive', label: 'Status', icon: false,
      render: (r) => (r.isActive === false
        ? <StatusBadge tone="neutral" dot>Inactive</StatusBadge>
        : <StatusBadge tone="success" dot>Active</StatusBadge>),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Masters · Learning"
        title="Trainers"
        description="Internal and external trainers, with vendor and commercial details. Trainers added here can be picked when you schedule a training."
        actions={
          <Button variant="primary" leftIcon={<UserPlus className="h-4 w-4" aria-hidden />} onClick={handleAdd}>
            Add trainer
          </Button>
        }
      />

      <KPIGrid columns={avgRating != null ? 4 : 3}>
        <KPICard label="Trainers" value={records.length} tone="info" icon={<Users className="h-4 w-4" />} subtitle="Active in the directory" />
        <KPICard label="Internal" value={internalCount} tone="success" icon={<Building2 className="h-4 w-4" />} subtitle="Your own staff" />
        <KPICard label="External" value={externalCount} tone="warning" icon={<BadgeCheck className="h-4 w-4" />} subtitle="From a vendor or agency" />
        {avgRating != null && (
          <KPICard label="Average rating" value={`${avgRating.toFixed(1)} / 5`} tone="accent" icon={<Star className="h-4 w-4" />}
            subtitle={`Across ${ratings.length} rated trainer${ratings.length === 1 ? '' : 's'}`} />
        )}
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <DataTable
        variant="card"
        clientPaging
        columns={columns}
        data={f.filtered}
        loading={loading}
        filters={f.controls}
        searchPlaceholder="Search trainer, email, skill or vendor"
        emptyMessage="No trainers yet — add your first internal or external trainer."
        onEdit={handleEdit}
        onDelete={(row) => setDeleteId(row.id)}
      />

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
