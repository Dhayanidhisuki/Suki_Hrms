'use client';

/**
 * Shift Rotation Plans — an ordered weekly cycle of shifts (e.g. Shift 1 ->
 * Shift 2 -> Shift 3 -> back to Shift 1), anchored to a real calendar date.
 * Assigned to an employee via Employee > Job Profile > Shift Assignment =
 * Rotational; the actual shift for any given day is computed from this plan
 * (see resolveEmployeeShiftConfig in src/lib/biometricConversion.ts), not
 * stored per-day.
 *
 * The ordered shift list needs its own add/remove UI a flat field can't
 * express (no reorder support in the shared repeater type), so it stays a
 * custom section rendered via FormModal's `children` slot rather than a
 * repeater field — everything else (Code/Name/Anchor Date/Description/
 * Active) is a normal FormModal field.
 */

import { useState, useEffect, useCallback } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { DataTable, SearchableSelect, ConfirmDialog, FormModal, PageHeader, Button, StatusPillTabs, useToast, type Column, type FieldDef } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { codeField, AUTO_CODE_HELP } from '@/components/ui/codeField';

interface ShiftRef {
  id: number;
  code: string;
  name: string;
  startTime: string;
  endTime: string;
}

interface Slot {
  id: number;
  sequenceOrder: number;
  shiftMasterId: number;
  shiftMaster: ShiftRef;
}

interface RotationPlan {
  id: number;
  code: string;
  name: string;
  anchorDate: string;
  description: string | null;
  isActive: boolean;
  slots: Slot[];
}

