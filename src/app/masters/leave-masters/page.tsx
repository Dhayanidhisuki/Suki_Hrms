'use client';

/**
 * Leave Policy (was Leave Masters) — one page for every leave rule: how a
 * leave type is credited, who can take it, how it is applied, what happens to
 * unused days and when it is paid in cash. Comp-off's policy and the company's
 * leave cash rate live here too (their old pages redirect here).
 *
 * The switch for the new rules is "Rules apply from" (LeaveMaster.
 * policyEffectiveFrom): blank = the type behaves exactly as before this page;
 * see src/lib/leave/policy.ts for what each rule does.
 */

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { PageHeader, Button, Alert, FormModal, ConfirmDialog, SectionCard, useToast, type FieldDef } from '@/components/ui';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { codeField, AUTO_CODE_HELP } from '@/components/ui/codeField';
import { Label, Hint, NumberUnit, Select, ChoiceCards, TickRow, Pills, Box, Segmented } from '@/components/leave-policy/controls';
import { joinYearCredit, compOffDaysForMinutes, policyActive } from '@/lib/leave/policy';
import { OFF_BEFORE_SAME_MONTH } from '@/lib/compOffRules';
import SandwichPreviewButton, { type PreviewType } from '@/components/leave-policy/SandwichPreview';
import { useMastersPermissions } from '@/hooks/useMastersPermissions';
import {
  DEFAULT_SANDWICH_RULE,
  HOLIDAY_RULES,
  HOLIDAY_RULE_LABEL,
  MIXED_TYPES_LABEL,
  MIXED_TYPES_RULES,
  toSandwichRule,
  type HolidayRule,
  type MixedTypesRule,
  type SandwichRule,
} from '@/lib/leave/sandwichRules';

type Row = Record<string, unknown> & { id: number; code: string; name: string; isActive: boolean };
type Opt = { value: string; label: string };

type CreditKind = 'FIXED' | 'EARNED' | 'MANUAL' | 'NONE';
type Freq = 'ANNUAL' | 'QUARTERLY' | 'MONTHLY';

/** Everything the editor holds, as strings/booleans for the inputs. '' = blank. */
interface Form {
  name: string;
  description: string;
  isActive: boolean;
  credit: CreditKind;
  freq: Freq;
  perPeriod: string;
  earnPer: string;
  earnMax: string;
  joinRule: 'PRORATA_DAYS' | 'FULL_PERIOD' | 'NO_CREDIT_FIRST_PERIOD';
  cutOffDay: string;
  rounding: string;
  minServiceDays: string;
  probation: 'YES' | 'NO' | 'LIMIT';
  probationMaxDays: string;
  gender: 'ALL' | 'MALE' | 'FEMALE';
  empTypes: string[];
  categories: string[];
  units: string[];
  halfDay: boolean;
  minPerReq: string;
  maxPerReq: string;
  maxPerMonth: string;
  docBeyond: string;
  noticeDays: string;
  noticeAction: 'WARN' | 'BLOCK';
  backDated: boolean;
  backDays: string;
  sandwich: boolean;
  negative: 'BLOCK' | 'LIMIT' | 'LOP';
  negativeLimit: string;
  maxBalance: string;
  carry: boolean;
  carryMax: string;
  yearEndPay: boolean;
  yearEndPayMax: string;
  payLapsed: boolean;
  payLapsedMax: string;
  cashOnRequest: boolean;
  payAtExit: boolean;
  exitMax: string;
  effectiveFrom: string;
}

const num = (v: unknown) => (v === null || v === undefined || v === '' ? '' : String(Number(v)));
const orNull = (v: string) => (v.trim() === '' ? null : Number(v));
const csv = (v: unknown) => (typeof v === 'string' && v.trim() ? v.split(',').map((x) => x.trim()).filter(Boolean) : []);
const ymd = (v: unknown) => (v ? String(v).slice(0, 10) : '');
const r2 = (n: number) => Math.round(n * 100) / 100;
const PERIODS: Record<Freq, number> = { ANNUAL: 1, QUARTERLY: 4, MONTHLY: 12 };
const isCompOff = (r: Row | undefined) => r?.code === 'COMPOFF';

function firstOfNextMonth(): string {
  const ist = new Date(Date.now() + 330 * 60 * 1000);
  const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + 1, 1));
  return d.toISOString().slice(0, 10);
}

function toForm(r: Row): Form {
  const paid = r.isPaid !== false;
  const accrual = String(r.accrualType ?? 'FIXED_ANNUAL');
  const credit: CreditKind = !paid || accrual === 'NONE' ? 'NONE' : accrual === 'EARNED_PER_DAYS_WORKED' ? 'EARNED' : accrual === 'MANUAL' ? 'MANUAL' : 'FIXED';
  const freq: Freq = r.accrualBasis === 'MONTHLY' || r.accrualBasis === 'QUARTERLY' ? (r.accrualBasis as Freq) : 'ANNUAL';
  return {
    name: r.name,
    description: String(r.description ?? ''),
    isActive: r.isActive,
    credit,
    freq,
    perPeriod: num(r2(Number(r.defaultAnnualDays ?? 0) / PERIODS[freq])),
    earnPer: num(r.daysWorkedPerAccrualUnit),
    earnMax: num(r.annualCeilingDays),
    joinRule: (r.midPeriodJoinRule as Form['joinRule']) ?? 'FULL_PERIOD',
    cutOffDay: num(r.cutOffDay ?? 15),
    rounding: String(r.roundingRule ?? 'NEAREST_HALF'),
    minServiceDays: num(r.minServiceDays),
    probation: r.probationEligible === false ? 'NO' : r.probationMaxDays != null ? 'LIMIT' : 'YES',
    probationMaxDays: num(r.probationMaxDays),
    gender: (String(r.applicableGender ?? 'ALL').toUpperCase() as Form['gender']) || 'ALL',
    empTypes: csv(r.applicableEmployeeTypes),
    categories: csv(r.applicableCategoryIds),
    units: csv(r.applicableUnitIds),
    halfDay: r.halfDayAllowed !== false,
    minPerReq: num(r.minDaysPerApplication),
    maxPerReq: num(r.maxDaysPerApplication),
    maxPerMonth: num(r.maxDaysPerMonth),
    docBeyond: num(r.documentRequiredBeyondDays),
    noticeDays: num(r.noticeDays),
    noticeAction: r.noticeAction === 'BLOCK' ? 'BLOCK' : 'WARN',
    backDated: r.backDatedAllowed !== false,
    backDays: num(r.backDatedLimitDays),
    sandwich: paid ? r.sandwichPaid === true : r.countSandwichedNonWorking !== false,
    negative: r.negativeMode === 'LIMIT' || r.negativeMode === 'LOP' ? r.negativeMode : 'BLOCK',
    negativeLimit: num(r.negativeLimitDays),
    maxBalance: num(r.maxBalanceDays),
    carry: r.carryForwardAllowed === true,
    carryMax: num(r.carryForwardMaxDays),
    yearEndPay: r.yearEndPay === true,
    yearEndPayMax: num(r.yearEndPayMaxDays),
    payLapsed: r.isEncashable === true,
    payLapsedMax: num(r.maxEncashableDaysPerYear),
    cashOnRequest: r.encashOnRequest === true,
    payAtExit: r.payAtExit === true,
    exitMax: num(r.maxEncashableDaysAtExit),
    effectiveFrom: ymd(r.policyEffectiveFrom),
  };
}

