/**
 * Salary Components — this company's own catalog (migration 000012 made
 * SalaryComponent company-scoped; previously one global list shared by
 * every company with no admin UI at all). Not built on SimpleMasterPage
 * (used by 9 other masters pages) since it needs a `type` selector and has
 * no `description` column — same DataTable/FormModal/ConfirmDialog shape,
 * hand-built. System-defined rows (BASIC/PF/ESI/ARREAR_GROSS/ARREAR_PF/
 * ARREAR_ESI/BONUS — the codes Payroll/Arrear/Bonus depend on) can be
 * edited except for Code and Type.
 */

'use client';

import { useState, useEffect, useCallback, type SyntheticEvent } from 'react';
import { DataTable, FormModal, ConfirmDialog, type Column, type FieldDef, KPICard, KPIGrid, StatusPillTabs, useToast, InlineSelect, RowIconButton, type InlineSelectOption } from '@/components/ui';
import { useModuleStats } from '@/hooks/useModuleStats';
import { codeField, AUTO_CODE_HELP } from '@/components/ui/codeField';
import PageTour, { type TourStep } from '@/components/tour/PageTour';
import { WithSide, PlainWords, TryIt, TryInput, CalcRow, inr } from '@/components/masters-ui/SideCards';

/** Pluto's tutorial for this page (PageTour). Targets are the data-tour markers below. */
const TOUR_STEPS: TourStep[] = [
  {
    emoji: '👋',
    title: 'Hi, I’m Pluto!',
    body: (
      <>
        Let me show you how <b>Salary Components</b> work. It’s quick. You can turn me off for this page at any time.
      </>
    ),
  },
  {
    target: 'add',
    emoji: '➕',
    title: 'Add a component',
    body: (
      <>
        Create an <b>earning</b> (Basic, HRA), a <b>deduction</b> (Canteen, Loan) or an <b>employer contribution</b>. Leave Code
        blank and a code is made for you.
      </>
    ),
  },
  {
    target: 'kpis',
    emoji: '📊',
    title: 'Your catalog at a glance',
    body: (
      <>
        The total, then how many <b>earnings</b>, <b>deductions</b> and <b>employer contributions</b> you have. Click{' '}
        <b>Show only these</b> on a card to list just that type.
      </>
    ),
  },
  {
    target: 'tier-filter',
    emoji: '🏷️',
    title: 'Gross tiers',
    body: (
      <>
        <b>Fixed</b>: part of fixed gross (Basic, HRA). <b>Additional</b>: paid on top. <b>Non-Payroll</b>: shown in CTC only,
        never paid. <b>Payroll-Hidden</b>: paid or deducted, but hidden from Salary Details.
      </>
    ),
  },
  {
    target: 'type-filter',
    emoji: '🔎',
    title: 'Filter by type',
    body: <>Show only earnings, deductions or employer contributions.</>,
  },
  {
    target: 'tier-cell',
    emoji: '✏️',
    title: 'Change a tier in the row',
    body: <>Pick a new tier right here. It saves straight away, with no form to open.</>,
  },
  {
    target: 'pct-cell',
    emoji: '💯',
    title: '% of Gross or default ₹',
    body: (
      <>
        For a <b>Fixed earning</b>, type its % of gross (e.g. Basic 40). For others, the default ₹ is pre-filled on each
        employee’s salary and can be changed there.
      </>
    ),
  },
  {
    target: 'row-actions',
    emoji: '🛠️',
    title: 'Activate, edit, delete',
    body: (
      <>
        The eye turns a component on or off. <b>Edit</b> changes it. System components (BASIC, PF, ESI…) keep Code and Type
        locked, because payroll finds them by code.
      </>
    ),
  },
  {
    target: 'tour-switch',
    emoji: '🔕',
    title: 'Turn me off anytime',
    body: (
      <>
        This <b>Tutorial</b> switch turns this page’s tutorial off or on. <b>Replay</b> plays it again.
      </>
    ),
  },
  {
    emoji: '🎉',
    title: 'You’re all set!',
    body: (
      <>
        That’s Salary Components. Click <b>+ Add Component</b> and I’ll walk you through the form too. Tip: link a component
        to a <b>Benefit Component</b> so canteen or petrol shows on the payslip.
      </>
    ),
  },
];

