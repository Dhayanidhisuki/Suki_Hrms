'use client';

import { useState, useEffect, useMemo } from 'react';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, PageHeader, StatusFilterTabs } from '@/components/ui';
import type { Column, FieldDef } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';

interface Budget {
  id: number;
  year: string;
  departmentId: number | null;
  allocatedAmount: string | number;
  utilizedAmount: string | number;
  isActive: boolean;
}

interface Department { id: number; name: string }

// Active / Inactive on `isActive`, filtered client-side with counts (replaces
// DataTable's built-in native select).
const ACTIVE_STATUSES = ['ACTIVE', 'INACTIVE'];
const ACTIVE_TONES = { inactive: 'neutral' } as const;
const getBudgetStatus = (r: Budget) => (r.isActive ? 'ACTIVE' : 'INACTIVE');

export default function BudgetsPage() {
  const [records, setRecords] = useState<Budget[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const tabs = useStatusTabs(records, getBudgetStatus, { statuses: ACTIVE_STATUSES, tones: ACTIVE_TONES });

  const filterDefs = useMemo<FilterDef<Budget>[]>(
    () => [
      { key: 'year', label: 'Years', get: (r) => r.year, sort: 'desc', width: 'w-36' },
      { key: 'department', label: 'Departments', get: (r) => departments.find((d) => d.id === r.departmentId)?.name ?? 'All Departments', width: 'w-52' },
    ],
    [departments],
  );
  const f = useTableFilters(tabs.filtered, filterDefs);
  const deptName = (id: number | null) => departments.find((d) => d.id === id)?.name ?? 'All Departments';
  const money = (v: string | number) => `₹${Number(v).toLocaleString('en-IN')}`;

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const [bRes, dRes] = await Promise.all([
          fetch('/api/training-budgets'),
          fetch('/api/masters/departments?limit=200'),
        ]);
        const [bJson, dJson] = await Promise.all([bRes.json(), dRes.json()]);
        if (!mounted) return;
        setRecords(Array.isArray(bJson) ? bJson : bJson.data ?? []);
        setDepartments(Array.isArray(dJson) ? dJson : dJson.data ?? []);
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err.message : 'Failed to load');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => { mounted = false; };
  }, [refresh]);

  const fields: FieldDef[] = [
    { name: 'year', label: 'Year', type: 'text', required: true, placeholder: '2026', info: 'Type the year exactly as it is written on the training plan, e.g. 2026 or 2026-27. Approved plan lines and cost items are counted only against a budget with the same year.' },
    { name: 'departmentId', label: 'Department (blank = company-wide)', type: 'select', options: departments.map((d) => ({ label: d.name, value: d.id })), info: 'Pick a department to give it its own budget, e.g. Production. Leave empty for a company-wide budget, used for any department that has none of its own.' },
    { name: 'allocatedAmount', label: 'Allocated Amount (₹)', type: 'number', required: true, info: 'Total money set aside for training in this year. Approving a plan line that would take spending above this is blocked.' },
  ];

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const url = editingId ? `/api/training-budgets/${editingId}` : '/api/training-budgets';
    const res = await fetch(url, {
      method: editingId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });
    if (!res.ok) throw saveError(await res.json().catch(() => null), 'Save failed');
    setRefresh((n) => n + 1);
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/training-budgets/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      setError((await res.json()).error ?? 'Delete failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const totalAllocated = records.reduce((s, r) => s + Number(r.allocatedAmount), 0);
  const totalUtilized = records.reduce((s, r) => s + Number(r.utilizedAmount), 0);

  const columns: Column<Budget>[] = [
    { key: 'year', label: 'Year', sortable: true },
    { key: 'departmentId', label: 'Department', render: (r) => deptName(r.departmentId) },
    { key: 'allocatedAmount', label: 'Allocated', render: (r) => money(r.allocatedAmount) },
    { key: 'utilizedAmount', label: 'Utilized', render: (r) => money(r.utilizedAmount) },
    {
      key: 'utilization', label: 'Utilization',
      render: (r) => {
        const pct = Number(r.allocatedAmount) > 0 ? Math.round((Number(r.utilizedAmount) / Number(r.allocatedAmount)) * 100) : 0;
        return (
          <div className="flex items-center gap-2">
            <div className="h-2 w-24 rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
              <div className="h-2 rounded-full" style={{
                width: `${Math.min(pct, 100)}%`,
                backgroundColor: pct >= 100 ? 'var(--color-danger)' : pct >= 75 ? 'var(--color-warning)' : 'var(--color-success)',
              }} />
            </div>
            <span className="text-xs">{pct}%</span>
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Training Budgets"
        description="Year-wise training budget allocation and utilization, per department or company-wide. Utilized goes up on its own as plan lines are approved and costs are recorded."
        actions={
          <Button
            variant="primary"
            onClick={() => { setEditingId(null); setInitialValues({}); setModalOpen(true); }}
          >
            + Add Budget
          </Button>
        }
      />

      <KPIGrid columns={3}>
        <KPICard label="Total Allocated" value={money(totalAllocated)} tone="info" />
        <KPICard label="Total Utilized" value={money(totalUtilized)} tone="warning" />
        <KPICard label="Remaining" value={money(totalAllocated - totalUtilized)} tone="success" />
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
        emptyMessage={tabs.value ? `No ${tabs.value} budgets.` : 'No budgets found.'}
        onEdit={(r) => {
          setEditingId(r.id);
          setInitialValues({
            year: r.year,
            departmentId: r.departmentId ?? undefined,
            allocatedAmount: Number(r.allocatedAmount),
          });
          setModalOpen(true);
        }}
        onDelete={(r) => setDeleteId(r.id)}
      />

      <FormModal title={editingId ? 'Edit Budget' : 'Add Budget'} fields={fields} initialValues={initialValues}
        isOpen={modalOpen} onClose={() => setModalOpen(false)} onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'} layout="two-column" />

      <ConfirmDialog title="Delete Budget" message="Delete this budget record?"
        isOpen={deleteId !== null} onConfirm={() => deleteId && handleDelete(deleteId)} onClose={() => setDeleteId(null)} />
    </div>
  );
}