interface ApiResponse { data: RotationPlan[]; pagination: { page: number; limit: number; total: number; totalPages: number } }

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export default function ShiftRotationPlansPage() {
  const toast = useToast();
  const [records, setRecords] = useState<RotationPlan[]>([]);
  const [shiftOptions, setShiftOptions] = useState<ShiftRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = usePersistedState('search', '');
  // Server-side: the list is paginated, so a client-side filter would only
  // hide rows on the current page and misreport the total.
  const [status, setStatus] = usePersistedState<'' | 'active' | 'inactive'>('status', '');
  const [page, setPage] = useState(1);
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [cycle, setCycle] = useState<number[]>([]); // ordered shiftMasterIds
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(pager.limit),
        ...(search ? { search } : {}),
        ...(status ? { status } : {}),
      });
      const [plansRes, shiftsRes] = await Promise.all([
        fetch(`/api/masters/shift-rotation-plans?${params}`),
        fetch('/api/masters/shift-masters?limit=500'),
      ]);
      if (!plansRes.ok) throw new Error('Failed to fetch');
      const json: ApiResponse = await plansRes.json();
      setRecords(json.data);
      setPagination(json.pagination);
      if (shiftsRes.ok) {
        const shiftsJson: { data: ShiftRef[] } = await shiftsRes.json();
        setShiftOptions(shiftsJson.data);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [page, pager.limit, search, status, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleAdd = () => {
    setEditingId(null);
    setInitialValues({ code: '', anchorDate: todayIso(), isActive: true });
    setCycle([]);
    setModalOpen(true);
  };

  const handleEdit = (row: RotationPlan) => {
    setEditingId(row.id);
    setInitialValues({
      code: row.code,
      name: row.name,
      anchorDate: row.anchorDate.slice(0, 10),
      description: row.description ?? '',
      isActive: row.isActive,
    });
    setCycle(row.slots.map((s) => s.shiftMasterId));
    setModalOpen(true);
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/masters/shift-rotation-plans/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Delete failed');
      return;
    }
    fetchData();
  };

  const handleSave = async (values: Record<string, string | number | boolean>) => {
    if (cycle.length < 2) {
      throw new Error('Add at least 2 shifts to the rotation cycle.');
    }
    const url = editingId ? `/api/masters/shift-rotation-plans/${editingId}` : '/api/masters/shift-rotation-plans';
    const method = editingId ? 'PUT' : 'POST';
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: values.code,
        name: values.name,
        anchorDate: values.anchorDate,
        description: values.description || null,
        isActive: values.isActive,
        shiftMasterIds: cycle,
      }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Save failed');
    }
    setModalOpen(false);
    fetchData();
  };

  const shiftLabel = (id: number) => {
    const s = shiftOptions.find((o) => o.id === id);
    return s ? `${s.code} — ${s.name} (${s.startTime}-${s.endTime})` : `#${id}`;
  };

  const columns: Column<RotationPlan>[] = [
    { key: 'code', label: 'Code', sortable: true, className: 'font-medium' },
    { key: 'name', label: 'Name' },
    { key: 'anchorDate', label: 'Anchor Date', render: (row) => row.anchorDate.slice(0, 10) },
    {
      key: 'slots',
      label: 'Weekly Cycle',
      render: (row) => row.slots.map((s) => s.shiftMaster.code).join(' → ') || '—',
    },
    {
      key: 'isActive',
      label: 'Status',
      render: (row) => (
        <span
          className="px-2 py-0.5 text-xs font-medium rounded-full"
          style={{
            backgroundColor: row.isActive ? 'var(--color-success-bg)' : 'var(--color-danger-bg)',
            color: row.isActive ? 'var(--color-success-text)' : 'var(--color-danger-text)',
          }}
        >
          {row.isActive ? 'Active' : 'Inactive'}
        </span>
      ),
    },
  ];

  const fields: FieldDef[] = [
    // Required and editable on Edit; optional on Add — a blank code is assigned by the server (ROT001…).
    editingId
      ? { name: 'code', label: 'Code', type: 'text', required: true, placeholder: 'e.g. ROT-3W' }
      : codeField({ helpText: `e.g. ROT-3W. ${AUTO_CODE_HELP}` }),
    { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'e.g. 3-Week Rotation' },
    {
      name: 'anchorDate',
      label: 'Anchor Date',
      type: 'date',
      required: true,
      span: 'full',
      helpText: 'The week containing this date uses the first shift below; the cycle repeats every week after that.',
    },
    { name: 'description', label: 'Description', type: 'textarea', placeholder: 'Optional' },
    { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
  ];

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Workforce" />
      <PageHeader
        title="Shift Rotation Plans"
        description="Defines a weekly shift cycle (e.g. Shift 1 → Shift 2 → Shift 3 → back to Shift 1). Assign it to an employee via Employees > Job Profile > Shift Assignment = Rotational — the applicable shift for any day is calculated automatically from the anchor date."
        actions={<Button variant="primary" onClick={handleAdd}>+ Add Rotation Plan</Button>}
      />

      <DataTable
        columns={columns}
        data={records}
        pagination={pagination}
        loading={loading}
        filtersLead
        filters={
          <StatusPillTabs
            items={[
              { value: '', label: 'All' },
              { value: 'active', label: 'Active', tone: 'success' },
              { value: 'inactive', label: 'Inactive', tone: 'neutral' },
            ]}
            value={status}
            onChange={(v) => { setStatus(v as '' | 'active' | 'inactive'); setPage(1); }}
            idPrefix="shift-rotation-plans-status"
          />
        }
        searchValue={search}
        onSearchChange={(v) => { setSearch(v); setPage(1); }}
        onPageChange={setPage}
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}
        onEdit={handleEdit}
        onDelete={(row) => setDeleteId(row.id)}
      />

      <FormModal
        title={editingId ? 'Edit Rotation Plan' : 'Add Rotation Plan'}
        fields={fields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSave}
        submitLabel={editingId ? 'Update' : 'Create'}
        layout="two-column"
      >
        <div className="flex flex-col gap-2">
          <label className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Weekly Cycle * (in order)</label>
          {cycle.map((shiftId, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <span className="text-xs w-14" style={{ color: 'var(--text-muted)' }}>Week {idx + 1}</span>
              <div className="flex-1">
                <SearchableSelect
                  value={shiftId}
                  options={shiftOptions.map((s) => ({ label: `${s.code} — ${s.name} (${s.startTime}-${s.endTime})`, value: s.id }))}
                  onChange={(v) => setCycle((prev) => prev.map((id, i) => (i === idx ? Number(v) : id)))}
                />
              </div>
              <button
                type="button"
                onClick={() => setCycle((prev) => prev.filter((_, i) => i !== idx))}
                className="p-1.5 rounded"
                style={{ color: 'var(--color-danger)' }}
                aria-label={`Remove week ${idx + 1}`}
              >
                <Icon name="delete" size={14} />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => setCycle((prev) => [...prev, shiftOptions[0]?.id ?? 0])}
            disabled={shiftOptions.length === 0}
            className="rounded-lg border px-3 py-2 text-sm font-medium self-start disabled:opacity-50"
            style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
          >
            + Add week to cycle
          </button>
          {cycle.length > 0 && (
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Preview: {cycle.map(shiftLabel).join(' → ')} → (repeats)
            </span>
          )}
        </div>
      </FormModal>

      <ConfirmDialog
        title="Delete Rotation Plan"
        message="Are you sure you want to soft-delete this rotation plan?"
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
