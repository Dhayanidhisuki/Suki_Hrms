'use client';

/**
 * Visitor approval routing (BRD §2): rules assign the approver for a pass —
 * by specific host, visitor category, or the host's department. At create
 * time the most specific match sets pendingApproverEmpId and that employee
 * may approve alongside the host.
 */

import { useCallback, useEffect, useState } from 'react';
import { DataTable, FormModal, ConfirmDialog, useToast, StatusFilterTabs, type Column, type FieldDef, type FieldOption } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { fetchEmployeeRefs, toReportingManagerOptions } from '@/lib/employee-form-fields';
import { fetchVisitorOptions, type VisitorOptions } from '@/lib/visitor-form-fields';

interface Rule {
  id: number;
  visitorTypeValue: string | null;
  departmentId: number | null;
  hostEmployeeId: number | null;
  approverEmpId: number;
  isActive: boolean;
  hostName: string | null;
  approverName: string | null;
  departmentName: string | null;
}

const RULE_STATUSES = ['active', 'inactive'];
const getRuleStatus = (r: Rule) => (r.isActive ? 'active' : 'inactive');
const RULE_TONES = { active: 'success', inactive: 'neutral' } as const;

const RULE_FILTERS: FilterDef<Rule>[] = [
  { key: 'visitorType', label: 'Visitor Types', get: (r) => r.visitorTypeValue, width: 'w-48' },
  { key: 'department', label: 'Departments', get: (r) => r.departmentName, width: 'w-48' },
];

export default function VisitorApprovalRulesPage() {
  const toast = useToast();
  const [records, setRecords] = useState<Rule[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [employeeOptions, setEmployeeOptions] = useState<FieldOption[]>([]);
  const [deptOptions, setDeptOptions] = useState<FieldOption[]>([]);
  const [typeOptions, setTypeOptions] = useState<FieldOption[]>([]);

  const tabs = useStatusTabs(records, getRuleStatus, { statuses: RULE_STATUSES, tones: RULE_TONES });
  const f = useTableFilters(tabs.filtered, RULE_FILTERS);

  useEffect(() => {
    fetchEmployeeRefs()
      .then((list) => setEmployeeOptions(toReportingManagerOptions(list)))
      .catch(() => {});
    fetch('/api/masters/departments?limit=500')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j) => setDeptOptions((j.data as { id: number; name: string }[]).map((d) => ({ label: d.name, value: d.id }))))
      .catch(() => {});
    fetchVisitorOptions()
      .then((o: VisitorOptions) => setTypeOptions(o.visitor_type.map((t) => ({ label: t.label, value: t.value }))))
      .catch(() => {});
  }, []);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/visitor/approval-rules');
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
    { name: 'hostEmployeeId', label: 'Specific Host (optional)', type: 'select', options: employeeOptions, helpText: 'Rule applies only when this employee is the host' },
    { name: 'visitorTypeValue', label: 'Visitor Category (optional)', type: 'select', options: typeOptions },
    { name: 'departmentId', label: 'Department (optional)', type: 'select', options: deptOptions, helpText: "Host's department" },
    { name: 'approverEmpId', label: 'Approver', type: 'select', required: true, options: employeeOptions },
    { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
  ];

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const res = await fetch(editingId ? `/api/visitor/approval-rules/${editingId}` : '/api/visitor/approval-rules', {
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
    const res = await fetch(`/api/visitor/approval-rules/${deleteId}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Delete failed');
      return;
    }
    setDeleteId(null);
    fetchData();
  };

  const columns: Column<Rule>[] = [
    { key: 'hostName', label: 'Host', render: (r) => r.hostName ?? 'Any' },
    { key: 'visitorTypeValue', label: 'Visitor Category', render: (r) => r.visitorTypeValue ?? 'Any' },
    { key: 'departmentName', label: 'Department', render: (r) => r.departmentName ?? 'Any' },
    { key: 'approverName', label: 'Approver', render: (r) => r.approverName ?? `#${r.approverEmpId}` },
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
          <h1 className="text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>Visitor Approval Rules</h1>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Route a pass to a specific approver by host, visitor category, or department. The host remains able to approve.
          </p>
        </div>
        <button
          onClick={() => { setEditingId(null); setInitialValues({ isActive: true }); setModalOpen(true); }}
          className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white transition hover:opacity-90"
          style={{ backgroundColor: 'var(--primary)' }}
        >
          + Add Rule
        </button>
      </div>

      <StatusFilterTabs tabs={tabs} className="" />

      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        filters={f.controls}
        loading={loading}
        emptyMessage={tabs.value ? `No ${tabs.value} rules` : "No approval rules — passes route to the host by default."}
        renderRowActions={(row) => (
          <span className="inline-flex items-center gap-1">
            <button
              onClick={() => {
                setEditingId(row.id);
                setInitialValues({ visitorTypeValue: row.visitorTypeValue ?? '', departmentId: row.departmentId ?? '', hostEmployeeId: row.hostEmployeeId ?? '', approverEmpId: row.approverEmpId, isActive: row.isActive });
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
        title={editingId ? 'Edit Approval Rule' : 'Add Approval Rule'}
        submitLabel={editingId ? 'Update' : 'Add'}
      />

      <ConfirmDialog
        title="Delete Approval Rule"
        message="Remove this routing rule? New passes will fall back to the host."
        confirmLabel="Delete"
        isOpen={deleteId !== null}
        onConfirm={handleDelete}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