function toPayload(row: Row, f: Form, effectiveFrom: string | null) {
  const unpaid = f.credit === 'NONE';
  const fixed = f.credit === 'FIXED';
  const periodic = fixed && f.freq !== 'ANNUAL';
  const lapses = periodic && !f.carry;
  return {
    code: row.code,
    name: f.name.trim(),
    description: f.description.trim() || null,
    isActive: f.isActive,
    isPaid: !unpaid,
    accrualType: unpaid ? 'NONE' : f.credit === 'EARNED' ? 'EARNED_PER_DAYS_WORKED' : f.credit === 'MANUAL' ? 'MANUAL' : 'FIXED_ANNUAL',
    accrualBasis: fixed ? f.freq : null,
    defaultAnnualDays: fixed ? r2((Number(f.perPeriod) || 0) * PERIODS[f.freq]) : 0,
    daysWorkedPerAccrualUnit: f.credit === 'EARNED' ? orNull(f.earnPer) : null,
    annualCeilingDays: f.credit === 'EARNED' ? orNull(f.earnMax) : null,
    midPeriodJoinRule: fixed && !periodic ? f.joinRule : null,
    cutOffDay: orNull(f.cutOffDay),
    roundingRule: f.rounding,
    minServiceDays: orNull(f.minServiceDays),
    probationEligible: f.probation !== 'NO',
    probationMaxDays: f.probation === 'LIMIT' ? orNull(f.probationMaxDays) : null,
    applicableGender: f.gender,
    applicableEmployeeTypes: f.empTypes.join(',') || null,
    applicableCategoryIds: f.categories.join(',') || null,
    applicableUnitIds: f.units.join(',') || null,
    halfDayAllowed: f.halfDay,
    minDaysPerApplication: orNull(f.minPerReq),
    maxDaysPerApplication: orNull(f.maxPerReq),
    maxDaysPerMonth: orNull(f.maxPerMonth),
    documentRequiredBeyondDays: orNull(f.docBeyond),
    noticeDays: orNull(f.noticeDays),
    noticeAction: f.noticeAction,
    backDatedAllowed: f.backDated,
    backDatedLimitDays: f.backDated ? orNull(f.backDays) : null,
    // Unpaid leave keeps its own sandwich switch; paid leave has the new one.
    countSandwichedNonWorking: unpaid ? f.sandwich : row.countSandwichedNonWorking !== false,
    sandwichPaid: !unpaid && f.sandwich,
    negativeMode: unpaid || isCompOff(row) ? null : f.negative,
    negativeLimitDays: f.negative === 'LIMIT' ? orNull(f.negativeLimit) : null,
    maxBalanceDays: unpaid ? null : orNull(f.maxBalance),
    carryForwardAllowed: !unpaid && !isCompOff(row) && f.carry,
    carryForwardMaxDays: !unpaid && f.carry ? orNull(f.carryMax) : null,
    yearEndPay: !unpaid && !periodic && !isCompOff(row) && f.yearEndPay,
    yearEndPayMaxDays: f.yearEndPay ? orNull(f.yearEndPayMax) : null,
    isEncashable: lapses && f.payLapsed,
    maxEncashableDaysPerYear: lapses && f.payLapsed ? orNull(f.payLapsedMax) : null,
    encashOnRequest: !unpaid && !isCompOff(row) && f.credit !== 'MANUAL' && !lapses && f.cashOnRequest,
    payAtExit: !unpaid && !isCompOff(row) && f.payAtExit,
    maxEncashableDaysAtExit: f.payAtExit ? orNull(f.exitMax) : null,
    policyEffectiveFrom: effectiveFrom,
  };
}

/** "In plain words" — what the saved rules mean, one line each. */
function summary(row: Row, f: Form, co: CompOffPolicy | null): string[] {
  const L: string[] = [];
  const n = (s: string) => Number(s);
  if (f.credit === 'NONE') L.push('Unpaid — salary is cut for each day taken.');
  if (f.credit === 'FIXED') {
    const per = { ANNUAL: 'a year, credited on 1 Jan', QUARTERLY: 'a quarter', MONTHLY: 'a month' }[f.freq];
    L.push(`${f.perPeriod || 0} day(s) ${per}.`);
    if (f.freq === 'ANNUAL') {
      if (f.joinRule === 'PRORATA_DAYS') L.push(`Joiners get days × months left ÷ 12 (join month counts if joined by the ${f.cutOffDay || 31}th).`);
      if (f.joinRule === 'NO_CREDIT_FIRST_PERIOD') L.push('Joiners get nothing in the year they join.');
    }
  }
  if (f.credit === 'EARNED') L.push(`1 day for every ${f.earnPer || '?'} days worked${f.earnMax ? `, at most ${f.earnMax} a year` : ''}.`);
  if (f.credit === 'MANUAL' && isCompOff(row)) {
    const slabs = co?.hourSlabs ? safeSlabs(co.hourSlabs) : null;
    L.push(slabs?.length ? `Earned for work on a week-off or holiday: ${slabs.map(([h, d]) => `${h} h = ${d}`).join(', ')} day.` : 'Earned for work on a week-off or holiday: 1 day per qualifying day.');
  } else if (f.credit === 'MANUAL') L.push('Credited only when HR or an approval adds days.');
  if (n(f.minServiceDays)) L.push(`Can be taken after ${f.minServiceDays} days of service.`);
  L.push(f.probation === 'NO' ? 'Not during probation.' : f.probation === 'LIMIT' ? `Up to ${f.probationMaxDays || 0} day(s) during probation.` : 'Allowed during probation.');
  if (f.credit !== 'NONE') {
    L.push(f.halfDay ? 'Half day allowed.' : 'Full days only.');
    if (n(f.noticeDays)) L.push(`Apply ${f.noticeDays} day(s) before — ${f.noticeAction === 'BLOCK' ? 'later is refused' : 'later is allowed but flagged'}.`);
    if (!f.backDated) L.push('Not for past dates.');
    else if (f.backDays) L.push(`Past dates up to ${f.backDays} day(s) back.`);
  }
  L.push(f.sandwich ? 'Week-offs/holidays between two leave days are counted.' : 'Week-offs/holidays inside the leave are not counted.');
  if (f.credit !== 'NONE' && !isCompOff(row)) {
    L.push({ BLOCK: 'Cannot go below 0.', LIMIT: `Can go down to −${f.negativeLimit || 0}.`, LOP: 'Extra days become LOP.' }[f.negative]);
    if (f.maxBalance) L.push(`Holds at most ${f.maxBalance} days.`);
    const periodic = f.credit === 'FIXED' && f.freq !== 'ANNUAL';
    if (periodic) L.push(f.carry ? 'Unused days carry to the next period.' : `Unused days lapse each period${f.payLapsed ? ' and are paid in salary' : ''}.`);
    else {
      const ye: string[] = [];
      if (f.carry) ye.push(`carry ${f.carryMax || 'all'}`);
      if (f.yearEndPay) ye.push(`pay ${f.yearEndPayMax || 'all'} in salary`);
      L.push(`Year end: ${ye.length ? `${ye.join(', then ')}, the rest lapses` : 'all unused days lapse'}.`);
    }
    if (f.cashOnRequest) L.push('Employee can ask for cash.');
    if (f.payAtExit) L.push(`Balance paid at exit${f.exitMax ? ` (up to ${f.exitMax})` : ''}.`);
  }
  if (isCompOff(row)) {
    L.push(co?.useWithinDays ? `Use within ${co.useWithinDays} days, then it lapses.` : 'Never expires.');
    if (co?.offBeforeDays != null) {
      L.push(
        co.offBeforeDays === OFF_BEFORE_SAME_MONTH
          ? 'Date off from the 1st of the month worked.'
          : co.offBeforeDays === 0
            ? 'Date off only on or after the day worked.'
            : `Date off up to ${co.offBeforeDays} days before the day worked.`,
      );
    }
  }
  return L;
}

function safeSlabs(json: string): [number, number][] | null {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.map((r) => [Number(r[0]), Number(r[1])] as [number, number]) : null;
  } catch {
    return null;
  }
}

interface CompOffPolicy {
  minQualifyingHours: number;
  qualifyingDayTypes: string;
  requiresApproval: boolean;
  autoCreditOnApproval: boolean;
  expiryMonths: number;
  allowEncashment: boolean;
  encashmentRatePerDay: number | null;
  useWithinDays: number | null;
  offBeforeDays: number | null;
  requestCloseDays: number;
  unusedAction: string;
  encashRateBasis: string;
  hourSlabs: string | null;
  isActive: boolean;
}

interface CashConfig {
  calculationBasis: string;
  denominator: number;
  minServiceMonths: number;
  maxEncashableDays: number;
  includeEarnedOnly: boolean;
  prorateByLop: boolean;
  isActive: boolean;
}

