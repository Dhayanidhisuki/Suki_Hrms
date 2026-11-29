'use client';

import { useState, useEffect, useCallback } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { DataTable, FormModal, ConfirmDialog, useToast, type Column, type FieldDef, type FieldOption, StatusPillTabs } from '@/components/ui';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { codeField } from '@/components/ui/codeField';
import { PlainWords } from '@/components/masters-ui/SideCards';
import { ActiveTick, CodeChip, HeadError, InlineForm, ListPanel, NameInput, Section, ViewSwitch, grid2, useCardSelection, type ListView } from '../shift-masters/_components/InlineEditor';

interface OTPlan {
  id: number; code: string; name: string; otRateMultiplier: number;
  otCalculationBasis: string | null;
  applicableAfterMinutes: number; roundingSlabMinutes: number | null; maxOtHoursPerDay: number | null;
  payComponentId: number | null;
  payComponent: { id: number; name: string } | null;
  weekdayFactor: number;
  weeklyOffFactor: number;
  holidayFactor: number;
  maxOtHoursPerWeek: number | null;
  maxOtHoursPerMonth: number | null;
  weeklyOffSettlement: string;
  description: string | null; isActive: boolean; deletedAt: string | null;
}

interface ApiResponse { data: OTPlan[]; pagination: { page: number; limit: number; total: number; totalPages: number }; }

/** The OT plan form's fields; Code is optional on Add (blank → the server assigns OTP001…), shown read-only on Edit. */
const fieldsFor = (isEditing: boolean, componentOptions: FieldOption[]): FieldDef[] => [
  isEditing ? { name: 'code', label: 'Code', type: 'text', disabled: true, helpText: 'Generated automatically' } : codeField(),
  { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'e.g. Overtime 1.5x' },
  { name: 'otRateMultiplier', label: 'OT Rate Multiplier', type: 'number', required: true, step: '0.01', min: 0, helpText: 'e.g. 1.50, 2.00' },
  { name: 'otCalculationBasis', label: 'Calculation Basis', type: 'select', defaultValue: 'GROSS', options: [
    { label: 'Gross Salary', value: 'GROSS' },
    { label: 'Basic', value: 'BASIC' },
    { label: 'Basic + DA', value: 'BASIC_DA' },
    { label: 'Basic + DA + HRA', value: 'BASIC_DA_HRA' },
    { label: 'Fixed Rate', value: 'FIXED' },
  ], helpText: 'Basis for OT hourly rate calculation' },
  { name: 'applicableAfterMinutes', label: 'Applicable After (min)', type: 'number', defaultValue: 0, min: 0, helpText: 'Employee must work at least this many minutes past shift-end before any OT is recognized.' },
  { name: 'roundingSlabMinutes', label: 'Rounding Slab', type: 'select', options: [
    { label: 'No rounding (pay raw minutes)', value: '' },
    { label: '15 minutes', value: 15 },
    { label: '30 minutes', value: 30 },
    { label: '60 minutes (1 hour)', value: 60 },
  ], helpText: 'Payable OT is floored to the last completed wall-clock mark of this size (e.g. 60 → the top of the hour), not to N minutes after shift-end. E.g. shift ends 5:30pm, checkout 6:54pm, slab=60 → OT = 5:30-6:00pm (30 min), not 60.' },
  { name: 'maxOtHoursPerDay', label: 'Max OT Hours/Day', type: 'number', min: 0, step: 'any', placeholder: 'e.g. 2 or 2.5', helpText: 'Whole or decimal hours — leave blank for no cap' },
  { name: 'payComponentId', label: 'Pay Component', type: 'select', options: componentOptions, helpText: 'The salary component the calculated OT amount is credited to on the payslip.' },
  { name: 'weekdayFactor', label: 'Weekday Factor', type: 'number', defaultValue: 1, step: '0.01', min: 0, helpText: 'Multiplier for OT on normal working days (1 = same as base)' },
  { name: 'weeklyOffFactor', label: 'Weekly-Off Factor', type: 'number', defaultValue: 1.5, step: '0.01', min: 0, helpText: 'Multiplier for OT on weekly off (e.g. Sunday)' },
  { name: 'holidayFactor', label: 'Holiday Factor', type: 'number', defaultValue: 2, step: '0.01', min: 0, helpText: 'Multiplier for OT on holidays' },
  { name: 'maxOtHoursPerWeek', label: 'Max OT Hours/Week', type: 'number', min: 0, helpText: 'Leave blank for no weekly cap' },
  { name: 'maxOtHoursPerMonth', label: 'Max OT Hours/Month', type: 'number', min: 0, helpText: 'Leave blank for no monthly cap' },
  { name: 'weeklyOffSettlement', label: 'Weekly-Off Settlement', type: 'select', defaultValue: 'PAYMENT', options: [
    { label: 'Payment', value: 'PAYMENT' },
    { label: 'Comp-Off', value: 'COMP_OFF' },
    { label: 'Employee Choice', value: 'CHOICE' },
  ], helpText: 'How OT on weekly-off/holiday is settled' },
  { name: 'description', label: 'Description', type: 'textarea', placeholder: 'Optional' },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
];