/** Pluto's tutorial for the Add / Edit form. Follows the page's Tutorial switch. */
const field = (name: string) => `[data-field="${name}"]`;
const FORM_TOUR_STEPS: TourStep[] = [
  {
    emoji: '📝',
    title: 'Let’s fill this in together',
    body: <>I’ll explain every box. Only <b>Name</b> and <b>Type</b> are a must.</>,
  },
  {
    selector: field('code'),
    emoji: '🔤',
    title: 'Code',
    body: (
      <>
        Leave it blank and a code is made for you (EARN-5, DED-3…). Names like <b>Basic</b> or <b>PF</b> get the code payroll
        looks for (BASIC, PF).
      </>
    ),
  },
  {
    selector: field('name'),
    emoji: '🏷️',
    title: 'Name',
    body: <>The name printed on the payslip, e.g. Special Allowance.</>,
  },
  {
    selector: field('type'),
    emoji: '⚖️',
    title: 'Type',
    body: (
      <>
        <b>Earning</b> adds to pay. <b>Deduction</b> takes from pay. <b>Employer Contribution</b> is the company’s cost and is
        not part of the employee’s pay.
      </>
    ),
  },
  {
    selector: field('includeInGratuity'),
    emoji: '🎁',
    title: 'Include in Gratuity',
    body: <>Tick it if this component counts in the salary used to work out gratuity.</>,
  },
  {
    selector: field('includeInEsi'),
    emoji: '🏥',
    title: 'Include in ESI',
    body: <>Tick it if this counts toward the ESI wage that payroll calculates ESI on.</>,
  },
  {
    selector: field('includeInPf'),
    emoji: '🏦',
    title: 'Include in PF',
    body: <>Tick it if this counts toward the PF wage that payroll calculates PF on.</>,
  },
  {
    selector: field('fnfPayable'),
    emoji: '👋',
    title: 'Include in F&F',
    body: <>When an employee leaves: off means this earning is left out of the Full & Final salary.</>,
  },
  {
    selector: field('fnfProration'),
    emoji: '📅',
    title: 'F&F proration',
    body: (
      <>
        How much is paid in Full & Final: <b>Pro-rata</b> by days worked, the <b>Full month</b>, or <b>Exclude</b> it.
      </>
    ),
  },
  {
    selector: field('fnfTaxable'),
    emoji: '🧾',
    title: 'F&F taxable',
    body: <>Tick it if this amount is taxed in the Full & Final settlement.</>,
  },
  {
    selector: field('glCode'),
    emoji: '📒',
    title: 'GL Code and GL Name',
    body: (
      <>
        The accounts ledger this component posts to in the Finance JV. Leave blank to use the company’s default salary
        expense ledger.
      </>
    ),
  },
  {
    selector: field('grossTier'),
    emoji: '🧩',
    title: 'Gross Tier',
    body: (
      <>
        <b>Fixed</b>: part of fixed gross. <b>Additional</b>: paid on top. <b>Non-Payroll</b>: CTC only, never paid.{' '}
        <b>Payroll-Hidden</b>: paid or deducted, but hidden from Salary Details.
      </>
    ),
  },
  {
    selector: field('percentOfGross'),
    emoji: '💯',
    title: 'Percentage of Gross',
    body: <>For a Fixed earning: its share of gross, e.g. Basic 40. Leave blank to type an amount for each employee.</>,
  },
  {
    selector: field('defaultAmount'),
    emoji: '💰',
    title: 'Default Amount',
    body: <>A suggested ₹ per month, filled in when this is added to an employee’s salary. HR can change it per employee.</>,
  },
  {
    selector: '[data-form-action="submit"]',
    emoji: '🎉',
    title: 'Save it',
    body: <>Click here to save. <b>Cancel</b> or ✕ closes without saving.</>,
  },
];

interface SalaryComponentRow {
  id: number;
  code: string;
  name: string;
  type: string;
  includeInGratuity: boolean;
  includeInEsi: boolean;
  includeInPf: boolean;
  includeInGross: boolean;
  grossTier: string;
  fnfPayable: boolean;
  fnfProration: string;
  fnfTaxable: boolean;
  cutForLop?: boolean;
  isInsurance?: boolean;
  insuranceSlabs?: string | null;
  isSystemDefined: boolean;
  isActive: boolean;
  glCode: string | null;
  glName: string | null;
  percentOfGross: number | null;
  defaultAmount?: string | number | null;
  deletedAt?: string | null;
}

const CODE_PREFIX: Record<string, string> = {
  earning: 'EARN',
  deduction: 'DED',
  employer_contribution: 'ECONT',
};

// Reserved codes that Payroll/PF/ESI/Bonus/Payslip/CTC logic looks up by
// exact code match throughout the app (e.g. code === 'BASIC') — matched by
// Name so re-adding "Basic Salary" after deleting the system-defined row
// (or setting up a fresh company) lands on the code everything else already
// depends on, instead of a generic EARN-N that silently breaks those lookups.
const RESERVED_CODE_BY_NAME: Record<string, string> = {
  'basic': 'BASIC',
  'basic salary': 'BASIC',
  'pf': 'PF',
  'esi': 'ESI',
  'esi allowance': 'ESI',
  'bonus': 'BONUS',
  'salary arrear': 'ARREAR_GROSS',
  'pf arrear': 'ARREAR_PF',
  'esi arrear': 'ARREAR_ESI',
  'ot incentive bonus': 'OT_INCENTIVE',
  'overtime incentive': 'OT_INCENTIVE',
};