const STEPS = [
  { k: '1', label: 'Credit' },
  { k: '2', label: 'Who can take it' },
  { k: '3', label: 'Applying' },
  { k: '4', label: 'Unused days' },
  { k: '5', label: 'Cash' },
] as const;

const addFields: FieldDef[] = [
  codeField({ helpText: `e.g. SL. ${AUTO_CODE_HELP}` }),
  { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'e.g. Sick Leave' },
  {
    name: 'leaveCategory',
    label: 'Paid or unpaid?',
    type: 'select',
    required: true,
    span: 'full',
    options: [
      { label: 'Paid leave — has a balance', value: 'PAID' },
      { label: 'Unpaid leave (Loss of Pay) — no balance', value: 'UNPAID' },
    ],
  },
];

export default function LeavePolicyPageWrapper() {
  return (
    <Suspense fallback={null}>
      <LeavePolicyPage />
    </Suspense>
  );
}

function LeavePolicyPage() {
  const toast = useToast();
  const params = useSearchParams();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selId, setSelId] = useState<number | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [step, setStep] = useState<string>(params.get('step') ?? '1');
  const [saving, setSaving] = useState(false);
  const [co, setCoState] = useState<CompOffPolicy | null>(null);
  const [cash, setCashState] = useState<CashConfig | null>(null);
  // Only what HR actually edited is saved — an untouched company never gets a
  // comp-off / cash-rate row written just by saving a leave type.
  const [coDirty, setCoDirty] = useState(false);
  const [cashDirty, setCashDirty] = useState(false);
  const setCo = (c: CompOffPolicy) => { setCoState(c); setCoDirty(true); };
  const setCash = (c: CashConfig) => { setCashState(c); setCashDirty(true); };
  const [empTypes, setEmpTypes] = useState<Opt[]>([]);
  const [categories, setCategories] = useState<Opt[]>([]);
  const [units, setUnits] = useState<Opt[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [deactivateOpen, setDeactivateOpen] = useState(false);
  const [tryValue, setTryValue] = useState('');
  const [creditOpen, setCreditOpen] = useState(false);
  // Active leave types for the sandwich preview, each with its saved own tick as it stands today.
  const previewTypes = useMemo<PreviewType[]>(
    () =>
      rows
        .filter((r) => r.isActive)
        .map((r) => {
          const isPaid = r.isPaid !== false;
          const from = r.policyEffectiveFrom ? new Date(String(r.policyEffectiveFrom)) : null;
          return {
            id: r.id,
            code: r.code,
            name: r.name,
            isPaid,
            countsSandwich: isPaid ? r.sandwichPaid === true && policyActive({ policyEffectiveFrom: from }, new Date()) : r.countSandwichedNonWorking !== false,
          };
        }),
    [rows]
  );
  const [crediting, setCrediting] = useState(false);

  const sel = rows.find((r) => r.id === selId);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));

  // State is only set after the first await, so calling this from the mount
  // effect does not cascade renders.
  const load = useCallback(async (keepId?: number) => {
    try {
      const [lm, cop, enc, et, cat, un] = await Promise.all([
        fetch('/api/masters/leave-masters?page=1&limit=500').then((r) => (r.ok ? r.json() : Promise.reject(new Error('Failed to load leave types')))),
        fetch('/api/masters/comp-off-policy').then((r) => (r.ok ? r.json() : null)),
        fetch('/api/masters/leave-encashment-config').then((r) => (r.ok ? r.json() : null)),
        fetch('/api/masters/employee-types?page=1&limit=500').then((r) => (r.ok ? r.json() : { data: [] })),
        fetch('/api/masters/categories?page=1&limit=500').then((r) => (r.ok ? r.json() : { data: [] })),
        fetch('/api/masters/units?page=1&limit=500').then((r) => (r.ok ? r.json() : { data: [] })),
      ]);
      setError(null);
      const list: Row[] = (lm.data as Row[]).sort((a, b) => Number(a.displayOrder ?? 999) - Number(b.displayOrder ?? 999) || a.code.localeCompare(b.code));
      setRows(list);
      setCoState(cop);
      setCashState(enc);
      setCoDirty(false);
      setCashDirty(false);
      setEmpTypes((et.data ?? []).filter((x: Row) => x.isActive !== false).map((x: Row) => ({ value: String(x.code), label: String(x.name) })));
      setCategories((cat.data ?? []).filter((x: Row) => x.isActive !== false).map((x: Row) => ({ value: String(x.id), label: String(x.name) })));
      setUnits((un.data ?? []).filter((x: Row) => x.isActive !== false).map((x: Row) => ({ value: String(x.id), label: String(x.name) })));
      const wantCode = params.get('type');
      const next = list.find((r) => r.id === keepId) ?? (wantCode ? list.find((r) => r.code === wantCode) : undefined) ?? list.find((r) => r.isActive && r.isPaid !== false && r.code !== 'COMPOFF') ?? list.find((r) => r.isActive) ?? list[0];
      if (next) {
        setSelId(next.id);
        setForm(toForm(next));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, [params]);

  useEffect(() => {
    // Fetch on mount; state is set only after the requests return.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const pick = (r: Row) => {
    setSelId(r.id);
    setForm(toForm(r));
    setTryValue('');
  };

  const save = async (opts: { turnOff?: boolean } = {}) => {
    if (!sel || !form) return;
    if (!form.name.trim()) return toast.error('Enter a name');
    if (form.credit === 'EARNED' && !(Number(form.earnPer) > 0)) return toast.error('Enter how many days worked earn 1 day');
    const eff = opts.turnOff ? null : form.effectiveFrom || firstOfNextMonth();
    setSaving(true);
    try {
      const res = await fetch(`/api/masters/leave-masters/${sel.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(toPayload(sel, form, eff)),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Save failed');
      if (isCompOff(sel) && co && coDirty) {
        const r2res = await fetch('/api/masters/comp-off-policy', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(co) });
        const b2 = await r2res.json().catch(() => ({}));
        if (!r2res.ok) throw new Error(b2.error ?? 'Comp-off policy save failed');
      }
      if (cash && cashDirty) {
        const r3 = await fetch('/api/masters/leave-encashment-config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cash) });
        const b3 = await r3.json().catch(() => ({}));
        if (!r3.ok) throw new Error(b3.error ?? 'Cash rate save failed');
      }
      toast.success(opts.turnOff ? `${form.name}: new rules switched off — it works as before` : `${form.name} saved — rules apply from ${fmtDate(eff!)}`);
      await load(sel.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const addType = async (values: Record<string, string | number | boolean>) => {
    const unpaid = values.leaveCategory === 'UNPAID';
    const res = await fetch('/api/masters/leave-masters', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(String(values.code ?? '').trim() ? { code: String(values.code).trim() } : {}),
        name: values.name,
        isPaid: !unpaid,
        accrualType: unpaid ? 'NONE' : 'FIXED_ANNUAL',
        defaultAnnualDays: 0,
        carryForwardAllowed: false,
        isActive: true,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error ?? 'Could not add the leave type');
    toast.success(`${body.name} added — set its rules and save`);
    await load(body.id);
  };

  const deactivate = async () => {
    if (!sel) return;
    const res = await fetch(`/api/masters/leave-masters/${sel.id}`, { method: 'DELETE' });
    if (!res.ok) {
      const b = await res.json().catch(() => ({}));
      toast.error(b.error ?? 'Could not remove');
      return;
    }
    toast.success(`${sel.name} removed`);
    await load();
  };

  const runCredit = async () => {
    setCrediting(true);
    try {
      const year = new Date(Date.now() + 330 * 60 * 1000).getUTCFullYear();
      const res = await fetch('/api/workforce/leave/accrual', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ year }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'Credit run failed');
      toast.success(`Credited ${data.employeesProcessed} employee(s) for ${data.year} — ${data.balancesWritten} balance row(s) written.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Credit run failed');
    } finally {
      setCrediting(false);
    }
  };

  const plain = useMemo(() => (sel && form ? summary(sel, form, co) : []), [sel, form, co]);

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Workforce" />
      <PageHeader
        eyebrow="Masters · Time & Attendance"
        title="Leave Policy"
        description="One place for every leave rule — how it is credited, who can take it, how to apply, what happens to unused days and cash."
        actions={<Button variant="secondary" onClick={() => setCreditOpen(true)} disabled={crediting}>{crediting ? 'Crediting…' : 'Run credit now'}</Button>}
      />

      {error && (
        <Alert tone="danger">
          <div className="flex items-center justify-between gap-3">
            <span>{error}</span>
            <Button size="xs" onClick={() => load()}>Retry</Button>
          </div>
        </Alert>
      )}

      <SandwichRuleCard types={previewTypes} />

      <div className="grid gap-4 xl:grid-cols-[240px_minmax(0,1fr)_300px] lg:grid-cols-[220px_minmax(0,1fr)]">
        {/* Leave types */}
        <div className="min-w-0 rounded-2xl border p-2 lg:self-start" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          <div className="flex gap-1.5 overflow-x-auto lg:block lg:space-y-1">
            {loading && rows.length === 0 && <div className="p-3 text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</div>}
            {rows.map((r) => {
              const on = r.id === selId;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => pick(r)}
                  className="flex flex-none items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left lg:w-full"
                  style={{ borderColor: on ? 'var(--primary-subtle)' : 'transparent', backgroundColor: on ? 'var(--primary-light)' : 'transparent', opacity: r.isActive ? 1 : 0.55 }}
                >
                  <span
                    className="grid h-9 min-w-11 flex-none place-items-center rounded-lg px-1.5 text-[10px] font-semibold"
                    style={on ? { backgroundColor: 'var(--primary)', color: '#fff' } : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
                  >
                    {r.code.slice(0, 8)}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{r.name}</span>
                    <span className="block truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {r.policyEffectiveFrom ? `Rules from ${fmtDate(ymd(r.policyEffectiveFrom))}` : 'Working as before'}
                      {r.isActive ? '' : ' · inactive'}
                    </span>
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="flex-none whitespace-nowrap rounded-xl border border-dashed px-3 py-2 text-sm lg:mt-1 lg:w-full"
              style={{ borderColor: 'var(--border-main)', color: 'var(--primary)' }}
            >
              + Add leave type
            </button>
          </div>
        </div>

        {/* Editor */}
        {sel && form ? (
          <div className="min-w-0 overflow-hidden rounded-2xl border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
            <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>
              <span className="grid h-9 min-w-11 place-items-center rounded-lg px-1.5 text-[10px] font-semibold" style={{ backgroundColor: 'var(--primary)', color: '#fff' }}>{sel.code.slice(0, 8)}</span>
              <input
                aria-label="Leave type name"
                value={form.name}
                onChange={(e) => set('name', e.target.value)}
                className="min-w-0 flex-1 bg-transparent text-base font-semibold outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
              <span className="rounded-full px-2.5 py-0.5 text-xs" style={form.credit === 'NONE' ? { backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning-text)' } : { backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success-text)' }}>
                {form.credit === 'NONE' ? 'Unpaid' : 'Paid'}
              </span>
              <label className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                <input type="checkbox" checked={form.isActive} onChange={(e) => set('isActive', e.target.checked)} style={{ accentColor: 'var(--primary)' }} /> Active
              </label>
            </div>

            <div className="flex gap-1 overflow-x-auto border-b px-2" style={{ borderColor: 'var(--border-main)' }} role="tablist">
              {STEPS.map((s) => {
                const on = s.k === step;
                return (
                  <button
                    key={s.k}
                    role="tab"
                    aria-selected={on}
                    type="button"
                    onClick={() => setStep(s.k)}
                    className="whitespace-nowrap border-b-2 px-3 py-2.5 text-sm"
                    style={{ borderColor: on ? 'var(--primary)' : 'transparent', color: on ? 'var(--primary)' : 'var(--text-muted)', fontWeight: on ? 600 : 400 }}
                  >
                    <span className="mr-1.5 inline-grid h-5 w-5 place-items-center rounded-full text-[10px]" style={on ? { backgroundColor: 'var(--primary)', color: '#fff' } : { backgroundColor: 'var(--bg-subtle)' }}>{s.k}</span>
                    {s.label}
                  </button>
                );
              })}
            </div>

            <div className="p-4 sm:p-5">
              {step === '1' && <CreditStep row={sel} f={form} set={set} co={co} setCo={setCo} />}
              {step === '2' && <WhoStep f={form} set={set} empTypes={empTypes} categories={categories} units={units} />}
              {step === '3' && <ApplyStep row={sel} f={form} set={set} />}
              {step === '4' && <UnusedStep row={sel} f={form} set={set} co={co} setCo={setCo} />}
              {step === '5' && <CashStep row={sel} f={form} set={set} co={co} setCo={setCo} cash={cash} setCash={setCash} />}
            </div>

            <div className="flex flex-wrap items-center gap-3 border-t px-4 py-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
              <div className="min-w-[220px] flex-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                <label className="flex flex-wrap items-center gap-2">
                  <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>Rules apply from</span>
                  <input
                    type="date"
                    value={form.effectiveFrom || firstOfNextMonth()}
                    onChange={(e) => set('effectiveFrom', e.target.value)}
                    className="rounded-lg border px-2 py-1 text-xs"
                    style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
                  />
                </label>
                <div className="mt-1">
                  {sel.policyEffectiveFrom
                    ? 'Leave dated before this keeps the old handling.'
                    : 'Not switched on yet — until you save, this leave type works exactly as before.'}
                  {sel.policyEffectiveFrom ? (
                    <button type="button" className="ml-2 underline" onClick={() => save({ turnOff: true })} disabled={saving}>Switch off</button>
                  ) : null}
                </div>
              </div>
              <Button variant="secondary" onClick={() => void load(sel.id)}>Reset</Button>
              <Button variant="secondary" onClick={() => setDeactivateOpen(true)}>Remove</Button>
              <Button variant="primary" onClick={() => save()} loading={saving}>Save {form.name}</Button>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border p-6 text-sm" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>{loading ? 'Loading…' : 'Add a leave type to start.'}</div>
        )}

        {/* Side */}
        {sel && form && (
          <div className="min-w-0 space-y-4 lg:col-span-2 xl:col-span-1">
            <div className="rounded-2xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
              <div className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>In plain words</div>
              <ul className="list-disc space-y-1.5 pl-4 text-sm" style={{ color: 'var(--text-secondary)' }}>
                {plain.map((l) => <li key={l}>{l}</li>)}
              </ul>
            </div>
            <TryIt row={sel} f={form} co={co} value={tryValue} setValue={setTryValue} />
          </div>
        )}
      </div>

      <FormModal
        title="Add leave type"
        fields={addFields}
        initialValues={{ code: '', leaveCategory: 'PAID' }}
        isOpen={addOpen}
        onClose={() => setAddOpen(false)}
        onSubmit={addType}
        submitLabel="Add"
      />
      <ConfirmDialog
        title={`Remove ${sel?.name ?? ''}`}
        message="It will be marked inactive and hidden. Balances and past leave stay."
        isOpen={deactivateOpen}
        onConfirm={() => { setDeactivateOpen(false); void deactivate(); }}
        onClose={() => setDeactivateOpen(false)}
      />
      <ConfirmDialog
        title="Run leave credit"
        message="Credit this year's leave to every active employee now, by the saved rules? It also runs on its own every night; leave taken or adjusted is kept."
        confirmLabel="Run credit"
        isOpen={creditOpen}
        onConfirm={() => { setCreditOpen(false); void runCredit(); }}
        onClose={() => setCreditOpen(false)}
      />
    </div>
  );
}

function fmtDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

type SetF = <K extends keyof Form>(k: K, v: Form[K]) => void;
const grid = 'grid gap-4 sm:grid-cols-2';

function Section({ title, why, children }: { title: string; why: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h3>
      <p className="mb-4 text-xs" style={{ color: 'var(--text-muted)' }}>{why}</p>
      {children}
    </div>
  );
}

// ─── Step 1: Credit ─────────────────────────────────────────────────────

function CreditStep({ row, f, set, co, setCo }: { row: Row; f: Form; set: SetF; co: CompOffPolicy | null; setCo: (c: CompOffPolicy) => void }) {
  if (isCompOff(row)) return <CompOffCredit co={co} setCo={setCo} />;
  return (
    <Section title="How is this leave credited?" why="Pick one. The fields below change with the choice.">
      <ChoiceCards<CreditKind>
        name="credit"
        value={f.credit}
        onChange={(v) => set('credit', v)}
        options={[
          { value: 'FIXED', label: 'Fixed days', hint: 'Same days every year / quarter / month' },
          { value: 'EARNED', label: 'Earned by working', hint: '1 day for every N days worked' },
          { value: 'MANUAL', label: 'HR adds manually', hint: 'No automatic credit' },
          { value: 'NONE', label: 'Unpaid (LOP)', hint: 'No balance, salary is cut' },
        ]}
      />
      <div className={`${grid} mt-5`}>
        {f.credit === 'FIXED' && (
          <>
            <div>
              <Label>Credit them</Label>
              <Select
                value={f.freq}
                onChange={(v) => set('freq', v as Freq)}
                options={[
                  { value: 'ANNUAL', label: 'All at once, on 1 Jan' },
                  { value: 'QUARTERLY', label: 'Every quarter' },
                  { value: 'MONTHLY', label: 'Every month' },
                ]}
              />
            </div>
            <div>
              <Label>Days</Label>
              <NumberUnit value={f.perPeriod} onChange={(v) => set('perPeriod', v)} unit={{ ANNUAL: 'days a year', QUARTERLY: 'days a quarter', MONTHLY: 'days a month' }[f.freq]} step="0.5" />
              {f.freq !== 'ANNUAL' && <Hint>{r2((Number(f.perPeriod) || 0) * PERIODS[f.freq])} days a year</Hint>}
            </div>
            {f.freq === 'ANNUAL' ? (
              <div className="sm:col-span-2">
                <Box title="People who join during the year">
                  <ChoiceCards<Form['joinRule']>
                    name="join"
                    value={f.joinRule}
                    onChange={(v) => set('joinRule', v)}
                    options={[
                      { value: 'PRORATA_DAYS', label: 'Pro-rata', hint: 'Days × months left ÷ 12' },
                      { value: 'FULL_PERIOD', label: 'Full days', hint: 'Same as everyone' },
                      { value: 'NO_CREDIT_FIRST_PERIOD', label: 'Nothing this year', hint: 'Start next year' },
                    ]}
                  />
                  {f.joinRule === 'PRORATA_DAYS' && (
                    <div className={`${grid} mt-3`}>
                      <div>
                        <Label hint="Joined after this day: that month does not count.">Join month counts if joined on or before</Label>
                        <NumberUnit value={f.cutOffDay} onChange={(v) => set('cutOffDay', v)} unit="th of the month" step="1" min={1} />
                      </div>
                      <div>
                        <Label>Round to</Label>
                        <Select
                          value={f.rounding}
                          onChange={(v) => set('rounding', v)}
                          options={[
                            { value: 'NEAREST_HALF', label: 'Nearest half day' },
                            { value: 'UP_HALF', label: 'Half day, up' },
                            { value: 'DOWN_HALF', label: 'Half day, down' },
                            { value: 'NONE', label: 'No rounding (2 decimals)' },
                          ]}
                        />
                      </div>
                    </div>
                  )}
                </Box>
              </div>
            ) : (
              <div className="sm:col-span-2"><Hint>Monthly and quarterly credit start from the month someone joins.</Hint></div>
            )}
          </>
        )}
        {f.credit === 'EARNED' && (
          <>
            <div>
              <Label hint="Present days from finalized months.">1 day for every</Label>
              <NumberUnit value={f.earnPer} onChange={(v) => set('earnPer', v)} unit="days worked" step="1" min={1} />
            </div>
            <div>
              <Label>At most in a year</Label>
              <NumberUnit value={f.earnMax} onChange={(v) => set('earnMax', v)} unit="days" placeholder="No limit" />
            </div>
          </>
        )}
        {f.credit === 'MANUAL' && <div className="sm:col-span-2"><Hint>Nothing is credited automatically. HR adds days in Leave Entry, or an approval adds them.</Hint></div>}
        {f.credit === 'NONE' && <div className="sm:col-span-2"><Hint>Unpaid leave has no balance. Each day taken is cut from salary.</Hint></div>}
      </div>
    </Section>
  );
}

function CompOffCredit({ co, setCo }: { co: CompOffPolicy | null; setCo: (c: CompOffPolicy) => void }) {
  if (!co) return <Hint>Comp-off policy could not be loaded.</Hint>;
  const slabs = safeSlabs(co.hourSlabs ?? '') ?? [];
  const types = co.qualifyingDayTypes.split(',').map((s) => s.trim());
  const setSlabs = (s: [number, number][]) => setCo({ ...co, hourSlabs: s.length ? JSON.stringify(s) : null });
  const toggleType = (t: string, on: boolean) => setCo({ ...co, qualifyingDayTypes: (on ? [...new Set([...types, t])] : types.filter((x) => x !== t)).filter(Boolean).join(',') });
  return (
    <Section title="Earned by working on an off day" why="Work on a weekly off or holiday, approved as comp-off instead of paid overtime.">
      <div className={grid}>
        <div>
          <Label>Counts on</Label>
          <div className="flex flex-wrap gap-3 text-sm" style={{ color: 'var(--text-secondary)' }}>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={types.includes('WEEKLY_OFF')} onChange={(e) => toggleType('WEEKLY_OFF', e.target.checked)} style={{ accentColor: 'var(--primary)' }} />Weekly off</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={types.includes('HOLIDAY')} onChange={(e) => toggleType('HOLIDAY', e.target.checked)} style={{ accentColor: 'var(--primary)' }} />Holiday</label>
          </div>
        </div>
        <div>
          <Label hint="Less than this earns nothing.">Least hours worked</Label>
          <NumberUnit value={String(co.minQualifyingHours)} onChange={(v) => setCo({ ...co, minQualifyingHours: Number(v) || 0 })} unit="hours" step="0.5" />
        </div>
        <div className="sm:col-span-2">
          <Box title="Days earned by hours worked" hint="Blank table = 1 day for each qualifying day, as before. The OT plan's slabs can be copied here.">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs" style={{ color: 'var(--text-muted)' }}><th className="pb-1 font-medium">Worked at least</th><th className="pb-1 font-medium">Comp-off</th><th /></tr>
              </thead>
              <tbody>
                {slabs.map(([h, d], i) => (
                  <tr key={i}>
                    <td className="py-1 pr-2"><NumberUnit value={String(h)} onChange={(v) => setSlabs(slabs.map((s, j) => (j === i ? [Number(v), s[1]] : s)))} unit="hours" step="0.5" /></td>
                    <td className="py-1 pr-2"><NumberUnit value={String(d)} onChange={(v) => setSlabs(slabs.map((s, j) => (j === i ? [s[0], Number(v)] : s)))} unit="days" step="0.5" /></td>
                    <td className="w-8 py-1 text-right"><button type="button" aria-label="Remove row" onClick={() => setSlabs(slabs.filter((_, j) => j !== i))} style={{ color: 'var(--text-muted)' }}>×</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="xs" variant="secondary" onClick={() => setSlabs([...slabs, [slabs.length ? slabs[slabs.length - 1][0] + 4 : 4, slabs.length ? slabs[slabs.length - 1][1] + 0.5 : 0.5]])}>+ Add row</Button>
              {slabs.length === 0 && (
                <Button size="xs" variant="ghost" onClick={() => setSlabs([[4, 0.5], [8, 1], [12, 1.5], [16, 2], [24, 2.5]])}>Use 4 h = ½ day … 24 h = 2½</Button>
              )}
            </div>
          </Box>
        </div>
        <TickRow checked={co.requiresApproval} onChange={(v) => setCo({ ...co, requiresApproval: v })} title="Needs approval" hint="The off-day work is approved before comp-off is credited." />
        <TickRow checked={co.autoCreditOnApproval} onChange={(v) => setCo({ ...co, autoCreditOnApproval: v })} title="Credit on approval" hint="Comp-off is added the moment the OT is approved as comp-off." />
      </div>
    </Section>
  );
}

// ─── Step 2: Who can take it ────────────────────────────────────────────

function WhoStep({ f, set, empTypes, categories, units }: { f: Form; set: SetF; empTypes: Opt[]; categories: Opt[]; units: Opt[] }) {
  return (
    <Section title="Who can take it" why="Leave everything open to let everyone take it.">
      <div className={grid}>
        <div>
          <Label hint="Counted from the joining date.">After service of</Label>
          <NumberUnit value={f.minServiceDays} onChange={(v) => set('minServiceDays', v)} unit="days" step="1" placeholder="From day one" />
        </div>
        <div>
          <Label>Gender</Label>
          <Select value={f.gender} onChange={(v) => set('gender', v as Form['gender'])} options={[{ value: 'ALL', label: 'Everyone' }, { value: 'FEMALE', label: 'Women only' }, { value: 'MALE', label: 'Men only' }]} />
        </div>
        <div className="sm:col-span-2">
          <Label>During probation</Label>
          <ChoiceCards<Form['probation']>
            name="prob"
            value={f.probation}
            onChange={(v) => set('probation', v)}
            options={[
              { value: 'YES', label: 'Allowed' },
              { value: 'LIMIT', label: 'Up to a limit' },
              { value: 'NO', label: 'Not allowed', hint: 'From confirmation' },
            ]}
          />
          {f.probation === 'LIMIT' && (
            <div className="mt-2 max-w-xs"><NumberUnit value={f.probationMaxDays} onChange={(v) => set('probationMaxDays', v)} unit="days in probation" step="0.5" /></div>
          )}
        </div>
        <div className="sm:col-span-2">
          <Label>Employee types</Label>
          <Pills values={f.empTypes} onChange={(v) => set('empTypes', v)} options={empTypes} />
        </div>
        {categories.length > 0 && (
          <div className="sm:col-span-2">
            <Label>Categories</Label>
            <Pills values={f.categories} onChange={(v) => set('categories', v)} options={categories} />
          </div>
        )}
        {units.length > 0 && (
          <div className="sm:col-span-2">
            <Label>Units</Label>
            <Pills values={f.units} onChange={(v) => set('units', v)} options={units} />
          </div>
        )}
      </div>
    </Section>
  );
}

// ─── Step 3: Applying ───────────────────────────────────────────────────

function ApplyStep({ row, f, set }: { row: Row; f: Form; set: SetF }) {
  const unpaid = f.credit === 'NONE';
  return (
    <Section title="Applying" why="Checked when the leave is applied. HR entering leave on someone's behalf gets a note instead of a refusal for notice and past dates.">
      <div className={grid}>
        <TickRow checked={f.halfDay} onChange={(v) => set('halfDay', v)} title="Half day allowed" />
        <div>
          <Label hint="More days than this needs a document; the approver sees a note.">Document needed above</Label>
          <NumberUnit value={f.docBeyond} onChange={(v) => set('docBeyond', v)} unit="days" placeholder="Never" />
        </div>
        <div>
          <Label>Least days in one request</Label>
          <NumberUnit value={f.minPerReq} onChange={(v) => set('minPerReq', v)} unit="days" step="0.5" placeholder="No limit" />
        </div>
        <div>
          <Label>Most days in one request</Label>
          <NumberUnit value={f.maxPerReq} onChange={(v) => set('maxPerReq', v)} unit="days" step="0.5" placeholder="No limit" />
        </div>
        <div>
          <Label>Most days in a month</Label>
          <NumberUnit value={f.maxPerMonth} onChange={(v) => set('maxPerMonth', v)} unit="days" step="0.5" placeholder="No limit" />
        </div>
        <div className="sm:col-span-2">
          <Box title="Notice">
            <div className={grid}>
              <div>
                <Label>Apply at least</Label>
                <NumberUnit value={f.noticeDays} onChange={(v) => set('noticeDays', v)} unit="days before" step="1" placeholder="Any time" />
              </div>
              <div>
                <Label>If applied later</Label>
                <Select value={f.noticeAction} onChange={(v) => set('noticeAction', v as Form['noticeAction'])} options={[{ value: 'WARN', label: 'Allow, flag it for the approver' }, { value: 'BLOCK', label: 'Do not allow' }]} />
              </div>
            </div>
          </Box>
        </div>
        <TickRow checked={f.backDated} onChange={(v) => set('backDated', v)} title="Past dates allowed" hint="For a day already gone, e.g. sick leave.">
          <NumberUnit value={f.backDays} onChange={(v) => set('backDays', v)} unit="days back at most" step="1" placeholder="No limit" />
        </TickRow>
        <TickRow
          checked={f.sandwich}
          onChange={(v) => set('sandwich', v)}
          title="Count week-offs / holidays between leave days"
          hint={unpaid ? 'Fri + Mon unpaid leave = 4 LOP days.' : 'Fri + Mon leave = 4 days taken from the balance.'}
        />
        {!unpaid && !isCompOff(row) && (
          <div className="sm:col-span-2">
            <Box title="When the balance is not enough">
              <ChoiceCards<Form['negative']>
                name="neg"
                value={f.negative}
                onChange={(v) => set('negative', v)}
                options={[
                  { value: 'BLOCK', label: 'Do not allow', hint: 'As before' },
                  { value: 'LIMIT', label: 'Go below zero', hint: 'Up to a limit' },
                  { value: 'LOP', label: 'Extra days become LOP', hint: 'Moved to LOP at approval' },
                ]}
              />
              {f.negative === 'LIMIT' && (
                <div className="mt-2 max-w-xs"><NumberUnit value={f.negativeLimit} onChange={(v) => set('negativeLimit', v)} unit="days below zero" step="0.5" /></div>
              )}
            </Box>
          </div>
        )}
      </div>
    </Section>
  );
}

// ─── Step 4: Unused days ────────────────────────────────────────────────

function UnusedStep({ row, f, set, co, setCo }: { row: Row; f: Form; set: SetF; co: CompOffPolicy | null; setCo: (c: CompOffPolicy) => void }) {
  if (f.credit === 'NONE') return <Section title="Unused days" why="Unpaid leave has no balance, so nothing is left over."><span /></Section>;
  if (isCompOff(row)) {
    if (!co) return <Hint>Comp-off policy could not be loaded.</Hint>;
    return (
      <Section title="Unused comp-off" why="Each comp-off day has its own use-by date, counted from the day worked.">
        <div className={grid}>
          <div>
            <Label hint="Blank = never expires.">Use within</Label>
            <NumberUnit value={co.useWithinDays == null ? '' : String(co.useWithinDays)} onChange={(v) => setCo({ ...co, useWithinDays: v === '' ? null : Number(v) })} unit="days" step="1" placeholder="Never expires" />
          </div>
          <div>
            <Label hint="Gives approvers time before the day lapses.">Requests close</Label>
            <NumberUnit value={String(co.requestCloseDays)} onChange={(v) => setCo({ ...co, requestCloseDays: Number(v) || 0 })} unit="days before use-by" step="1" />
          </div>
          <div>
            <Label hint="How far back an LOP / absent day can be covered by this comp-off.">Date off can be taken early</Label>
            <Select
              value={co.offBeforeDays == null ? 'NONE' : co.offBeforeDays === OFF_BEFORE_SAME_MONTH ? 'MONTH' : co.offBeforeDays === 0 ? 'NEVER' : 'DAYS'}
              onChange={(v) => setCo({ ...co, offBeforeDays: v === 'NONE' ? null : v === 'MONTH' ? OFF_BEFORE_SAME_MONTH : v === 'NEVER' ? 0 : 30 })}
              options={[
                { value: 'NONE', label: 'No limit' },
                { value: 'MONTH', label: 'From the 1st of the month worked' },
                { value: 'DAYS', label: 'Up to a number of days before' },
                { value: 'NEVER', label: 'Not before the day worked' },
              ]}
            />
          </div>
          {co.offBeforeDays != null && co.offBeforeDays > 0 && (
            <div>
              <Label hint="Counted back from the day worked.">Days before</Label>
              <NumberUnit
                value={String(co.offBeforeDays)}
                onChange={(v) => setCo({ ...co, offBeforeDays: Math.max(1, Math.floor(Number(v) || 1)) })}
                unit="days before the day worked"
                step="1"
                min={1}
              />
            </div>
          )}
        </div>
      </Section>
    );
  }
  const periodic = f.credit === 'FIXED' && f.freq !== 'ANNUAL';
  const period = f.freq === 'MONTHLY' ? 'month' : 'quarter';
  return (
    <Section title={periodic ? `At the end of each ${period}` : 'At the end of the year'} why={periodic ? 'Unused days carry to the next period, or lapse.' : 'In this order: carry forward, then pay, the rest lapses.'}>
      <div className={grid}>
        <div>
          <Label hint="The credit stops at this balance.">Balance holds at most</Label>
          <NumberUnit value={f.maxBalance} onChange={(v) => set('maxBalance', v)} unit="days" placeholder="No limit" />
        </div>
        <div />
        <TickRow checked={f.carry} onChange={(v) => set('carry', v)} title={`Carry forward to the next ${periodic ? period : 'year'}`}>
          <NumberUnit value={f.carryMax} onChange={(v) => set('carryMax', v)} unit="days at most" placeholder="All" />
        </TickRow>
        {periodic ? (
          !f.carry && (
            <TickRow checked={f.payLapsed} onChange={(v) => set('payLapsed', v)} title="Pay lapsed days in salary" hint="Not for the joining period or while on probation.">
              <NumberUnit value={f.payLapsedMax} onChange={(v) => set('payLapsedMax', v)} unit="days a year at most" placeholder="No limit" />
            </TickRow>
          )
        ) : (
          <TickRow checked={f.yearEndPay} onChange={(v) => set('yearEndPay', v)} title="Pay what does not carry" hint="Paid in the first payroll of the new year.">
            <NumberUnit value={f.yearEndPayMax} onChange={(v) => set('yearEndPayMax', v)} unit="days at most" placeholder="All" />
          </TickRow>
        )}
        <div className="sm:col-span-2 flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
          <b style={{ color: 'var(--text-secondary)' }}>Order:</b>
          {f.carry && <span className="rounded-lg px-2.5 py-0.5" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>Carry {f.carryMax || 'all'}</span>}
          {f.carry && '→'}
          {(periodic ? !f.carry && f.payLapsed : f.yearEndPay) && (
            <>
              <span className="rounded-lg px-2.5 py-0.5" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>Pay {(periodic ? f.payLapsedMax : f.yearEndPayMax) || 'all'}</span>→
            </>
          )}
          <span className="rounded-lg px-2.5 py-0.5" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>Rest lapses</span>
        </div>
      </div>
    </Section>
  );
}

// ─── Step 5: Cash ───────────────────────────────────────────────────────

function CashStep({ row, f, set, co, setCo, cash, setCash }: { row: Row; f: Form; set: SetF; co: CompOffPolicy | null; setCo: (c: CompOffPolicy) => void; cash: CashConfig | null; setCash: (c: CashConfig) => void }) {
  const rate = cash && (
    <div className="sm:col-span-2">
      <Box title="Cash rate — same for every leave type" hint="One day's pay = this salary ÷ the divisor.">
        <div className={grid}>
          <div>
            <Label>Salary</Label>
            <Select value={cash.calculationBasis} onChange={(v) => setCash({ ...cash, calculationBasis: v })} options={[{ value: 'GROSS', label: 'Gross' }, { value: 'BASIC', label: 'Basic' }, { value: 'BASIC_DA', label: 'Basic + DA' }, { value: 'TAKE_HOME', label: 'Take-home (net)' }]} />
            {cash.calculationBasis === 'TAKE_HOME' && (
              <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Earned leave is paid at the take-home in force when each day was earned — one slab per salary revision and per year, oldest slab used and paid first.
              </p>
            )}
          </div>
          <div>
            <Label>Divided by</Label>
            <Select value={String(cash.denominator)} onChange={(v) => setCash({ ...cash, denominator: Number(v) })} options={[{ value: '26', label: '26 days' }, { value: '30', label: '30 days' }]} />
          </div>
        </div>
      </Box>
    </div>
  );
  if (f.credit === 'NONE') return <Section title="Cash" why="Unpaid leave is never paid in cash."><span /></Section>;
  if (isCompOff(row)) {
    if (!co) return <Hint>Comp-off policy could not be loaded.</Hint>;
    const encashes = co.unusedAction !== 'LEAVE_ONLY';
    return (
      <Section title="Cash for comp-off" why="A cash request goes to the reporting manager, then HR, and is paid in the next payroll.">
        <div className={grid}>
          <div className="sm:col-span-2">
            <Label>Employee can</Label>
            <ChoiceCards
              name="co-action"
              value={co.unusedAction}
              onChange={(v) => setCo({ ...co, unusedAction: v })}
              options={[
                { value: 'LEAVE_ONLY', label: 'Take leave only' },
                { value: 'ENCASH_ONLY', label: 'Ask for cash only' },
                { value: 'EITHER', label: 'Either' },
              ]}
            />
          </div>
          {encashes && (
            <>
              <div>
                <Label>Cash per day</Label>
                <Select value={co.encashRateBasis} onChange={(v) => setCo({ ...co, encashRateBasis: v })} options={[{ value: 'GROSS', label: "One day's gross" }, { value: 'BASIC', label: "One day's basic" }, { value: 'FLAT', label: 'Flat amount' }]} />
              </div>
              {co.encashRateBasis === 'FLAT' && (
                <div>
                  <Label>Flat amount per day</Label>
                  <NumberUnit value={co.encashmentRatePerDay == null ? '' : String(co.encashmentRatePerDay)} onChange={(v) => setCo({ ...co, encashmentRatePerDay: v === '' ? null : Number(v) })} unit="₹" />
                </div>
              )}
            </>
          )}
        </div>
      </Section>
    );
  }
  const periodic = f.credit === 'FIXED' && f.freq !== 'ANNUAL';
  const lapses = periodic && !f.carry;
  return (
    <Section title="Cash" why="When unused days are paid instead of taken.">
      <div className={grid}>
        {lapses ? (
          <div className="sm:col-span-2"><Hint>This type lapses every {f.freq === 'MONTHLY' ? 'month' : 'quarter'} — its cash is set in Unused days, under Pay lapsed days.</Hint></div>
        ) : (
          f.credit !== 'MANUAL' && (
            <TickRow checked={f.cashOnRequest} onChange={(v) => set('cashOnRequest', v)} title="Employee can ask for cash" hint="From ESS › Leave Encashment; approved days are paid in the next payroll." />
          )
        )}
        <TickRow checked={f.payAtExit} onChange={(v) => set('payAtExit', v)} title="Pay the balance at exit" hint="Added to Full & Final.">
          <NumberUnit value={f.exitMax} onChange={(v) => set('exitMax', v)} unit="days at most" placeholder="All" />
        </TickRow>
        {rate}
      </div>
    </Section>
  );
}

// ─── Try it ─────────────────────────────────────────────────────────────

function TryIt({ row, f, co, value, setValue }: { row: Row; f: Form; co: CompOffPolicy | null; value: string; setValue: (v: string) => void }) {
  const [year] = useState(() => new Date(Date.now() + 330 * 60 * 1000).getUTCFullYear());
  let label = '';
  let lines: [string, string][] = [];
  if (isCompOff(row)) {
    label = 'Hours worked on a week-off';
    const h = Number(value || 6);
    lines = [['Hours', String(h)], ['Comp-off', `${compOffDaysForMinutes(co?.hourSlabs, h * 60)} day(s)`]];
  } else if (f.credit === 'FIXED' && f.freq === 'ANNUAL') {
    label = 'Joining date';
    const d = new Date(`${value || `${year}-10-12`}T00:00:00Z`);
    if (!Number.isNaN(d.getTime())) {
      const got = joinYearCredit(Number(f.perPeriod) || 0, d, year, f.joinRule, Number(f.cutOffDay) || 31, f.rounding);
      lines = [['Credited in ' + year, `${got} day(s)`]];
    }
  } else if (f.credit === 'EARNED') {
    label = 'Days worked this year';
    const w = Number(value || 240);
    const per = Number(f.earnPer) || 0;
    let got = per ? Math.floor(w / per) : 0;
    if (f.earnMax) got = Math.min(got, Number(f.earnMax));
    lines = [['Days worked', String(w)], ['Earned', `${got} day(s)`]];
  } else return null;
  return (
    <div className="rounded-2xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      <div className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Try it</div>
      <Label>{label}</Label>
      {label === 'Joining date' ? (
        <input
          type="date"
          value={value || `${year}-10-12`}
          onChange={(e) => setValue(e.target.value)}
          className="w-full rounded-xl border px-3 py-2 text-sm"
          style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
        />
      ) : (
        <NumberUnit value={value || (isCompOff(row) ? '6' : '240')} onChange={setValue} />
      )}
      <div className="mt-3 space-y-1 text-sm">
        {lines.map(([k, v]) => (
          <div key={k} className="flex justify-between border-b border-dashed pb-1 last:border-0" style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}>
            <span>{k}</span>
            <b style={{ color: 'var(--text-primary)' }}>{v}</b>
          </div>
        ))}
      </div>
      <Hint>Uses the values on screen — saving is not needed to try.</Hint>
    </div>
  );
}

// ─── Sandwich rule (this company) ───────────────────────────────────────

const MIXED_EXAMPLE: Record<MixedTypesRule, string> = {
  LOP_WINS: 'Fri CL + Mon LOP → Sat/Sun count as LOP',
  PAID_SIDE: 'Fri CL + Mon LOP → Sat/Sun count as CL',
  NONE: 'Fri CL + Mon LOP → Sat/Sun stay paid weekly offs',
  ALWAYS_LOP: 'Fri CL + Mon comp-off (or CL, LOP) → Sat/Sun count as LOP; worked → paid',
};

const HOLIDAY_HINT: Record<HolidayRule, string> = {
  LIKE_WEEKLY_OFF: 'A holiday between leave days follows the two rules above',
  NEVER: 'A holiday always stays paid — weekly offs can still be counted',
};

const MIXED_SHORT: Record<MixedTypesRule, string> = { LOP_WINS: 'LOP wins', PAID_SIDE: 'Paid leave wins', NONE: 'Not counted', ALWAYS_LOP: 'Always LOP' };
const HOLIDAY_SHORT: Record<HolidayRule, string> = { LIKE_WEEKLY_OFF: 'Same as a weekly off', NEVER: 'Never counted' };
const ACROSS_HINT = {
  off: 'Fri and Mon applied apart leave Sat/Sun paid — only days inside one request count, as before',
  on: 'Fri and Mon applied as two requests still count Sat/Sun',
} as const;

/** One setting of the sandwich rule: what it is about on the left, the choice and its effect on the right. */
function RuleRow({ title, about, effect, children }: { title: string; about: string; effect: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-x-6 gap-y-2 py-3 first:pt-0 last:pb-0 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] md:items-center">
      <div className="min-w-0">
        <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{title}</div>
        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{about}</div>
      </div>
      <div className="min-w-0">
        {children}
        <div className="mt-1.5 flex items-start gap-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
          <span aria-hidden="true" style={{ color: 'var(--primary)' }}>→</span>
          <span>{effect}</span>
        </div>
      </div>
    </div>
  );
}

const sameRule = (a: SandwichRule, b: SandwichRule) => a.acrossRequests === b.acrossRequests && a.mixedTypes === b.mixedTypes && a.holidays === b.holidays;

/**
 * The company's sandwich rule (LeaveSandwichConfig) — what each leave type's
 * own tick "Count week-offs / holidays between leave days" cannot decide
 * alone. Until HR saves, the defaults keep the old behaviour.
 */
function SandwichRuleCard({ types }: { types: PreviewType[] }) {
  const toast = useToast();
  const { masters } = useMastersPermissions();
  // Same permission group as the leave types API (masters.definition); view only until it is known.
  const canEdit = masters?.definition ?? false;
  const [saved, setSaved] = useState<SandwichRule>(DEFAULT_SANDWICH_RULE);
  const [draft, setDraft] = useState<SandwichRule>(DEFAULT_SANDWICH_RULE);
  const [exists, setExists] = useState(false);
  // The table is not on this database yet (migration not run): defaults shown, saving refused.
  const [migrationPending, setMigrationPending] = useState(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [reloadKey, setReloadKey] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/masters/leave-sandwich')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Failed to load the sandwich rule'))))
      .then((d) => {
        if (cancelled) return;
        const rule = toSandwichRule(d);
        setSaved(rule);
        setDraft(rule);
        setExists(d.exists === true);
        setMigrationPending(d.migrationPending === true);
        setStatus('ready');
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const set = <K extends keyof SandwichRule>(k: K, v: SandwichRule[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const changed = !sameRule(saved, draft);

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/masters/leave-sandwich', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ acrossRequests: draft.acrossRequests, mixedTypes: draft.mixedTypes, holidays: draft.holidays }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Could not save the sandwich rule');
      const rule = toSandwichRule(body);
      setSaved(rule);
      setDraft(rule);
      setExists(true);
      toast.success('Sandwich rule saved for this company');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the sandwich rule');
    } finally {
      setSaving(false);
    }
  };

  const note =
    status === 'loading' ? 'Loading…'
    : !canEdit ? 'View only'
    : changed ? 'Not saved'
    : exists ? 'Saved'
    : 'Not set — works as before';

  return (
    <SectionCard
      title="Sandwich rule — this company"
      description="Week-offs and holidays between two leave days. Each leave type's own tick (Applying tab) decides first — these three settle the rest."
      actions={
        <>
          {status === 'ready' && <SandwichPreviewButton rule={draft} types={types} />}
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{note}</span>
          {canEdit && (
            <Button size="sm" variant="primary" onClick={() => void save()} loading={saving} disabled={!changed || migrationPending || status !== 'ready'}>
              Save rule
            </Button>
          )}
        </>
      }
    >
      {status === 'error' ? (
        <div className="flex flex-wrap items-center gap-3 text-sm" style={{ color: 'var(--text-muted)' }}>
          <span>Could not load the sandwich rule.</span>
          <Button size="xs" onClick={() => { setStatus('loading'); setReloadKey((k) => k + 1); }}>Retry</Button>
        </div>
      ) : (
        <fieldset disabled={!canEdit || status !== 'ready'} className="min-w-0">
          <div className="divide-y divide-[var(--border-main)]">
            <RuleRow title="Separate requests" about="Leave on Fri and on Mon, applied apart" effect={ACROSS_HINT[draft.acrossRequests ? 'on' : 'off']}>
              <Segmented<'off' | 'on'>
                label="Separate requests"
                value={draft.acrossRequests ? 'on' : 'off'}
                onChange={(v) => set('acrossRequests', v === 'on')}
                options={[
                  { value: 'off', label: 'Only inside one request' },
                  { value: 'on', label: 'Also between two requests', title: 'Also count them between two separate requests' },
                ]}
              />
            </RuleRow>
            <RuleRow title="Different leave types" about="A different type on each side, e.g. CL and LOP" effect={MIXED_EXAMPLE[draft.mixedTypes]}>
              <Segmented<MixedTypesRule>
                label="Different leave types"
                value={draft.mixedTypes}
                onChange={(v) => set('mixedTypes', v)}
                options={MIXED_TYPES_RULES.map((v) => ({ value: v, label: MIXED_SHORT[v], title: MIXED_TYPES_LABEL[v] }))}
              />
            </RuleRow>
            <RuleRow title="Declared holidays" about="A holiday between two leave days" effect={HOLIDAY_HINT[draft.holidays]}>
              <Segmented<HolidayRule>
                label="Declared holidays"
                value={draft.holidays}
                onChange={(v) => set('holidays', v)}
                options={HOLIDAY_RULES.map((v) => ({ value: v, label: HOLIDAY_SHORT[v], title: HOLIDAY_RULE_LABEL[v] }))}
              />
            </RuleRow>
          </div>
          {migrationPending && canEdit && (
            <Hint>This database is not ready for this setting yet — ask IT to run the update (migration 20261129120000_approver_edits). Until then it works as before.</Hint>
          )}
        </fieldset>
      )}
    </SectionCard>
  );
}