const ADD_VALUES = { isActive: true, applicableAfterMinutes: 0 };

function editValues(row: OTPlan): Record<string, string | number | boolean | undefined> {
  return {
    code: row.code,
    name: row.name,
    otRateMultiplier: row.otRateMultiplier,
    otCalculationBasis: row.otCalculationBasis ?? 'GROSS',
    applicableAfterMinutes: row.applicableAfterMinutes,
    roundingSlabMinutes: row.roundingSlabMinutes ?? '',
    maxOtHoursPerDay: row.maxOtHoursPerDay ?? '',
    payComponentId: row.payComponentId ?? '',
    weekdayFactor: row.weekdayFactor,
    weeklyOffFactor: row.weeklyOffFactor,
    holidayFactor: row.holidayFactor,
    maxOtHoursPerWeek: row.maxOtHoursPerWeek ?? '',
    maxOtHoursPerMonth: row.maxOtHoursPerMonth ?? '',
    weeklyOffSettlement: row.weeklyOffSettlement,
    description: row.description ?? '',
    isActive: row.isActive,
  };
}

const BASIS_SHORT: Record<string, string> = { GROSS: 'Gross', BASIC: 'Basic', BASIC_DA: 'Basic + DA', BASIC_DA_HRA: 'Basic + DA + HRA', FIXED: 'Fixed rate' };
const SETTLE_WORDS: Record<string, string> = { PAYMENT: 'paid in salary', COMP_OFF: 'given as comp-off', CHOICE: "paid or comp-off, the employee's choice" };

const n = (v: unknown) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));
const x = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 2 });

/** The plan on screen (saved or not) as short sentences. */
function otWords(v: Record<string, unknown>, componentOptions: FieldOption[]): string[] {
  const out: string[] = [];
  const after = n(v.applicableAfterMinutes) ?? 0;
  const slab = n(v.roundingSlabMinutes);
  out.push(`OT counts ${after > 0 ? `${after} min after` : 'from'} the shift end, ${slab ? `cut back to the last full ${slab} min on the clock` : 'minute by minute'}.`);
  const mult = n(v.otRateMultiplier);
  const basis = BASIS_SHORT[String(v.otCalculationBasis ?? 'GROSS')] ?? String(v.otCalculationBasis);
  out.push(mult !== null ? `Paid at ${x(mult)} × one hour's pay (${basis}).` : 'Rate not set yet.');
  const wd = n(v.weekdayFactor) ?? 1;
  const wo = n(v.weeklyOffFactor);
  const hol = n(v.holidayFactor);
  out.push(`Then × ${x(wd)} on a working day${wo !== null ? `, × ${x(wo)} on a weekly off` : ''}${hol !== null ? `, × ${x(hol)} on a holiday` : ''}.`);
  const caps = [
    n(v.maxOtHoursPerDay) !== null ? `${x(n(v.maxOtHoursPerDay)!)} h a day` : '',
    n(v.maxOtHoursPerWeek) !== null ? `${x(n(v.maxOtHoursPerWeek)!)} h a week` : '',
    n(v.maxOtHoursPerMonth) !== null ? `${x(n(v.maxOtHoursPerMonth)!)} h a month` : '',
  ].filter(Boolean);
  out.push(caps.length ? `At most ${caps.join(', ')}.` : 'No daily, weekly or monthly limit.');
  const settle = SETTLE_WORDS[String(v.weeklyOffSettlement ?? '')];
  if (settle) out.push(`Weekly-off / holiday OT is ${settle}.`);
  const comp = componentOptions.find((o) => String(o.value) === String(v.payComponentId ?? ''));
  if (comp) out.push(`Shows on the payslip as ${comp.label}.`);
  if (v.isActive === false) out.push('Marked inactive.');
  return out;
}