function makeGenerateComponentCode(existing: SalaryComponentRow[]) {
  return (values: Record<string, string | number | boolean | undefined>): string => {
    const reserved = RESERVED_CODE_BY_NAME[String(values.name ?? '').trim().toLowerCase()];
    if (reserved) return reserved;
    const type = String(values.type ?? '');
    const prefix = CODE_PREFIX[type] ?? 'CMP';
    // Max existing suffix number for this type's prefix, not a plain count —
    // a count would reissue an already-used number (unique-constraint clash)
    // once any component of that type has been deleted, since deleted rows
    // still occupy their code in the DB.
    const prefixPattern = new RegExp(`^${prefix}-(\\d+)$`);
    const maxSuffix = existing.reduce((max, r) => {
      const match = prefixPattern.exec(r.code);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0);
    return `${prefix}-${maxSuffix + 1}`;
  };
}

// Code is optional on Add — blank is filled by makeGenerateComponentCode on
// submit (a reserved code for a known Name, else the type's next PREFIX-<n>).
function buildFields(isEditing: boolean, isSystem: boolean): FieldDef[] {
  return [
  isEditing
    ? {
        name: 'code',
        label: 'Code',
        type: 'text',
        required: true,
        placeholder: 'e.g. SPL_ALLOW_2',
        disabled: isSystem,
        helpText: isSystem ? 'Locked: payroll finds this system component by its code.' : undefined,
      }
    : codeField({ helpText: `e.g. SPL_ALLOW_2. ${AUTO_CODE_HELP}` }),
  { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'e.g. Special Allowance' },
  {
    name: 'type',
    label: 'Type',
    type: 'select',
    required: true,
    disabled: isSystem,
    helpText: isSystem ? 'Locked: payroll relies on this system component\'s type.' : undefined,
    options: [
      { label: 'Earning', value: 'earning' },
      { label: 'Deduction', value: 'deduction' },
      { label: 'Employer Contribution', value: 'employer_contribution' },
    ],
  },
  // Gratuity/ESI/PF are the actual wage-base flags payrollCalculation.ts and
  // gratuityCalculation.ts read to decide which components count toward each
  // statutory base — genuinely need to stay editable per component. NON_PAYROLL
  // still forces all three off server-side (normalizeSalaryComponentFlags)
  // regardless of what's checked here. Include in Gross stays hidden since
  // Gross Tier alone already decides it (true for FIXED/ADDITIONAL, forced
  // off for NON_PAYROLL) and there's no legitimate per-component override.
  { name: 'includeInGratuity', label: 'Include in Gratuity', type: 'checkbox', defaultValue: false },
  { name: 'includeInEsi', label: 'Include in ESI', type: 'checkbox', defaultValue: false, helpText: 'Counts toward the ESI eligible-wage base used by payroll.' },
  { name: 'includeInPf', label: 'Include in PF', type: 'checkbox', defaultValue: false, helpText: 'Counts toward the PF eligible-wage base used by payroll.' },
  { name: 'includeInGross', label: 'Include in Gross', type: 'checkbox', defaultValue: true, hidden: true },
  { name: 'cutForLop', label: 'Cut for LOP days', type: 'checkbox', defaultValue: true, helpText: 'On: paid / deducted for payable days only. Off: the same amount every month (e.g. Medical Insurance).' },
  { name: 'isInsurance', label: 'Insurance deduction', type: 'checkbox', defaultValue: false, helpText: 'Deductions only. Comes in automatically (at the Default Amount) for employees with Insurance Applicable ticked on Job Info; payroll skips it for everyone else.' },
  { name: 'insuranceSlabs', label: 'Insurance slabs (per month)', type: 'text', placeholder: 'e.g. 1000,600', helpText: 'For the insurance deduction: the amounts HR picks from on Job Info when ticking Insurance Applicable. Payroll deducts the employee\'s slab.' },
  { name: 'fnfPayable', label: 'Include in F&F', type: 'checkbox', defaultValue: true, helpText: 'When off, this earning is skipped on Full & Final salary lines.' },
  {
    name: 'fnfProration',
    label: 'F&F proration',
    type: 'select',
    defaultValue: 'PRO_RATA',
    options: [
      { label: 'Pro-rata by payable days', value: 'PRO_RATA' },
      { label: 'Full month', value: 'FULL' },
      { label: 'Exclude', value: 'EXCLUDE' },
    ],
  },
  { name: 'fnfTaxable', label: 'F&F taxable', type: 'checkbox', defaultValue: true },
  {
    name: 'glCode',
    label: 'GL Code',
    type: 'text',
    placeholder: 'e.g. 502010101001',
    helpText: 'Finance JV (COPY-TABLE): the ledger account this component posts to. Blank = company default salary-expense GL.',
  },
  { name: 'glName', label: 'GL Name', type: 'text', placeholder: 'e.g. INDIRECT PROD. OVERHEAD SALARY' },
  {
    name: 'grossTier',
    label: 'Gross Tier',
    type: 'select',
    defaultValue: 'ADDITIONAL',
    options: [
      { label: 'Fixed', value: 'FIXED' },
      { label: 'Additional', value: 'ADDITIONAL' },
      { label: 'Non-Payroll', value: 'NON_PAYROLL' },
      { label: 'Payroll-Hidden (deducted, hidden from Salary Details)', value: 'PAYROLL_HIDDEN' },
    ],
  },
  {
    name: 'percentOfGross',
    label: 'Percentage of Gross (%)',
    type: 'number',
    placeholder: 'e.g. 40',
    helpText: 'Optional. Leave blank to enter the amount for each employee on their Salary Details.',
    showIf: (v) => v.type === 'earning' && v.grossTier === 'FIXED',
  },
  {
    name: 'defaultAmount',
    label: 'Default Amount (₹ per month)',
    type: 'number',
    placeholder: 'e.g. 500',
    helpText: 'Optional. Pre-filled when this component is added to an employee\'s salary; HR can change it for each employee. Leave blank for no suggestion.',
    showIf: (v) => !(v.type === 'earning' && v.grossTier === 'FIXED'),
  },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true, hidden: true },
  ];
}

