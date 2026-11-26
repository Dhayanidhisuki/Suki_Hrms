'use client';

/**
 * Leave Masters — moved off the generic SimpleMasterPage once it needed a
 * field (defaultAnnualDays) none of the other 7 masters sharing that
 * component use. A stepper for that field, everything else identical
 * to the generic simple-master modal it replaced.
 */

import { useState, useEffect, useCallback } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { DataTable, ConfirmDialog, FormModal, PageHeader, SectionCard, Alert, Button, StatusPillTabs, useToast, type Column, type FieldDef } from '@/components/ui';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { codeField, AUTO_CODE_HELP } from '@/components/ui/codeField';

interface LeaveMaster {
  id: number;
  code: string;
  name: string;
  description: string | null;
  defaultAnnualDays: number;
  accrualType: 'FIXED_ANNUAL' | 'EARNED_PER_DAYS_WORKED' | 'MANUAL' | 'NONE';
  isPaid: boolean;
  /** Unused days that lapse are paid in salary (monthly / quarterly leave without carry forward). */
  isEncashable: boolean;
  /** Employee may ask for cash for unused days (ESS > Leave Encashment). */
  encashOnRequest?: boolean;
  maxEncashableDaysPerYear: number | null;
  /** How often a fixed-amount type is credited; null on older rows = yearly. */
  accrualBasis: string | null;
  daysWorkedPerAccrualUnit: number | null;
  carryForwardAllowed: boolean;
  carryForwardMaxDays: number | null;
  isActive: boolean;
  deletedAt: string | null;
}

interface ApiResponse { data: LeaveMaster[]; pagination: { page: number; limit: number; total: number; totalPages: number } }

type Frequency = 'ANNUAL' | 'QUARTERLY' | 'MONTHLY';
const MONTH_LABELS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Stored basis -> form frequency: anything that isn't monthly/quarterly (null, legacy) is yearly. */
const frequencyOf = (basis: string | null): Frequency => (basis === 'MONTHLY' || basis === 'QUARTERLY' ? basis : 'ANNUAL');
const PERIODS_PER_YEAR: Record<Frequency, number> = { ANNUAL: 1, QUARTERLY: 4, MONTHLY: 12 };
const round2 = (n: number) => Math.round(n * 100) / 100;

// Paid leave has an allotted balance (fixed, earned or manually credited);
// unpaid leave (Loss of Pay) has none and can be taken any time.
const isUnpaid = (v: Record<string, unknown>) => v.leaveCategory === 'UNPAID';
const isFixedPaid = (v: Record<string, unknown>) => !isUnpaid(v) && v.accrualType === 'FIXED_ANNUAL';
// Carry forward is per credit period: monthly leave carries to the next month,
// quarterly to the next quarter, yearly (and earned / manual) to the next year.
// Three form fields, one stored flag — whichever matches the frequency is used.
const isMonthly = (v: Record<string, unknown>) => isFixedPaid(v) && v.creditFrequency === 'MONTHLY';
const isQuarterly = (v: Record<string, unknown>) => isFixedPaid(v) && v.creditFrequency === 'QUARTERLY';
// Yes / No questions are selects (not tick boxes) so each one reads as a
// question the admin has to answer while creating the leave type.
const YES_NO = [
  { label: 'No', value: 'NO' },
  { label: 'Yes', value: 'YES' },
];
const yes = (x: unknown) => x === 'YES' || x === true;
const carriesForward = (v: Record<string, unknown>) =>
  yes(isMonthly(v) ? v.carryForwardMonthly : isQuarterly(v) ? v.carryForwardQuarterly : v.carryForwardAllowed);
// Days only lapse (and so can be paid out) on a monthly / quarterly type that does not carry forward.
const lapses = (v: Record<string, unknown>) => (isMonthly(v) || isQuarterly(v)) && !carriesForward(v);

const ACCRUAL_HELP: Record<LeaveMaster['accrualType'], string> = {
  NONE: 'Unpaid leave has no allotted balance.',
  FIXED_ANNUAL: 'Credited in full at the start of each year — automatically, no one needs to run it.',
  EARNED_PER_DAYS_WORKED:
    'e.g. Earned Leave at 1 day per 20 working days worked — the annual run sums each employee’s present days for the year and divides by this number.',
  MANUAL:
    'Not credited by the annual run — balance only changes when something explicitly grants it (e.g. OT worked on a weekly-off/holiday approved as Comp-Off instead of paid overtime).',
};