export default function OTPlansPage() {
  const toast = useToast();
  const [records, setRecords] = useState<OTPlan[]>([]);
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
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [componentOptions, setComponentOptions] = useState<FieldOption[]>([]);
  // Masters redesign 2026-11-28: list + editor by default; "Table" is the page as it was.
  const [view, setView] = usePersistedState<ListView>('view', 'cards');
  const sel = useCardSelection(records);

  useEffect(() => {
    fetch('/api/masters/salary-components?type=earning')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((json: { data: { id: number; name: string }[] }) => setComponentOptions(json.data.map((c) => ({ label: c.name, value: c.id }))))
      .catch(() => {});
  }, []);

  const fields: FieldDef[] = fieldsFor(Boolean(editingId), componentOptions);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(pager.limit),
        ...(search ? { search } : {}),
        ...(status ? { status } : {}),
      });
      const res = await fetch(`/api/masters/ot-plans?${params}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const json: ApiResponse = await res.json();
      setRecords(json.data); setPagination(json.pagination);
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Unknown error'); }
    finally { setLoading(false); }
  }, [page, pager.limit, search, status, toast]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { fetchData(); }, [fetchData]);

  const handleAdd = () => { setEditingId(null); setInitialValues({ ...ADD_VALUES }); setModalOpen(true); };
  const handleEdit = (row: OTPlan) => {
    setEditingId(row.id);
    setInitialValues(editValues(row));
    setModalOpen(true);
  };

  /** The one save, used by the editor and the Table view's modal: PUT for an existing plan, POST for a new one. */
  const savePlan = (id: number | null) => async (values: Record<string, string | number | boolean>) => {
    const payload = {
      ...values,
      description: values.description || null,
      roundingSlabMinutes: values.roundingSlabMinutes || null,
      maxOtHoursPerDay: values.maxOtHoursPerDay || null,
      maxOtHoursPerWeek: values.maxOtHoursPerWeek || null,
      maxOtHoursPerMonth: values.maxOtHoursPerMonth || null,
      payComponentId: values.payComponentId || null,
    };
    const url = id ? `/api/masters/ot-plans/${id}` : '/api/masters/ot-plans';
    const method = id ? 'PUT' : 'POST';
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (!res.ok) { const err = await res.json(); throw new Error(err.error ?? 'Save failed'); }
    fetchData();
  };
  const handleSubmit = savePlan(editingId);

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/masters/ot-plans/${id}`, { method: 'DELETE' });
    if (!res.ok) { const err = await res.json(); toast.error(err.error ?? 'Delete failed'); return; }
    fetchData();
  };

  const columns: Column<OTPlan>[] = [
    { key: 'code', label: 'Code', sortable: true, className: 'font-medium' },
    { key: 'name', label: 'Name' },
    { key: 'otRateMultiplier', label: 'Rate Multiplier', render: (row) => `${row.otRateMultiplier}x` },
    { key: 'otCalculationBasis', label: 'Basis', render: (row) => row.otCalculationBasis ?? 'GROSS' },
    { key: 'applicableAfterMinutes', label: 'After (min)' },
    { key: 'roundingSlabMinutes', label: 'Rounding Slab', render: (row) => row.roundingSlabMinutes ? `${row.roundingSlabMinutes} min` : 'None' },
    { key: 'maxOtHoursPerDay', label: 'Max hrs/day', render: (row) => row.maxOtHoursPerDay ?? 'No cap' },
    { key: 'payComponent', label: 'Pay Component', render: (row) => row.payComponent?.name ?? '—' },
    { key: 'description', label: 'Description', render: (row) => row.description ?? '—' },
    {
      key: 'isActive', label: 'Status',
      render: (row) => (
        <span className="px-2 py-0.5 text-xs font-medium rounded-full"
          style={{ backgroundColor: row.isActive ? 'var(--color-success-bg)' : 'var(--color-danger-bg)', color: row.isActive ? 'var(--color-success-text)' : 'var(--color-danger-text)' }}>
          {row.isActive ? 'Active' : 'Inactive'}
        </span>
      ),
    },
  ];

  const changeView = (v: ListView) => { setModalOpen(false); setView(v); };
  const onAddClick = () => (view === 'table' ? handleAdd() : sel.pick('new'));

  /** The plan's editor — the Edit/Add form laid out in three steps. */
  const editor = (row: OTPlan | null) => (
    <InlineForm
      key={row ? String(row.id) : 'new'}
      fields={fieldsFor(row !== null, componentOptions)}
      initialValues={row ? editValues(row) : { ...ADD_VALUES }}
      onSubmit={savePlan(row?.id ?? null)}
      onSaved={(v) => { if (!row) { sel.savedNew(String(v.name ?? '')); toast.success('OT plan created.'); } }}
      onDirty={sel.setDirty}
      onRemove={row ? () => setDeleteId(row.id) : undefined}
      submitLabel={row ? 'Save OT plan' : 'Create OT plan'}
      head={(c) => (
        <>
          <CodeChip code={row?.code ?? (String(c.values.code ?? '') || 'New')} />
          <NameInput c={c} label="Plan name" />
          <ActiveTick c={c} />
          <HeadError text={c.errors.name} />
        </>
      )}
      steps={[
        {
          k: '1',
          label: 'When OT counts',
          fields: ['applicableAfterMinutes', 'roundingSlabMinutes', 'maxOtHoursPerDay', 'maxOtHoursPerWeek', 'maxOtHoursPerMonth'],
          render: (c) => (
            <Section title="When do extra hours become OT?" why="Counted after the shift ends.">
              <div className={grid2}>
                {c.field('applicableAfterMinutes', { label: 'OT starts after', unit: 'min past shift end', help: 'Nothing counts as OT until this much extra time is worked.' })}
                {c.field('roundingSlabMinutes', { label: 'Round OT down to', help: 'Cut back to the last full mark of this size on the clock (60 → the top of the hour). E.g. shift ends 5:30 pm, out 6:54 pm, 60 → 30 min OT.' })}
              </div>
              <div className="mt-4 rounded-xl border p-3.5" style={{ borderColor: 'var(--border-main)' }}>
                <div className="mb-2.5 flex flex-wrap items-baseline gap-2">
                  <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Limits</span>
                  <span className="text-xs" style={{ color: 'var(--text-muted)' }}>blank = no limit</span>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  {c.field('maxOtHoursPerDay', { label: 'Per day', unit: 'hours', help: 'Whole or decimal, e.g. 2.5' })}
                  {c.field('maxOtHoursPerWeek', { label: 'Per week', unit: 'hours', help: '', placeholder: 'No limit' })}
                  {c.field('maxOtHoursPerMonth', { label: 'Per month', unit: 'hours', help: '', placeholder: 'No limit' })}
                </div>
              </div>
            </Section>
          ),
        },
        {
          k: '2',
          label: 'How it is paid',
          fields: ['otCalculationBasis', 'otRateMultiplier', 'payComponentId', 'code', 'description'],
          render: (c) => (
            <Section title="How is one OT hour paid?" why="One hour's pay × the rate below.">
              <div className="mb-1.5 text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>Hour&apos;s pay is worked out from</div>
              {c.choice('otCalculationBasis', {}, BASIS_SHORT)}
              <div className={`${grid2} mt-4`}>
                {c.field('otRateMultiplier', { label: 'Rate', unit: "× hour's pay", help: 'e.g. 1.5 or 2' })}
                {c.field('payComponentId', { label: 'Paid in salary as', help: 'The pay component the OT amount goes to on the payslip.' })}
                {c.field('code', { label: 'Code' })}
                {c.field('description', { label: 'Description', full: true })}
              </div>
            </Section>
          ),
        },
        {
          k: '3',
          label: 'Week-off & holiday',
          fields: ['weekdayFactor', 'weeklyOffFactor', 'holidayFactor', 'weeklyOffSettlement'],
          render: (c) => (
            <Section title="Extra for week-offs and holidays" why="The rate is multiplied again by the day's factor.">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {c.field('weekdayFactor', { label: 'Working day', unit: '×', help: '1 = same as the rate' })}
                {c.field('weeklyOffFactor', { label: 'Weekly off', unit: '×', help: 'e.g. Sunday' })}
                {c.field('holidayFactor', { label: 'Holiday', unit: '×', help: '' })}
              </div>
              <div className="mt-4 rounded-xl border p-3.5" style={{ borderColor: 'var(--border-main)' }}>
                <div className="mb-2.5 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Work on a weekly off or holiday is settled as</div>
                {c.choice('weeklyOffSettlement', { PAYMENT: 'OT in salary', COMP_OFF: 'A leave day instead', CHOICE: 'Employee chooses' })}
              </div>
            </Section>
          ),
        },
      ]}
      side={(v) => <PlainWords items={otWords(v, componentOptions)} />}
    />
  );

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Workforce" />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>OT Plans</h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>When extra hours count as OT, and how they are paid.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ViewSwitch value={view} onChange={changeView} />
          <button onClick={onAddClick} className="rounded-lg px-4 py-2 text-sm font-medium text-white transition hover:opacity-90"
            style={{ backgroundColor: 'var(--primary)' }}>+ Add OT Plan</button>
        </div>
      </div>

      {view === 'table' ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <StatusPillTabs
              items={[
                { value: '', label: 'All' },
                { value: 'active', label: 'Active', tone: 'success' },
                { value: 'inactive', label: 'Inactive', tone: 'neutral' },
              ]}
              value={status}
              onChange={(v) => { setStatus(v as '' | 'active' | 'inactive'); setPage(1); }}
              idPrefix="ot-plans-status"
            />
          </div>

          <DataTable columns={columns} data={records} pagination={pagination} loading={loading}
            searchValue={search} onSearchChange={(v) => { setSearch(v); setPage(1); }} onPageChange={setPage}
            pageSize={pager.pageSize} onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}
            onEdit={handleEdit} onDelete={(row) => setDeleteId(row.id)} />
        </>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
          <ListPanel
            items={records.map((r) => ({ id: r.id, code: r.code, name: r.name, meta: `${r.otRateMultiplier}× of ${(BASIS_SHORT[r.otCalculationBasis ?? 'GROSS'] ?? r.otCalculationBasis ?? 'Gross').toLowerCase()}`, inactive: !r.isActive }))}
            selectedId={sel.selectedId}
            onPick={sel.pick}
            onAdd={() => sel.pick('new')}
            addLabel="+ Add OT plan"
            search={search}
            onSearch={(v) => { setSearch(v); setPage(1); }}
            status={status}
            onStatus={(v) => { setStatus(v); setPage(1); }}
            idPrefix="ot-plans-status"
            loading={loading}
            page={page}
            total={pagination.total}
            limit={pager.limit}
            pageSize={pager.pageSize}
            onPage={setPage}
            onPageSize={(n) => { pager.setPageSize(n); setPage(1); }}
          />
          <div className="min-w-0">
            {sel.isNew ? editor(null) : sel.sel ? editor(sel.sel) : (
              <div className="rounded-2xl border p-6 text-sm" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
                {loading ? 'Loading…' : 'No OT plan here yet. Use “+ Add OT plan” to create one.'}
              </div>
            )}
          </div>
        </div>
      )}
      <FormModal title={editingId ? 'Edit OT Plan' : 'Add OT Plan'} fields={fields}
        initialValues={initialValues} isOpen={modalOpen} onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit} submitLabel={editingId ? 'Update' : 'Create'} layout="two-column" />
      <ConfirmDialog title="Delete OT Plan" message="Are you sure you want to soft-delete this OT plan?"
        isOpen={deleteId !== null} onConfirm={() => deleteId && handleDelete(deleteId)} onClose={() => setDeleteId(null)} />
      {sel.confirmDialog}
    </div>
  );
}
