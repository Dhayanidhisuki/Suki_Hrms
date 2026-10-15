'use client';

/**
 * GNR notification routing (BRD §5): who hears "material inward recorded"
 * per movement type — store / purchase / service, configured per company.
 */

import { useCallback, useEffect, useState } from 'react';
import { DataTable, FormModal, ConfirmDialog, useToast, StatusFilterTabs, type Column, type FieldDef, type FieldOption } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { fetchEmployeeRefs, toReportingManagerOptions } from '@/lib/employee-form-fields';

interface Rule {
  id: number;
  movementType: string;
  notifyEmpId: number;
  notifyName: string | null;
  isActive: boolean;
}

const MOVEMENT_OPTIONS: FieldOption[] = [
  { label: 'Material Inward', value: 'MATERIAL_INWARD' },
  { label: 'Material Outward', value: 'MATERIAL_OUTWARD' },
  { label: 'Returnable', value: 'RETURNABLE' },
  { label: 'Non Returnable', value: 'NON_RETURNABLE' },
  { label: 'Service/Repair', value: 'SERVICE_REPAIR' },
];

const RULE_STATUSES = ['active', 'inactive'];
const getRuleStatus = (r: Rule) => (r.isActive ? 'active' : 'inactive');
const RULE_TONES = { active: 'success', inactive: 'neutral' } as const;

const RULE_FILTERS: FilterDef<Rule>[] = [
  { key: 'movement', label: 'Movements', get: (r) => r.movementType, format: (v) => MOVEMENT_OPTIONS.find((o) => o.value === v)?.label ?? v, width: 'w-48' },
];

export default function GNRRoutingPage() {
  const toast = useToast();
  const [records, setRecords] = useState<Rule[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [employeeOptions, setEmployeeOptions] = useState<FieldOption[]>([]);

  const tabs = useStatusTabs(records, getRuleStatus, { statuses: RULE_STATUSES, tones: RULE_TONES });
  const f = useTableFilters(tabs.filtered, RULE_FILTERS);

  useEffect(() => {
    fetchEmployeeRefs().then((list) => setEmployeeOptions(toReportingManagerOptions(list))).catch(() => {});
  }, []);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/visitor/gnr-routing');
      if (!res.ok) throw new Error('Failed to fetch');
      const json = await res.json();
      setRecords(json.data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  // Same fetch-in-effect shape every list screen in this app uses.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { fetchData(); }, [fetchData]);

  const fields: FieldDef[] = [
    { name: 'movementType', label: 'Movement Type', type: 'select', required: true, options: MOVEMENT_OPTIONS },
    { name: 'notifyEmpId', label: 'Notify Employee', type: 'select', required: true, options: employeeOptions, helpText: 'In-app alert when this movement records inward' },
    { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
  ];

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const res = await fetch(editingId ? `/api/visitor/gnr-routing/${editingId}` : '/api/visitor/gnr-routing', {
      method: editingId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Save failed');
    }
    fetchData();
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    const res = await fetch(`/api/visitor/gnr-routing/${deleteId}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Delete failed');
      return;
    }
    setDeleteId(null);
    fetchData();
  };

  const movementLabel = (v: string) => MOVEMENT_OPTIONS.find((m) => m.value === v)?.label ?? v;

  const columns: Column<Rule>[] = [
    { key: 'movementType', label: 'Movement Type', render: (r) => movementLabel(r.movementType) },
    { key: 'notifyName', label: 'Notified Employee', render: (r) => r.notifyName ?? `#${r.notifyEmpId}` },
    {
      key: 'isActive', label: 'Status',
      render: (r) => (
        <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: r.isActive ? 'var(--color-success-bg)' : 'var(--bg-subtle)', color: r.isActive ? 'var(--color-success)' : 'var(--text-muted)' }}>
          {r.isActive ? 'Active' : 'Inactive'}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>GNR Notification Routing</h1>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Who the gate alerts when a GNR of each movement type records inward (store / purchase / service desk).
          </p>
        </div>
        <button
          onClick={() => { setEditingId(null); setInitialValues({ isActive: true }); setModalOpen(true); }}
          className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white transition hover:opacity-90"
          style={{ backgroundColor: 'var(--primary)' }}
        >
          + Add Route
        </button>
      </div>

      <StatusFilterTabs tabs={tabs} className="" />

      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        filters={f.controls}
        loading={loading}
        emptyMessage={tabs.value ? `No ${tabs.value} routing rules` : "No routing rules — inward notifications go only to the GNR creator/contact."}
        renderRowActions={(row) => (
          <span className="inline-flex items-center gap-1">
            <button
              onClick={() => {
                setEditingId(row.id);
                setInitialValues({ movementType: row.movementType, notifyEmpId: row.notifyEmpId, isActive: row.isActive });
                setModalOpen(true);
              }}
              className="rounded-md px-2 py-1 text-xs font-medium"
              style={{ color: 'var(--text-muted)' }}
            >
              Edit
            </button>
            <button onClick={() => setDeleteId(row.id)} className="rounded-md px-2 py-1 text-xs font-medium" style={{ color: 'var(--color-danger)' }}>
              Delete
            </button>
          </span>
        )}
      />

      <FormModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        fields={fields}
        initialValues={initialValues}
        title={editingId ? 'Edit Routing Rule' : 'Add Routing Rule'}
        submitLabel={editingId ? 'Update' : 'Add'}
      />

      <ConfirmDialog
        title="Delete Routing Rule"
        message="Remove this notification rule?"
        confirmLabel="Delete"
        isOpen={deleteId !== null}
        onConfirm={handleDelete}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