type GrossTier = 'FIXED' | 'ADDITIONAL' | 'NON_PAYROLL' | 'PAYROLL_HIDDEN';

/** One KPI card per component type; clicking one filters the table to that type. */
const TYPE_CARDS = [
  { type: 'earning', label: 'Earnings', note: 'Added to pay', tone: 'success' },
  { type: 'deduction', label: 'Deductions', note: 'Taken from pay', tone: 'warning' },
  { type: 'employer_contribution', label: 'Employer Contributions', note: 'Company cost', tone: 'accent' },
] as const;

/** Tier labels and the hints that used to live on the raw <select>'s title. */
const GROSS_TIER_OPTIONS: readonly InlineSelectOption<GrossTier>[] = [
  { value: 'FIXED', label: 'Fixed', title: 'Fixed share of gross — set its % of gross alongside' },
  { value: 'ADDITIONAL', label: 'Additional', title: 'Paid on top of the fixed gross split' },
  { value: 'NON_PAYROLL', label: 'Non-Payroll', title: 'Never touched by payroll' },
  { value: 'PAYROLL_HIDDEN', label: 'Payroll-Hidden', title: 'Deducted in real payroll, but hidden from the Salary Details tab' },
];

const GROSS_TIER_TONE: Record<GrossTier, string> = {
  FIXED: 'var(--primary)',
  ADDITIONAL: 'var(--color-success)',
  NON_PAYROLL: 'var(--text-muted)',
  PAYROLL_HIDDEN: 'var(--color-warning)',
};

/** The eye on the active/inactive toggle (open = active). */
function EyeIcon({ open }: { open: boolean }) {
  return open ? (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  ) : (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a18.7 18.7 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  );
}

/** Cards view groups, in payslip order. */
const CARD_GROUPS = [
  { type: 'earning', label: 'Earnings', note: 'Added to pay', color: 'var(--color-success)' },
  { type: 'deduction', label: 'Deductions', note: 'Taken from pay', color: 'var(--color-warning)' },
  { type: 'employer_contribution', label: 'Employer contributions', note: 'Company cost', color: 'var(--primary)' },
] as const;

/** A colour mixed into the card background / border, for a group's tint. */
const tint = (color: string, pct: number, base = 'var(--bg-card)') => `color-mix(in srgb, ${color} ${pct}%, ${base})`;

