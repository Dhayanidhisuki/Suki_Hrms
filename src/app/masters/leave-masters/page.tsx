'use client';

/**
 * Leave Masters — moved off the generic SimpleMasterPage once it needed a
 * field (defaultAnnualDays) none of the other 7 masters sharing that
 * component use. A stepper for that field, everything else identical
 * to the generic simple-master modal it replaced.
 */

import { useState, useEffect, useCallback } from 'react';
import { DataTable, ConfirmDialog, FormModal, PageHeader, SectionCard, Alert, Button, StatusPillTabs, useToast, type Column, type FieldDef } from '@/components/ui';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';

interface LeaveMaster {
  id: number;
  code: string;
  name: string;
  description: string | null;
  defaultAnnualDays: number;
  accrualType: 'FIXED_ANNUAL' | 'EARNED_PER_DAYS_WORKED' | 'MANUAL';
  daysWorkedPerAccrualUnit: number | null;
  carryForwardAllowed: boolean;
  carryForwardMaxDays: number | null;
  isActive: boolean;
  deletedAt: string | null;
}

interface ApiResponse { data: LeaveMaster[]; pagination: { page: number; limit: number; total: number; totalPages: number } }

const ACCRUAL_HELP: Record<LeaveMaster['accrualType'], string> = {
  FIXED_ANNUAL: 'Credited in full each year the annual leave-credit run happens.',
  EARNED_PER_DAYS_WORKED:
    'e.g. Earned Leave at 1 day per 20 working days worked — the annual run sums each employee’s present days for the year and divides by this number.',
  MANUAL:
    'Not credited by the annual run — balance only changes when something explicitly grants it (e.g. OT worked on a weekly-off/holiday approved as Comp-Off instead of paid overtime).',
};

// On create, code is left out entirely — the server auto-allocates
// LT-001, LT-002, ... . On edit, the existing code is preserved.
const codeField: FieldDef = { name: 'code', label: 'Code', type: 'text', required: true, placeholder: 'e.g. SL' };

const fields: FieldDef[] = [
  { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'e.g. Sick Leave' },
  {
    name: 'accrualType',
    label: 'How is this leave credited?',
    type: 'select',
    required: true,
    span: 'full',
    options: [
      { label: 'Fixed amount every year', value: 'FIXED_ANNUAL' },
      { label: 'Earned per days worked', value: 'EARNED_PER_DAYS_WORKED' },
      { label: 'Manually credited only (e.g. Comp-Off)', value: 'MANUAL' },
    ],
  },
  {
    name: 'defaultAnnualDays',
    label: 'How many days per year?',
    type: 'stepper',
    required: true,
    span: 'full',
    min: 0,
    max: 365,
    unit: 'days / year',
    helpText: ACCRUAL_HELP.FIXED_ANNUAL,
    showIf: (v) => v.accrualType === 'FIXED_ANNUAL',
  },
  {
    name: 'daysWorkedPerAccrualUnit',
    label: 'Days worked per 1 day earned',
    type: 'number',
    span: 'full',
    min: 1,
    placeholder: 'e.g. 20',
    helpText: ACCRUAL_HELP.EARNED_PER_DAYS_WORKED,
    showIf: (v) => v.accrualType === 'EARNED_PER_DAYS_WORKED',
    requiredIf: (v) => v.accrualType === 'EARNED_PER_DAYS_WORKED',
  },
  { name: 'carryForwardAllowed', label: 'Carry Forward', type: 'checkbox', helpText: 'Unused balance carries forward to next year', span: 'full' },
  {
    name: 'carryForwardMaxDays',
    label: 'Max days to carry forward',
    type: 'number',
    min: 0,
    placeholder: 'Leave blank for uncapped',
    span: 'full',
    showIf: (v) => Boolean(v.carryForwardAllowed),
  },
  { name: 'description', label: 'Description', type: 'textarea', placeholder: 'Optional' },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
];