// On create, the code is optional — a typed one (SL, CL …) is kept, a blank
// one is auto-allocated by the server (LOP / COMPOFF / LT-001 …). On edit,
// the existing code stays required and editable.
const editCodeField: FieldDef = { name: 'code', label: 'Code', type: 'text', required: true, placeholder: 'e.g. SL' };
const addCodeField: FieldDef = codeField({ helpText: `e.g. SL. ${AUTO_CODE_HELP}` });

const fields: FieldDef[] = [
  { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'e.g. Sick Leave' },
  {
    name: 'leaveCategory',
    label: 'Paid or unpaid?',
    type: 'select',
    required: true,
    span: 'full',
    options: [
      { label: 'Paid leave — has an allotted balance', value: 'PAID' },
      { label: 'Unpaid leave (Loss of Pay) — no balance, can be taken any time', value: 'UNPAID' },
    ],
    helpText: 'Unpaid leave has no count to allot or run out of, and the days are deducted from pay.',
  },
  {
    name: 'accrualType',
    label: 'How is this leave credited?',
    type: 'select',
    required: true,
    span: 'full',
    options: [
      { label: 'Fixed amount (monthly / quarterly / yearly)', value: 'FIXED_ANNUAL' },
      { label: 'Earned per days worked', value: 'EARNED_PER_DAYS_WORKED' },
      { label: 'Manually credited only (e.g. Comp-Off)', value: 'MANUAL' },
    ],
    showIf: (v) => !isUnpaid(v),
  },
  {
    name: 'creditFrequency',
    label: 'How often is it credited?',
    type: 'select',
    required: true,
    span: 'full',
    options: [
      { label: 'Yearly', value: 'ANNUAL' },
      { label: 'Quarterly', value: 'QUARTERLY' },
      { label: 'Monthly', value: 'MONTHLY' },
    ],
    showIf: isFixedPaid,
  },
  // One amount field per frequency — the label and unit must say which period
  // the number is for. The form converts it to the yearly total on save.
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
    showIf: (v) => isFixedPaid(v) && (v.creditFrequency ?? 'ANNUAL') === 'ANNUAL',
  },
  {
    name: 'daysPerQuarter',
    label: 'How many days per quarter?',
    type: 'stepper',
    required: true,
    span: 'full',
    min: 0,
    max: 91,
    unit: 'days / quarter',
    helpText: 'Credited at the start of each quarter (Jan, Apr, Jul, Oct). The yearly total is this × 4.',
    showIf: (v) => isFixedPaid(v) && v.creditFrequency === 'QUARTERLY',
  },
  {
    name: 'daysPerMonth',
    label: 'How many days per month?',
    type: 'stepper',
    required: true,
    span: 'full',
    min: 0,
    max: 30,
    unit: 'days / month',
    helpText: 'Credited at the start of each month. The yearly total is this × 12.',
    showIf: (v) => isFixedPaid(v) && v.creditFrequency === 'MONTHLY',
  },
  {
    name: 'daysWorkedPerAccrualUnit',
    label: 'Days worked per 1 day earned',
    type: 'number',
    span: 'full',
    min: 1,
    placeholder: 'e.g. 20',
    helpText: ACCRUAL_HELP.EARNED_PER_DAYS_WORKED,
    showIf: (v) => !isUnpaid(v) && v.accrualType === 'EARNED_PER_DAYS_WORKED',
    requiredIf: (v) => !isUnpaid(v) && v.accrualType === 'EARNED_PER_DAYS_WORKED',
  },
  {
    name: 'carryForwardAllowed',
    label: 'Carry unused days forward to next year?',
    type: 'select',
    options: YES_NO,
    span: 'full',
    helpText: 'Yes: what is left at the year end is added to next year. No: it is removed.',
    showIf: (v) => !isUnpaid(v) && !isMonthly(v) && !isQuarterly(v),
  },
  {
    name: 'carryForwardMonthly',
    label: 'Carry unused days forward to next month?',
    type: 'select',
    options: YES_NO,
    span: 'full',
    helpText:
      'Yes: days not used this month are added to next month (1 a month, none taken = 2 next month). No: unused days are removed at the end of the month, so only that month’s leave can be taken.',
    showIf: isMonthly,
  },
  {
    name: 'carryForwardQuarterly',
    label: 'Carry unused days forward to next quarter?',
    type: 'select',
    options: YES_NO,
    span: 'full',
    helpText:
      'Yes: days not used this quarter are added to next quarter. No: unused days are removed at the end of the quarter, so only that quarter’s leave can be taken.',
    showIf: isQuarterly,
  },
  {
    name: 'payLapsed',
    label: 'Leave encashment — pay the unused days in salary?',
    type: 'select',
    options: YES_NO,
    span: 'full',
    helpText:
      'Yes: the days removed unused at the end of each month (or quarter) are paid with the next salary, every month, until this is changed. Paid at the rate in the company’s Leave Encashment setting — not for the period the employee joined, or while on probation.',
    showIf: lapses,
  },
  {
    name: 'maxPaidDaysPerYear',
    label: 'Most days paid per year',
    type: 'number',
    min: 0,
    placeholder: 'Leave blank for no limit',
    span: 'full',
    showIf: (v) => lapses(v) && yes(v.payLapsed),
  },
  {
    name: 'encashOnRequest',
    label: 'Can the employee ask for cash for unused days?',
    type: 'select',
    options: YES_NO,
    span: 'full',
    helpText:
      'Yes: from ESS > Leave Encashment the employee can ask to be paid for days they have left. Once HR approves, the days come off the balance and are paid in the next salary.',
    showIf: (v) => !isUnpaid(v) && v.accrualType !== 'MANUAL' && !lapses(v),
  },
  {
    name: 'carryForwardMaxDays',
    label: 'Max days to carry forward',
    type: 'number',
    min: 0,
    placeholder: 'Leave blank for uncapped',
    helpText: 'Caps the balance carried over into the next year.',
    span: 'full',
    showIf: (v) => !isUnpaid(v) && carriesForward(v),
  },
  { name: 'description', label: 'Description', type: 'textarea', placeholder: 'Optional' },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
];