export default function SalaryComponentsPage() {
  const toast = useToast();
  const { stats } = useModuleStats('salary-components');
  const [records, setRecords] = useState<SalaryComponentRow[]>([]);
  // Includes soft-deleted rows (unlike `records`, which drives the table) —
  // only used to seed the auto-code generator's max-suffix search, since a
  // deleted row's code still occupies the companyId+code unique constraint.
  const [allRowsIncludingDeleted, setAllRowsIncludingDeleted] = useState<SalaryComponentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [codeSortDir, setCodeSortDir] = useState<'asc' | 'desc'>('asc');
  const [tierFilter, setTierFilter] = useState<'ALL' | GrossTier>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'earning' | 'deduction' | 'employer_contribution'>('ALL');
  // Look only (Masters redesign 2026-11-28): Cards is the new default view,
  // Table is today's table unchanged. Both use the same handlers.
  const [view, setView] = useState<'cards' | 'table'>('cards');
  // Cards view's own search / status filter — the table keeps DataTable's.
  const [cardSearch, setCardSearch] = useState('');
  const [cardStatus, setCardStatus] = useState<'all' | 'active' | 'inactive'>('all');
  const [tryGross, setTryGross] = useState('30000');

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/masters/salary-components?includeInactive=true&includeDeleted=true');
      if (!res.ok) throw new Error('Failed to fetch');
      const json: { data: SalaryComponentRow[] } = await res.json();
      setAllRowsIncludingDeleted(json.data);
      setRecords(json.data.filter((r) => !r.deletedAt));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void Promise.resolve().then(fetchData);
  }, [fetchData]);

  const handleAdd = () => {
    setEditingId(null);
    setInitialValues({ isActive: true, includeInGratuity: false, includeInEsi: false, includeInPf: false, includeInGross: true, grossTier: 'ADDITIONAL', fnfPayable: true, fnfProration: 'PRO_RATA', fnfTaxable: true, cutForLop: true, isInsurance: false });
    setModalOpen(true);
  };

  const handleEdit = (row: SalaryComponentRow) => {
    setEditingId(row.id);
    setInitialValues({
      code: row.code,
      name: row.name,
      type: row.type,
      includeInGratuity: row.includeInGratuity,
      includeInEsi: row.includeInEsi,
      includeInPf: row.includeInPf,
      includeInGross: row.includeInGross,
      grossTier: row.grossTier,
      fnfPayable: row.fnfPayable,
      fnfProration: row.fnfProration,
      fnfTaxable: row.fnfTaxable,
      cutForLop: row.cutForLop ?? true,
      isInsurance: row.isInsurance ?? false,
      insuranceSlabs: row.insuranceSlabs ?? '',
      glCode: row.glCode ?? '',
      glName: row.glName ?? '',
      isActive: row.isActive,
      percentOfGross: row.percentOfGross ?? undefined,
      defaultAmount: row.defaultAmount != null ? Number(row.defaultAmount) : undefined,
    });
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const url = editingId ? `/api/masters/salary-components/${editingId}` : '/api/masters/salary-components';
    const method = editingId ? 'PUT' : 'POST';
    // Add with a blank code: generate it here — the API requires one.
    const payload = !editingId && !String(values.code ?? '').trim()
      ? { ...values, code: makeGenerateComponentCode(allRowsIncludingDeleted)(values) }
      : values;
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      throw new Error(err?.error ?? 'Save failed');
    }
    fetchData();
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/masters/salary-components/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Delete failed');
      return;
    }
    fetchData();
  };

  const setGrossTier = async (row: SalaryComponentRow, tier: 'FIXED' | 'ADDITIONAL' | 'NON_PAYROLL' | 'PAYROLL_HIDDEN') => {
    const res = await fetch(`/api/masters/salary-components/${row.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: row.code,
        name: row.name,
        type: row.type,
        isActive: row.isActive,
        includeInGratuity: row.includeInGratuity,
        includeInEsi: row.includeInEsi,
        includeInPf: row.includeInPf,
        // The tier decides Include in Gross (the field is hidden): on for Fixed / Additional,
        // off for Non-payroll; Payroll-hidden keeps what it has.
        includeInGross: tier === 'FIXED' || tier === 'ADDITIONAL' ? true : tier === 'NON_PAYROLL' ? false : row.includeInGross,
        grossTier: tier,
        fnfPayable: row.fnfPayable,
        fnfProration: row.fnfProration,
        fnfTaxable: row.fnfTaxable,
      }),
    });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Failed to update');
      return;
    }
    fetchData();
  };

  const setPercentOfGross = async (row: SalaryComponentRow, percent: string) => {
    const res = await fetch(`/api/masters/salary-components/${row.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: row.code,
        name: row.name,
        type: row.type,
        isActive: row.isActive,
        includeInGratuity: row.includeInGratuity,
        includeInEsi: row.includeInEsi,
        includeInPf: row.includeInPf,
        includeInGross: row.includeInGross,
        grossTier: row.grossTier,
        fnfPayable: row.fnfPayable,
        fnfProration: row.fnfProration,
        fnfTaxable: row.fnfTaxable,
        percentOfGross: percent === '' ? null : Number(percent),
      }),
    });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Failed to update');
      return;
    }
    fetchData();
  };

  const toggleActive = async (row: SalaryComponentRow) => {
    const res = await fetch(`/api/masters/salary-components/${row.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: row.code,
        name: row.name,
        type: row.type,
        isActive: !row.isActive,
        includeInGratuity: row.includeInGratuity,
        includeInEsi: row.includeInEsi,
        includeInPf: row.includeInPf,
        includeInGross: row.includeInGross,
        grossTier: row.grossTier,
        fnfPayable: row.fnfPayable,
        fnfProration: row.fnfProration,
        fnfTaxable: row.fnfTaxable,
      }),
    });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Failed to update');
      return;
    }
    fetchData();
  };

  const columns: Column<SalaryComponentRow>[] = [
    {
      key: 'code',
      label: (
        <button
          type="button"
          onClick={() => setCodeSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
          className="inline-flex items-center gap-1 hover:opacity-70"
          title={`Sorted ${codeSortDir === 'asc' ? 'ascending' : 'descending'} — click to reverse`}
        >
          Code
          <span aria-hidden="true">{codeSortDir === 'asc' ? '↑' : '↓'}</span>
        </button>
      ),
      className: 'font-medium',
    },
    { key: 'name', label: 'Name' },
    { key: 'type', label: 'Type', render: (r) => r.type.replace('_', ' ') },
    {
      key: 'grossTier',
      label: 'Tier',
      render: (r) => (
        <div className="flex items-center gap-2" data-tour="tier-cell">
          <InlineSelect
            value={r.grossTier as GrossTier}
            options={GROSS_TIER_OPTIONS}
            onChange={(tier) => setGrossTier(r, tier)}
            tone={GROSS_TIER_TONE[r.grossTier as GrossTier]}
            muted={r.grossTier !== 'NON_PAYROLL' && !r.includeInGross}
            ariaLabel={`Gross tier for ${r.name}`}
          />
          {/* A Fixed / Additional earning that is saved as "not in gross" is quoted in the CTC but never paid. */}
          {r.type === 'earning' && (r.grossTier === 'FIXED' || r.grossTier === 'ADDITIONAL') && !r.includeInGross && (
            <button
              type="button"
              onClick={() => setGrossTier(r, r.grossTier as 'FIXED' | 'ADDITIONAL')}
              title="This component is saved as not part of gross, so payroll never pays it. Click to count it in gross (applies to every employee whose salary has it, from the next payroll calculation)."
              className="whitespace-nowrap rounded-md border border-[var(--color-warning)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-warning)] transition hover:bg-[var(--color-warning)]/10"
            >
              Not paid — count in gross
            </button>
          )}
        </div>
      ),
    },
    {
      key: 'percentOfGross',
      label: '% of Gross / Default ₹',
      render: (r) => (
        <span data-tour="pct-cell" className="inline-block">
        {r.type === 'earning' && r.grossTier === 'FIXED' ? (
          <input
            key={`${r.id}-${r.percentOfGross ?? ''}`}
            type="number"
            min={0}
            max={100}
            step="0.01"
            defaultValue={r.percentOfGross ?? ''}
            onBlur={(e) => {
              if (e.target.value !== String(r.percentOfGross ?? '')) setPercentOfGross(r, e.target.value);
            }}
            placeholder="Manual"
            title="Optional. Leave blank to enter the amount for each employee."
            aria-label={`Percent of gross for ${r.name}`}
            className="w-16 rounded border px-1 py-0.5 text-xs"
            style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
          />
        ) : r.defaultAmount != null && Number(r.defaultAmount) > 0 ? (
          <span title="Default amount — pre-filled in New Revision, can be changed per employee" style={{ color: 'var(--text-primary)' }}>
            ₹{Number(r.defaultAmount).toLocaleString('en-IN')}
          </span>
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>—</span>
        )}
        </span>
      ),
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
    {
      key: 'actions',
      label: 'Actions',
      className: 'text-right',
      render: (r) => (
          <div className="flex items-center gap-1 justify-end" data-tour="row-actions">
            <button
              onClick={() => toggleActive(r)}
              title={r.isActive ? 'Deactivate' : 'Activate'}
              aria-label={r.isActive ? 'Deactivate' : 'Activate'}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
              style={{ color: r.isActive ? 'var(--primary)' : 'var(--text-muted)' }}
            >
              <EyeIcon open={r.isActive} />
            </button>
            <RowIconButton kind="edit" label="Edit Salary Component" onClick={() => handleEdit(r)} />
            <RowIconButton kind="delete" label="Delete Salary Component" onClick={() => setDeleteId(r.id)} />
          </div>
        ),
    },
  ];

  // Same tier/type filter and code sort the table has always used.
  const filteredSorted = [...records]
    .filter((r) => (tierFilter === 'ALL' || r.grossTier === tierFilter) && (typeFilter === 'ALL' || r.type === typeFilter))
    .sort((a, b) => (codeSortDir === 'asc' ? a.code.localeCompare(b.code) : b.code.localeCompare(a.code)));

  // Cards view only: search code/name (as the table's search does) + status.
  const cardQuery = cardSearch.trim().toLowerCase();
  const cardRows = filteredSorted.filter(
    (r) =>
      (cardStatus === 'all' || r.isActive === (cardStatus === 'active')) &&
      (!cardQuery || r.code.toLowerCase().includes(cardQuery) || r.name.toLowerCase().includes(cardQuery)),
  );

  // Try it: the active Fixed earnings with a % of gross split the monthly gross.
  const fixedSplit = records.filter((r) => r.isActive && r.type === 'earning' && r.grossTier === 'FIXED' && r.percentOfGross != null && Number(r.percentOfGross) > 0);
  const fixedPct = Math.round(fixedSplit.reduce((t, r) => t + Number(r.percentOfGross), 0) * 100) / 100;
  const grossNum = Number(tryGross) || 0;

  const filterBar = (
    <div className="flex flex-wrap items-center gap-2">
      <span data-tour="tier-filter" className="inline-flex">
      <StatusPillTabs
        idPrefix="tier"
        value={tierFilter}
        onChange={setTierFilter}
        items={[
          { value: 'ALL', label: 'All', count: records.length },
          { value: 'FIXED', label: 'Fixed', count: records.filter((r) => r.grossTier === 'FIXED').length },
          { value: 'ADDITIONAL', label: 'Additional', count: records.filter((r) => r.grossTier === 'ADDITIONAL').length },
          { value: 'NON_PAYROLL', label: 'Non-Payroll', count: records.filter((r) => r.grossTier === 'NON_PAYROLL').length },
          { value: 'PAYROLL_HIDDEN', label: 'Payroll-Hidden', count: records.filter((r) => r.grossTier === 'PAYROLL_HIDDEN').length },
        ]}
      />
      </span>
      <select
        data-tour="type-filter"
        value={typeFilter}
        onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
        aria-label="Filter by type"
        className="rounded-lg border px-2 py-1.5 text-sm"
        style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)', background: 'var(--bg-card)' }}
      >
        <option value="ALL">All types</option>
        <option value="earning">Earning</option>
        <option value="deduction">Deduction</option>
        <option value="employer_contribution">Employer contribution</option>
      </select>
    </div>
  );

  const renderCard = (r: SalaryComponentRow, accent: string) => {
    const tier = r.grossTier as GrossTier;
    const fixedEarning = r.type === 'earning' && r.grossTier === 'FIXED';
    const notPaid = r.type === 'earning' && (r.grossTier === 'FIXED' || r.grossTier === 'ADDITIONAL') && !r.includeInGross;
    const stop = (e: SyntheticEvent) => e.stopPropagation();
    const flags = [
      r.includeInPf && 'PF',
      r.includeInEsi && 'ESI',
      r.includeInGratuity && 'Gratuity',
      (r.cutForLop ?? true) && 'Cut for LOP',
      r.isInsurance && (r.insuranceSlabs ? `Insurance ${r.insuranceSlabs.split(',').join(' / ')}` : 'Insurance'),
      r.fnfPayable && 'F&F',
    ].filter(Boolean) as string[];
    // Quiet until hovered, so the row reads as text and only the tier stands out.
    const quietIcon = '!text-[var(--text-muted)]';
    return (
      <div
        key={r.id}
        role="button"
        tabIndex={0}
        onClick={() => handleEdit(r)}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            handleEdit(r);
          }
        }}
        aria-label={`Edit ${r.name}`}
        className="min-w-0 cursor-pointer rounded-xl border px-4 py-3 text-left transition hover:bg-[var(--bg-hover)] focus:outline-none focus-visible:ring-2"
        style={{ borderColor: tint(accent, 22, 'var(--border-main)'), borderLeft: `3px solid ${accent}`, backgroundColor: 'var(--bg-card)', opacity: r.isActive ? 1 : 0.6 }}
      >
        {/* One card per row (2026-12-04): line 1 = name first, then code and amount in grey — actions on the right; line 2 = tier and flags. */}
        <div className="flex items-center gap-3">
          <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <span className="truncate text-base font-semibold" style={{ color: 'var(--text-primary)' }}>{r.name}</span>
            <span className="font-mono text-xs" style={{ color: 'var(--text-muted)' }}>{r.code}</span>
            <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              {fixedEarning
                ? r.percentOfGross != null
                  ? `${Number(r.percentOfGross)}% of gross`
                  : 'Entered per employee'
                : r.defaultAmount != null && Number(r.defaultAmount) > 0
                  ? `Default ${inr(Number(r.defaultAmount))} a month`
                  : 'Entered per employee'}
            </span>
            {(r.isSystemDefined || !r.isActive) && (
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {[r.isSystemDefined ? 'System' : '', !r.isActive ? 'Inactive' : ''].filter(Boolean).join(' · ')}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-0.5" data-tour="row-actions" onClick={stop} onKeyDown={stop}>
            <button
              type="button"
              onClick={() => toggleActive(r)}
              title={r.isActive ? 'Deactivate' : 'Activate'}
              aria-label={r.isActive ? 'Deactivate' : 'Activate'}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-[var(--primary-light)] hover:!text-[var(--primary)]"
              style={{ color: 'var(--text-muted)' }}
            >
              <EyeIcon open={r.isActive} />
            </button>
            <RowIconButton kind="edit" label="Edit Salary Component" onClick={() => handleEdit(r)} className={`${quietIcon} hover:!text-[var(--primary)]`} />
            <RowIconButton kind="delete" label="Delete Salary Component" onClick={() => setDeleteId(r.id)} className={`${quietIcon} hover:!text-[var(--color-danger)]`} />
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span data-tour="tier-cell" className="inline-flex" onClick={stop} onKeyDown={stop}>
            <InlineSelect
              value={tier}
              options={GROSS_TIER_OPTIONS}
              onChange={(t) => setGrossTier(r, t)}
              tone={GROSS_TIER_TONE[tier]}
              muted={r.grossTier !== 'NON_PAYROLL' && !r.includeInGross}
              ariaLabel={`Gross tier for ${r.name}`}
            />
          </span>
          {flags.length > 0 && (
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{flags.join('  ·  ')}</span>
          )}
        </div>
        {notPaid && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setGrossTier(r, r.grossTier as 'FIXED' | 'ADDITIONAL');
            }}
            title="This component is saved as not part of gross, so payroll never pays it. Click to count it in gross (applies to every employee whose salary has it, from the next payroll calculation)."
            className="mt-2 whitespace-nowrap rounded-md border border-[var(--color-warning)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-warning)] transition hover:bg-[var(--color-warning)]/10"
          >
            Not paid — count in gross
          </button>
        )}
      </div>
    );
  };

  const side = (
    <>
      <PlainWords
        items={[
          fixedSplit.length > 0
            ? `${fixedSplit.length} Fixed earning${fixedSplit.length === 1 ? '' : 's'} share ${fixedPct}% of gross.`
            : 'No Fixed earning has a % of gross yet.',
          'Additional components pay their default ₹ (changeable per employee).',
          'Non-payroll shows in CTC only; Payroll-hidden is paid or deducted but hidden from Salary Details.',
          'Click a card to edit it; the eye turns it on or off.',
        ]}
      />
      <TryIt note="Example only — split by the active Fixed earnings' % of gross. Nothing is saved.">
        <TryInput label="Monthly gross" prefix="₹" value={tryGross} onChange={setTryGross} />
        <div className="pt-1">
          {fixedSplit.map((r) => (
            <CalcRow key={r.id} label={`${r.name} (${Number(r.percentOfGross)}%)`} value={inr((grossNum * Number(r.percentOfGross)) / 100)} />
          ))}
          {fixedSplit.length > 0 && fixedPct < 100 && (
            <CalcRow label={`Not split (${Math.round((100 - fixedPct) * 100) / 100}%)`} value={inr((grossNum * (100 - fixedPct)) / 100)} />
          )}
          <CalcRow label="Gross" value={inr(grossNum)} strong />
        </div>
        {fixedPct > 100 && (
          <p className="text-xs" style={{ color: 'var(--color-danger)' }}>The Fixed shares add up to {fixedPct}%, more than 100%.</p>
        )}
      </TryIt>
    </>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>
          Salary Components
        </h1>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <div className="inline-flex overflow-hidden rounded-lg border text-sm" style={{ borderColor: 'var(--border-main)' }} role="group" aria-label="View">
            {(['cards', 'table'] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                aria-pressed={view === v}
                className="px-3 py-1.5 font-medium transition"
                style={view === v ? { backgroundColor: 'var(--primary)', color: '#fff' } : { backgroundColor: 'var(--bg-card)', color: 'var(--text-secondary)' }}
              >
                {v === 'cards' ? 'Cards' : 'Table'}
              </button>
            ))}
          </div>
          <PageTour tourId="masters.salary-components" steps={TOUR_STEPS} ready={!loading} />
          <button
            onClick={handleAdd}
            data-tour="add"
            className="rounded-lg px-4 py-2 text-sm font-medium text-white transition hover:opacity-90"
            style={{ backgroundColor: 'var(--primary)' }}
          >
            + Add Component
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div data-tour="kpis">
        <KPIGrid columns={4}>
          <KPICard
            label="Total Components"
            value={records.length || stats.total}
            tone="info"
            subtitle={`${records.filter((r) => r.isActive).length} active · ${records.filter((r) => !r.isActive).length} inactive`}
            action={typeFilter !== 'ALL' ? { label: 'Show all', onClick: () => setTypeFilter('ALL') } : undefined}
          />
          {TYPE_CARDS.map((card) => {
            const ofType = records.filter((r) => r.type === card.type);
            const showing = typeFilter === card.type;
            return (
              <KPICard
                key={card.type}
                label={card.label}
                value={ofType.length}
                tone={card.tone}
                highlight={showing}
                subtitle={`${card.note} · ${ofType.filter((r) => r.isActive).length} active`}
                action={{ label: showing ? 'Show all' : 'Show only these', onClick: () => setTypeFilter(showing ? 'ALL' : card.type) }}
              />
            );
          })}
        </KPIGrid>
      </div>

      <WithSide side={side}>
      {view === 'table' ? (
      <DataTable
        variant="card"
        clientPaging
        columns={columns}
        data={filteredSorted}
        loading={loading}
        emptyMessage="No salary components match."
        searchPlaceholder="Search code or name..."
        statusFilterKey="isActive"
        filtersLead
        filters={filterBar}
      />
      ) : (
        <div className="space-y-4 rounded-xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          <div className="flex flex-wrap items-center gap-2">
            {filterBar}
            <span className="flex-1" />
            <input
              type="search"
              value={cardSearch}
              onChange={(e) => setCardSearch(e.target.value)}
              placeholder="Search code or name..."
              aria-label="Search code or name"
              className="w-full min-w-0 rounded-lg border px-3 py-1.5 text-sm sm:w-56"
              style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)', background: 'var(--bg-card)' }}
            />
            <select
              value={cardStatus}
              onChange={(e) => setCardStatus(e.target.value as typeof cardStatus)}
              aria-label="Filter by status"
              className="rounded-lg border px-2 py-1.5 text-sm"
              style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)', background: 'var(--bg-card)' }}
            >
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
          {loading ? (
            <p className="py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</p>
          ) : cardRows.length === 0 ? (
            <p className="py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>No salary components match.</p>
          ) : (
            [...CARD_GROUPS, { type: 'other', label: 'Other', note: '', color: 'var(--text-muted)' }].map((g) => {
              // 'other' catches any type outside the three, so no row is ever hidden.
              const rows = cardRows.filter((r) => (g.type === 'other' ? !CARD_GROUPS.some((c) => c.type === r.type) : r.type === g.type));
              if (rows.length === 0) return null;
              // Each group in its own tinted box: green earnings, amber deductions, purple employer contributions.
              return (
                <section
                  key={g.type}
                  className="min-w-0 overflow-hidden rounded-2xl border"
                  style={{ borderColor: tint(g.color, 30, 'var(--border-main)'), backgroundColor: tint(g.color, 4) }}
                >
                  <header
                    className="flex items-center justify-between gap-3 border-b px-4 py-2.5"
                    style={{ borderColor: tint(g.color, 25, 'var(--border-main)'), backgroundColor: tint(g.color, 12) }}
                  >
                    <h2 className="flex items-center gap-2 text-sm font-semibold" style={{ color: g.color }}>
                      <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: g.color }} aria-hidden="true" />
                      {g.label}
                      <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ backgroundColor: tint(g.color, 18), color: g.color }}>
                        {rows.length}
                      </span>
                    </h2>
                    {g.note && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{g.note}</span>}
                  </header>
                  <div className="space-y-2 p-3">{rows.map((r) => renderCard(r, g.color))}</div>
                </section>
              );
            })
          )}
        </div>
      )}
      </WithSide>

      <FormModal
        title={editingId ? 'Edit Salary Component' : 'Add Salary Component'}
        fields={buildFields(editingId !== null, records.find((r) => r.id === editingId)?.isSystemDefined ?? false)}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'}
        layout="two-column"
      >
        {/* Plays the first time the form opens; the page's Tutorial switch turns it off too. */}
        <PageTour
          tourId="masters.salary-components.form"
          onOffId="masters.salary-components"
          steps={FORM_TOUR_STEPS}
          variant="replay-link"
        />
      </FormModal>

      <ConfirmDialog
        title="Delete Salary Component"
        message={
          records.find((r) => r.id === deleteId)?.isSystemDefined
            ? 'This is a system component — payroll looks it up by code, so anything that relies on it stops working until it is added back. Delete it permanently? It cannot be deleted while a salary structure, CTC or payslip still uses it.'
            : 'Delete this component permanently? This cannot be undone. It cannot be deleted while a salary structure, CTC or payslip still uses it.'
        }
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