export default function LeaveMastersPage() {
  const toast = useToast();
  const [records, setRecords] = useState<LeaveMaster[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'' | 'active' | 'inactive'>('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 0 });
  const [fitsOnOnePage, setFitsOnOnePage] = useState<boolean | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const [accrualYear, setAccrualYear] = useState(new Date().getFullYear());
  const [accrualRunning, setAccrualRunning] = useState(false);
  const [confirmAccrualOpen, setConfirmAccrualOpen] = useState(false);

  const runAccrual = async () => {
    setAccrualRunning(true);
    try {
      const res = await fetch('/api/workforce/leave/accrual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year: accrualYear }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Accrual run failed');
      toast.success(
        `Credited ${data.employeesProcessed} employee(s) across ${data.leaveTypesProcessed} leave type(s) for ${data.year} — ${data.balancesWritten} balance row(s) written.`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Accrual run failed');
    } finally {
      setAccrualRunning(false);
    }
  };

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const bulkParams = new URLSearchParams({ page: '1', limit: '500', ...(status ? { status } : {}) });
      const res = await fetch(`/api/masters/leave-masters?${bulkParams}`);
      if (!res.ok) throw new Error('Failed to load leave masters');
      const json: ApiResponse = await res.json();
      if (json.pagination.totalPages <= 1) {
        setRecords(json.data);
        setPagination(json.pagination);
        setFitsOnOnePage(true);
        return;
      }
      setFitsOnOnePage(false);
      const params = new URLSearchParams({ page: String(page), limit: '20', ...(search ? { search } : {}), ...(status ? { status } : {}) });
      const res2 = await fetch(`/api/masters/leave-masters?${params}`);
      if (!res2.ok) throw new Error('Failed to load leave masters');
      const json2: ApiResponse = await res2.json();
      setRecords(json2.data);
      setPagination(json2.pagination);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [page, search, status]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleAdd = () => {
    setEditingId(null);
    setInitialValues({ accrualType: 'FIXED_ANNUAL', defaultAnnualDays: 0, carryForwardAllowed: false, isActive: true });
    setModalOpen(true);
  };

  const handleEdit = (row: LeaveMaster) => {
    setEditingId(row.id);
    setInitialValues({
      code: row.code,
      name: row.name,
      description: row.description ?? '',
      defaultAnnualDays: row.defaultAnnualDays,
      accrualType: row.accrualType,
      daysWorkedPerAccrualUnit: row.daysWorkedPerAccrualUnit ?? '',
      carryForwardAllowed: row.carryForwardAllowed,
      carryForwardMaxDays: row.carryForwardMaxDays ?? '',
      isActive: row.isActive,
    });
    setModalOpen(true);
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/masters/leave-masters/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Delete failed');
      return;
    }
    fetchData();
  };

  const handleSave = async (values: Record<string, string | number | boolean>) => {
    const url = editingId ? `/api/masters/leave-masters/${editingId}` : '/api/masters/leave-masters';
    const method = editingId ? 'PUT' : 'POST';
    // Same shape/semantics as the modal this replaced: description '' -> null,
    // the accrual-type-specific fields null out when they don't apply, and
    // carryForwardMaxDays only travels when carry-forward is on.
    const payload = {
      // On create, code is left out entirely — the server auto-allocates
      // LT-001, LT-002, ... . On edit, the existing code is preserved.
      ...(editingId ? { code: values.code } : {}),
      name: values.name,
      description: values.description || null,
      defaultAnnualDays: values.defaultAnnualDays,
      accrualType: values.accrualType,
      daysWorkedPerAccrualUnit: values.accrualType === 'EARNED_PER_DAYS_WORKED' ? values.daysWorkedPerAccrualUnit || null : null,
      carryForwardAllowed: values.carryForwardAllowed,
      carryForwardMaxDays: values.carryForwardAllowed ? values.carryForwardMaxDays || null : null,
      isActive: values.isActive,
    };
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Save failed');
    }
    fetchData();
  };

  const columns: Column<LeaveMaster>[] = [
    { key: 'code', label: 'Code', sortable: true, className: 'font-medium' },
    { key: 'name', label: 'Name', sortable: true },
    { key: 'description', label: 'Description', render: (row) => row.description ?? '—' },
    {
      key: 'accrual',
      label: 'Accrual',
      render: (row) =>
        row.accrualType === 'EARNED_PER_DAYS_WORKED'
          ? `1 day / ${row.daysWorkedPerAccrualUnit ?? '?'} worked`
          : row.accrualType === 'MANUAL'
            ? 'Manually credited'
            : `${Number(row.defaultAnnualDays)} / year`,
    },
    {
      key: 'carryForward',
      label: 'Carry Forward',
      render: (row) => (row.carryForwardAllowed ? (row.carryForwardMaxDays ? `up to ${Number(row.carryForwardMaxDays)}` : 'yes') : 'no'),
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

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Workforce" />
      <PageHeader
        eyebrow="Masters · Workforce"
        title="Leave Masters"
        description="The leave types employees can be credited and can apply for — how each accrues, and whether unused balance carries forward."
        actions={<Button variant="primary" onClick={handleAdd}>+ Add Leave Master</Button>}
      />

      <SectionCard
        title="Annual Leave Credit"
        description={
          'Credits every active employee for the selected year — a fixed amount for “Fixed amount every year” leave types, ' +
          'or days-worked ÷ days-per-unit (rounded down) for “Earned per days worked” types. Safe to re-run; already ' +
          'availed/adjusted leave for the year is preserved.'
        }
      >
        <div className="flex items-center gap-2">
          <input
            type="number"
            value={accrualYear}
            onChange={(e) => setAccrualYear(Number(e.target.value))}
            className="w-28 rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
          />
          <Button variant="primary" onClick={() => setConfirmAccrualOpen(true)} disabled={accrualRunning}>
            {accrualRunning ? 'Running…' : `Run Credit for ${accrualYear}`}
          </Button>
        </div>
      </SectionCard>

      {error ? (
        <Alert tone="danger">
          <div className="flex items-center justify-between gap-3">
            <span>{error}</span>
            <Button size="xs" onClick={fetchData}>Retry</Button>
          </div>
        </Alert>
      ) : (
        <DataTable
          variant="card"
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
              idPrefix="leave-masters-status"
            />
          }
          searchValue={search}
          onSearchChange={(v) => { setSearch(v); setPage(1); }}
          onPageChange={setPage}
          onEdit={handleEdit}
          onDelete={(row) => setDeleteId(row.id)}
          clientPaging={fitsOnOnePage === true}
          clientPageSize={20}
        />
      )}

      <FormModal
        title={editingId ? 'Edit Leave Master' : 'Add Leave Master'}
        fields={editingId ? [codeField, ...fields] : fields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSave}
        submitLabel={editingId ? 'Update' : 'Create'}
        layout="two-column"
      />

      <ConfirmDialog
        title="Delete Leave Master"
        message="Are you sure you want to soft-delete this leave master? It will be marked inactive and hidden from lists."
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />

      <ConfirmDialog
        title="Run Annual Leave Credit"
        message={`Credit annual leave for ${accrualYear} to all active employees? This updates every employee's leave balance.`}
        confirmLabel={accrualRunning ? 'Running…' : 'Run Credit'}
        isOpen={confirmAccrualOpen}
        onConfirm={() => {
          setConfirmAccrualOpen(false);
          runAccrual();
        }}
        onClose={() => setConfirmAccrualOpen(false)}
      />
    </div>
  );
}
