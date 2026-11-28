/**
 * Benefit Components — standalone monthly-amount benefits open to every
 * Employee Type. Admin creates benefit components (e.g. Canteen Token,
 * Petrol Allowance) here; the employees who actually get one are enrolled
 * during employee creation or on their profile. (Rows created before
 * 2026-10-17 may still carry a legacy Employee Type — shown in the table.)
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { Alert, DataTable, FormModal, ConfirmDialog, useToast, type Column, type FieldDef, type FieldOption } from '@/components/ui';
import { codeField } from '@/components/ui/codeField';
import { usePageSize } from '@/hooks/usePageSize';
import { WithSide, PlainWords } from '@/components/masters-ui/SideCards';
import { findBenefitDeductionOverlaps, type BenefitDeductionOverlap, type OverlapRate } from '@/lib/benefitDeductionOverlap';

interface BenefitComponent {
  id: number;
  companyId: number;
  code: string;
  name: string;
  employeeTypeId: number | null;
  salaryComponentId: number | null;
  calcMode: 'MONTHLY' | 'PER_UNIT' | 'PETROL_KM';
  costPerUnit: number | null;
  unitLabel: string | null;
  monthlyUnits: number | null;
  bikeRatePerKm: number | null;
  carRatePerKm: number | null;
  amount: number;
  isActive: boolean;
  company: { id: number; name: string } | null;
  employeeType: { id: number; name: string } | null;
  salaryComponent: { id: number; code: string; name: string } | null;
  employeeCount?: number;
}

interface ApiResponse {
  data: BenefitComponent[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export default function BenefitRatesPage() {
  const toast = useToast();
  const [records, setRecords] = useState<BenefitComponent[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [companyOptions, setCompanyOptions] = useState<FieldOption[]>([]);
  const [salaryComponentOptions, setSalaryComponentOptions] = useState<FieldOption[]>([]);
  /** Salary component id → type, to tell a deduction benefit (Canteen) from an earning one (Petrol). */
  const [componentTypes, setComponentTypes] = useState<Map<number, string>>(new Map());
  /** Every benefit (not just this table page) and every Deduction Rate, for the double-deduction check. */
  const [allBenefits, setAllBenefits] = useState<BenefitComponent[]>([]);
  const [deductionRates, setDeductionRates] = useState<OverlapRate[]>([]);

  useEffect(() => {
    fetch('/api/masters/companies?limit=100')
      .then((r) => r.json())
      .then((json: { data: { id: number; name: string }[] }) => setCompanyOptions(json.data.map((c) => ({ label: c.name, value: c.id }))));
    fetch('/api/masters/salary-components?limit=500')
      .then((r) => r.json())
      .then((json: { data: { id: number; code: string; name: string; type: string }[] }) => {
        setSalaryComponentOptions(json.data.filter((c) => c.type === 'earning' || c.type === 'deduction').map((c) => ({ label: `${c.name} (${c.code})`, value: c.id })));
        setComponentTypes(new Map(json.data.map((c) => [c.id, c.type])));
      });
    // A failure here only hides the warning; the page itself still works.
    fetch('/api/masters/deduction-rates?limit=500')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((json: { data: OverlapRate[] }) => setDeductionRates(json.data))
      .catch(() => setDeductionRates([]));
  }, []);

  const fields: FieldDef[] = [
    { name: 'companyId', label: 'Company', type: 'select', required: true, options: companyOptions },
    // Code is optional on Add (blank → the server assigns BEN001…), shown read-only on Edit.
    editingId ? { name: 'code', label: 'Benefit Code', type: 'text', disabled: true, helpText: 'Generated automatically' } : codeField({ label: 'Benefit Code' }),
    { name: 'name', label: 'Benefit Name', type: 'text', required: true, placeholder: 'e.g. Canteen Token' },
    {
      name: 'calcMode',
      label: 'Calculation Mode',
      type: 'select',
      required: true,
      defaultValue: 'MONTHLY',
      options: [
        { label: 'Monthly Amount (flat)', value: 'MONTHLY' },
        { label: 'Per-Unit (rate × units)', value: 'PER_UNIT' },
        { label: 'Petrol Allowance (per km)', value: 'PETROL_KM' },
      ],
    },
    { name: 'amount', label: 'Monthly Cost (₹)', type: 'number', required: true, step: '0.01', min: 0, showIf: (v) => !v.calcMode || v.calcMode === 'MONTHLY' },
    { name: 'costPerUnit', label: 'Cost per Unit (₹)', type: 'number', required: true, step: '0.01', min: 0, showIf: (v) => v.calcMode === 'PER_UNIT' },
    { name: 'unitLabel', label: 'Unit Label', type: 'text', placeholder: 'e.g. unit, token, day', maxLength: 30, showIf: (v) => v.calcMode === 'PER_UNIT' },
    { name: 'monthlyUnits', label: 'Units per Month', type: 'number', required: true, step: '0.01', min: 0, showIf: (v) => v.calcMode === 'PER_UNIT', helpText: 'Monthly amount = cost per unit × units per month' },
    { name: 'bikeRatePerKm', label: 'Bike Rate per KM (₹)', type: 'number', required: true, step: '0.01', min: 0, showIf: (v) => v.calcMode === 'PETROL_KM' },
    { name: 'carRatePerKm', label: 'Car Rate per KM (₹)', type: 'number', required: true, step: '0.01', min: 0, showIf: (v) => v.calcMode === 'PETROL_KM' },
    { name: 'salaryComponentId', label: 'Payroll Salary Component (optional)', type: 'select', options: salaryComponentOptions, helpText: 'Optional: links this benefit to a salary component for payroll processing' },
    { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
  ];

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(pager.limit) });
      const res = await fetch(`/api/masters/benefit-rates?${params}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const json: ApiResponse = await res.json();
      setRecords(json.data);
      setPagination(json.pagination);
      // All benefits for the overlap check, refreshed with every save / delete.
      const all = await fetch('/api/masters/benefit-rates?limit=500').then((r) => (r.ok ? r.json() : null)).catch(() => null);
      setAllBenefits((all as ApiResponse | null)?.data ?? json.data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [page, pager.limit, toast]);

  const overlaps: BenefitDeductionOverlap[] = findBenefitDeductionOverlaps(
    allBenefits.map((b) => ({
      id: b.id,
      name: b.name,
      isActive: b.isActive,
      salaryComponentCode: b.salaryComponent?.code ?? null,
      deductsFromPay: b.salaryComponentId != null && componentTypes.get(b.salaryComponentId) === 'deduction',
    })),
    deductionRates,
  );
  const overlapsByBenefit = new Map<number, BenefitDeductionOverlap[]>();
  for (const o of overlaps) overlapsByBenefit.set(o.benefit.id, [...(overlapsByBenefit.get(o.benefit.id) ?? []), o]);

  useEffect(() => {
    void Promise.resolve().then(fetchData);
  }, [fetchData]);

  const handleAdd = () => {
    setEditingId(null);
    setInitialValues({ isActive: true, calcMode: 'MONTHLY' });
    setModalOpen(true);
  };

  const handleEdit = (row: BenefitComponent) => {
    setEditingId(row.id);
    setInitialValues({
      companyId: row.companyId,
      code: row.code,
      name: row.name,
      salaryComponentId: row.salaryComponentId ?? '',
      calcMode: row.calcMode,
      costPerUnit: row.costPerUnit ?? '',
      unitLabel: row.unitLabel ?? '',
      monthlyUnits: row.monthlyUnits ?? '',
      bikeRatePerKm: row.bikeRatePerKm ?? '',
      carRatePerKm: row.carRatePerKm ?? '',
      amount: row.amount,
      isActive: row.isActive,
    });
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const url = editingId ? `/api/masters/benefit-rates/${editingId}` : '/api/masters/benefit-rates';
    const method = editingId ? 'PUT' : 'POST';
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Save failed');
    }
    fetchData();
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/masters/benefit-rates/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Delete failed');
      return;
    }
    fetchData();
  };

  const columns: Column<BenefitComponent>[] = [
    { key: 'company', label: 'Company', render: (row) => row.company?.name ?? '—' },
    { key: 'code', label: 'Code', className: 'font-medium' },
    {
      key: 'name',
      label: 'Benefit Name',
      render: (row) => {
        const clash = overlapsByBenefit.get(row.id);
        if (!clash) return row.name;
        return (
          <span className="inline-flex flex-wrap items-center gap-1.5">
            {row.name}
            <span
              className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
              style={{ backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning)' }}
              title={`Also deducted as Deduction Rate ${clash.map((c) => `"${c.rate.name}" (${c.rate.code})`).join(', ')}. Enrolled employees are charged twice.`}
            >
              ⚠ Also a Deduction Rate
            </span>
          </span>
        );
      },
    },
    { key: 'employeeType', label: 'Applies To', render: (row) => row.employeeType?.name ?? 'All employee types' },
    {
      key: 'calcMode',
      label: 'Mode',
      render: (row) => (
        <span
          className="px-2 py-0.5 text-xs font-medium rounded-full"
          style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
        >
          {row.calcMode === 'PER_UNIT' ? 'Per Unit' : row.calcMode === 'PETROL_KM' ? 'Petrol / KM' : 'Monthly'}
        </span>
      ),
    },
    {
      key: 'amount',
      label: 'Rate',
      render: (row) =>
        row.calcMode === 'PETROL_KM' ? (
          <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Bike ₹{Number(row.bikeRatePerKm ?? 0).toFixed(2)}/km · Car ₹{Number(row.carRatePerKm ?? 0).toFixed(2)}/km
          </span>
        ) : row.calcMode === 'PER_UNIT' ? (
          <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            ₹{Number(row.costPerUnit ?? 0).toFixed(2)} / {row.unitLabel ?? 'unit'} × {Number(row.monthlyUnits ?? 0)} = <b>₹{Number(row.amount).toFixed(2)}/mo</b>
          </span>
        ) : (
          `₹${Number(row.amount).toFixed(2)}/mo`
        ),
    },
    {
      key: 'employeeCount',
      label: 'Employees',
      render: (row) => row.employeeCount ?? 0,
    },
    {
      key: 'isActive',
      label: 'Status',
      render: (row) => (
        <span
          className="px-2 py-0.5 text-xs font-medium rounded-full"
          style={{ backgroundColor: row.isActive ? '#dcfce7' : '#fee2e2', color: row.isActive ? '#166534' : '#991b1b' }}
        >
          {row.isActive ? 'Active' : 'Inactive'}
        </span>
      ),
    },
  ];

  // Side card (look only): counted from every benefit, not just this table page.
  const countMode = (m: BenefitComponent['calcMode']) => allBenefits.filter((b) => b.calcMode === m).length;
  const enrolled = allBenefits.reduce((t, b) => t + (b.employeeCount ?? 0), 0);
  const activeCount = allBenefits.filter((b) => b.isActive).length;
  const linked = allBenefits.filter((b) => b.salaryComponentId != null).length;
  const plainWords = allBenefits.length === 0 ? [] : [
    `${allBenefits.length} benefit${allBenefits.length === 1 ? '' : 's'}, ${activeCount} active.`,
    `${countMode('MONTHLY')} monthly amount · ${countMode('PER_UNIT')} per unit · ${countMode('PETROL_KM')} petrol per km.`,
    `${enrolled} employee enrolment${enrolled === 1 ? '' : 's'} in all.`,
    `${linked} paid or recovered in salary through a salary component.`,
    overlaps.length > 0 ? `${overlaps.length} may be cut twice (also a Deduction Rate).` : null,
    'Open to every employee type; people are enrolled on their profile.',
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>
            Benefit Components
          </h1>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Create benefit components (e.g. Canteen Token, Petrol Allowance) with a monthly amount. Any employee type
            can use a benefit — eligible employees are enrolled during employee creation or on their profile.
          </p>
        </div>
        <button
          onClick={handleAdd}
          className="rounded-lg px-4 py-2 text-sm font-medium text-white transition hover:opacity-90"
          style={{ backgroundColor: 'var(--primary)' }}
        >
          + Add Component
        </button>
      </div>

      {overlaps.length > 0 && (
        <Alert tone="warning">
          <p className="font-semibold">
            Possible double deduction: {overlaps.length === 1 ? 'this charge is' : 'these charges are'} set up twice
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {overlaps.map((o) => (
              <li key={`${o.benefit.id}-${o.rate.id}`}>
                Benefit <b>{o.benefit.name}</b> and Deduction Rate <b>{o.rate.name}</b> ({o.rate.code})
                {o.reason === 'same-component' ? ' use the same payslip line.' : ' look like the same charge.'}
              </li>
            ))}
          </ul>
          <p className="mt-1" style={{ color: 'var(--text-secondary)' }}>
            Payroll applies both: the Deduction Rate to every employee, the benefit to its enrolled employees. Keep only one,
            by turning off the benefit here or the rate in{' '}
            <Link href="/masters/deduction-rates" className="font-medium underline" style={{ color: 'var(--primary)' }}>
              Masters › Deduction Rates
            </Link>
            .
          </p>
        </Alert>
      )}

      <WithSide side={<PlainWords items={plainWords} />}>
        <DataTable columns={columns} data={records} pagination={pagination} loading={loading} onPageChange={setPage} pageSize={pager.pageSize} onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }} onEdit={handleEdit} onDelete={(row) => setDeleteId(row.id)} />
      </WithSide>

      <FormModal
        title={editingId ? 'Edit Benefit Component' : 'Add Benefit Component'}
        fields={fields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'}
        layout="two-column"
      />

      <ConfirmDialog
        title="Delete Benefit Component"
        message="Are you sure you want to delete this component?"
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