export default function LeaveMastersPage() {
  const toast = useToast();
  const [records, setRecords] = useState<LeaveMaster[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = usePersistedState('search', '');
  const [status, setStatus] = usePersistedState<'' | 'active' | 'inactive'>('status', '');
  const [page, setPage] = useState(1);
  // Rows per page for the server-paged fallback only (whole-list mode uses DataTable's own picker).
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  const [fitsOnOnePage, setFitsOnOnePage] = useState<boolean | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const [accrualYear, setAccrualYear] = useState(new Date().getFullYear());
  const [accrualMonth, setAccrualMonth] = useState(new Date().getMonth() + 1);
  const [accrualRunning, setAccrualRunning] = useState(false);
  const [confirmAccrualOpen, setConfirmAccrualOpen] = useState(false);
  // Monthly / quarterly types credit through a chosen month, but only for the
  // current year — past years are credited in full, future years not at all.
  const currentYear = new Date().getFullYear();
  const monthApplies = accrualYear === currentYear;

  const runAccrual = async () => {
    setAccrualRunning(true);
    try {
      const res = await fetch('/api/workforce/leave/accrual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year: accrualYear, ...(monthApplies ? { month: accrualMonth } : {}) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Accrual run failed');
      toast.success(
        `Credited ${data.employeesProcessed} employee(s) across ${data.leaveTypesProcessed} leave type(s) for ${data.year}` +
          (data.throughMonth ? ` (monthly/quarterly types through ${MONTH_LABELS[data.throughMonth - 1]})` : '') +
          ` — ${data.balancesWritten} balance row(s) written.`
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
      const params = new URLSearchParams({ page: String(page), limit: String(pager.limit), ...(search ? { search } : {}), ...(status ? { status } : {}) });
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
  }, [page, pager.limit, search, status]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleAdd = () => {
    setEditingId(null);
    setInitialValues({
      code: '',
      leaveCategory: 'PAID',
      accrualType: 'FIXED_ANNUAL',
      creditFrequency: 'ANNUAL',
      defaultAnnualDays: 0,
      daysPerQuarter: 0,
      daysPerMonth: 0,
      carryForwardAllowed: 'NO',
      carryForwardMonthly: 'NO',
      carryForwardQuarterly: 'NO',
      payLapsed: 'NO',
      encashOnRequest: 'NO',
      isActive: true,
    });
    setModalOpen(true);
  };

  const handleEdit = (row: LeaveMaster) => {
    setEditingId(row.id);
    setInitialValues({
      code: row.code,
      name: row.name,
      description: row.description ?? '',
      defaultAnnualDays: Number(row.defaultAnnualDays),
      // The stored figure is always the yearly total; show it back per period.
      creditFrequency: frequencyOf(row.accrualBasis),
      daysPerQuarter: round2(Number(row.defaultAnnualDays) / PERIODS_PER_YEAR.QUARTERLY),
      daysPerMonth: round2(Number(row.defaultAnnualDays) / PERIODS_PER_YEAR.MONTHLY),
      leaveCategory: row.isPaid === false ? 'UNPAID' : 'PAID',
      // 'NONE' is the unpaid marker, not a paid-leave choice — keep the
      // (hidden) credit field on a real option.
      accrualType: row.accrualType === 'NONE' ? (row.isPaid === false ? 'FIXED_ANNUAL' : 'MANUAL') : row.accrualType,
      daysWorkedPerAccrualUnit: row.daysWorkedPerAccrualUnit ?? '',
      carryForwardAllowed: row.carryForwardAllowed ? 'YES' : 'NO',
      carryForwardMonthly: row.carryForwardAllowed ? 'YES' : 'NO',
      carryForwardQuarterly: row.carryForwardAllowed ? 'YES' : 'NO',
      payLapsed: row.isEncashable ? 'YES' : 'NO',
      encashOnRequest: row.encashOnRequest ? 'YES' : 'NO',
      maxPaidDaysPerYear: row.maxEncashableDaysPerYear ?? '',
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
    // Fixed-amount types are entered per year / quarter / month; the yearly
    // total is what is stored, with the frequency beside it, so the credit run
    // knows how to spread it.
    // Unpaid leave (Loss of Pay) carries no balance at all: nothing is credited,
    // so every credit-related field is cleared and the type is marked NONE.
    const unpaid = values.leaveCategory === 'UNPAID';
    const accrualType = unpaid ? 'NONE' : values.accrualType;
    const carryForward = unpaid ? false : carriesForward(values);
    const fixed = !unpaid && values.accrualType === 'FIXED_ANNUAL';
    const frequency: Frequency = fixed ? frequencyOf(String(values.creditFrequency ?? 'ANNUAL')) : 'ANNUAL';
    const yearlyDays =
      unpaid
        ? 0
        : !fixed || frequency === 'ANNUAL'
        ? Number(values.defaultAnnualDays) || 0
        : round2((Number(frequency === 'MONTHLY' ? values.daysPerMonth : values.daysPerQuarter) || 0) * PERIODS_PER_YEAR[frequency]);
    const payload = {
      // On create, a blank code is left out — the server auto-allocates
      // LOP / COMPOFF / LT-001 … . On edit, the existing code is preserved.
      ...(editingId ? { code: values.code } : String(values.code ?? '').trim() ? { code: String(values.code).trim() } : {}),
      name: values.name,
      description: values.description || null,
      defaultAnnualDays: yearlyDays,
      accrualBasis: fixed ? frequency : null,
      isPaid: !unpaid,
      isEncashable: !unpaid && lapses(values) && yes(values.payLapsed),
      maxEncashableDaysPerYear:
        !unpaid && lapses(values) && yes(values.payLapsed) && values.maxPaidDaysPerYear ? Number(values.maxPaidDaysPerYear) : null,
      encashOnRequest: !unpaid && values.accrualType !== 'MANUAL' && !lapses(values) && yes(values.encashOnRequest),
      accrualType,
      daysWorkedPerAccrualUnit: !unpaid && values.accrualType === 'EARNED_PER_DAYS_WORKED' ? values.daysWorkedPerAccrualUnit || null : null,
      carryForwardAllowed: carryForward,
      carryForwardMaxDays: carryForward ? values.carryForwardMaxDays || null : null,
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
    { key: 'isPaid', label: 'Paid / Unpaid', render: (row) => (row.isPaid === false ? 'Unpaid' : 'Paid') },
    {
      key: 'accrual',
      label: 'Accrual',
      render: (row) =>
        row.isPaid === false || row.accrualType === 'NONE'
          ? 'No limit — any time'
          : row.accrualType === 'EARNED_PER_DAYS_WORKED'
          ? `1 day / ${row.daysWorkedPerAccrualUnit ?? '?'} worked`
          : row.accrualType === 'MANUAL'
            ? 'Manually credited'
            : (() => {
                const frequency = frequencyOf(row.accrualBasis);
                const unit = frequency === 'MONTHLY' ? 'month' : frequency === 'QUARTERLY' ? 'quarter' : 'year';
                return `${round2(Number(row.defaultAnnualDays) / PERIODS_PER_YEAR[frequency])} / ${unit}${row.isEncashable ? ' · unused paid' : ''}${row.encashOnRequest ? ' · cash on request' : ''}`;
              })(),
    },
    {
      key: 'carryForward',
      label: 'Carry Forward',
      render: (row) => {
        if (row.isPaid === false || row.accrualType === 'NONE' || !row.carryForwardAllowed) return 'no';
        const frequency = row.accrualType === 'FIXED_ANNUAL' ? frequencyOf(row.accrualBasis) : 'ANNUAL';
        const to = frequency === 'MONTHLY' ? 'next month' : frequency === 'QUARTERLY' ? 'next quarter' : 'next year';
        return `to ${to}${row.carryForwardMaxDays ? ` (up to ${Number(row.carryForwardMaxDays)})` : ''}`;
      },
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
        eyebrow="Masters · Time & Attendance"
        title="Leave Masters"
        description="The leave types employees can be credited and can apply for — how each accrues, and whether unused balance carries forward."
        actions={<Button variant="primary" onClick={handleAdd}>+ Add Leave Master</Button>}
      />

      <SectionCard
        title="Leave Credit — runs automatically every month"
        description={
          'You do not need to run this. Every night (2 AM) leave is credited for the current month using each leave ' +
          'type’s settings below — monthly, quarterly or yearly credit, unused days carried forward or removed, and ' +
          'unused days paid in salary — and it keeps following them until you edit the leave type. Use the button ' +
          'only to catch up a past month or re-apply after changing a leave type; it never double-credits, and leave ' +
          'already taken or adjusted is preserved.'
        }
      >
        <div className="flex items-center gap-2">
          <input
            type="number" step="any"
            value={accrualYear}
            onChange={(e) => setAccrualYear(Number(e.target.value))}
            className="w-28 rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
          />
          <select
            value={accrualMonth}
            onChange={(e) => setAccrualMonth(Number(e.target.value))}
            disabled={!monthApplies}
            title={monthApplies ? 'Monthly / quarterly leave is credited through this month' : 'Past years are credited in full; future years are not credited'}
            className="w-36 rounded-lg border px-3 py-2 text-sm disabled:opacity-50"
            style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
          >
            {MONTH_LABELS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
          <Button variant="primary" onClick={() => setConfirmAccrualOpen(true)} disabled={accrualRunning}>
            {accrualRunning ? 'Running…' : monthApplies ? `Run Credit for ${MONTH_LABELS[accrualMonth - 1].slice(0, 3)} ${accrualYear}` : `Run Credit for ${accrualYear}`}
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
          pageSize={fitsOnOnePage === false ? pager.pageSize : undefined}
          onPageSizeChange={fitsOnOnePage === false ? (n) => { pager.setPageSize(n); setPage(1); } : undefined}
          onEdit={handleEdit}
          onDelete={(row) => setDeleteId(row.id)}
          clientPaging={fitsOnOnePage === true}
          clientPageSize={20}
        />
      )}

      <FormModal
        title={editingId ? 'Edit Leave Master' : 'Add Leave Master'}
        fields={editingId ? [editCodeField, ...fields] : [addCodeField, ...fields]}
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
        title="Run Leave Credit"
        message={
          monthApplies
            ? `Credit leave for ${accrualYear} to all active employees — monthly and quarterly types through ${MONTH_LABELS[accrualMonth - 1]}? This updates every employee's leave balance.`
            : `Credit leave for ${accrualYear} to all active employees? This updates every employee's leave balance.`
        }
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
