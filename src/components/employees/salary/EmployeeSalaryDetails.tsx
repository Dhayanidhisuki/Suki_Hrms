'use client';

/**
 * Employee profile > Salary Details. One place for salary and CTC:
 *  - four live totals (Gross, Net, Monthly CTC, Annual CTC),
 *  - one history table — one row per salary revision, with the CTC row that
 *    starts the same day — with View / Edit / Delete,
 *  - one Add/Edit dialog where every amount can be typed per month or per
 *    year (the other side converts), with a live Net/CTC summary,
 *  - delete with a reason. Edits and deletes are logged to Activity by the
 *    API (src/lib/salaryRevisionEdit.ts).
 * Revisions inside a paid (LOCKED/POSTED) payroll month are shown locked.
 */

import { createContext, useCallback, useEffect, useMemo, useState, useContext, type ReactNode } from 'react';
import { ArrowLeftRight, CalendarDays, CheckCircle2, Eye, History, Info, Lock, Megaphone, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button, ConfirmDialog, DataTable, OverlayModal, PreviewButton, SearchableSelect, useToast, type Column } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import DateInput from '@/components/ui/DateInput';
import { SectionCard, SectionIcon } from '@/components/employees/SectionCard';
import { useEmployeeTabReadOnly } from '@/components/employees/tabAccess';
import AnnounceDialog, { type AnnounceTarget } from './AnnounceDialog';
import { downloadUrl } from '@/lib/downloadUrl';
import {
  annualOf,
  computeBonusPreview,
  fmtINR,
  monthlyOf,
  round2,
  salaryBreakdown,
  type CalcRow,
  type DeductionContext,
  type SalaryBreakdown,
  type SalaryComponentMeta,
} from './salaryMath';

interface RevisionComponent { salaryComponentId: number; amount: string; salaryComponent: { name: string; code: string; type: string; grossTier: string } }
interface RevisionRow {
  id: number;
  financialYear: string | null;
  grossSalary: string;
  netSalary: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  updatedAt?: string;
  components: RevisionComponent[];
  appliedFromRequest?: { id: number } | null;
}
interface CtcComponent { id: number; salaryComponentId: number; amount: string; salaryComponent: { id: number; code: string; name: string; grossTier: string } }
interface CtcRow { id: number; effectiveFrom: string; effectiveTo: string | null; monthlyCtc: string; annualCtc: string; basic: string; components?: CtcComponent[] }
interface CtcOption { id: number; code: string; name: string; grossTier: string }

type FormRow = { salaryComponentId: string; amount: string; source: 'fixed' | 'manual' };
type CtcFormRow = { salaryComponentId: string; amount: string };
interface FormState {
  mode: 'create' | 'edit';
  revisionId?: number;
  originalFrom?: string;
  effectiveFrom: string;
  financialYear: string;
  gross: string;
  rows: FormRow[];
  ctcRows: CtcFormRow[];
  reason: string;
}

const day = (iso: string) => iso.slice(0, 10);
const showDate = (iso: string | null | undefined) =>
  iso ? new Date(`${day(iso)}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—';
const dayBefore = (iso: string) => {
  const d = new Date(`${day(iso)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString();
};

const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;
const inputStyle = { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' };

/** A component's Default Amount (e.g. a Medical Insurance deduction) as the starting amount; never for Fixed earnings. */
function defaultAmountOf(c: SalaryComponentMeta): string {
  if (c.type === 'earning' && c.grossTier === 'FIXED') return '';
  return c.defaultAmount != null && Number(c.defaultAmount) > 0 ? String(Number(c.defaultAmount)) : '';
}

function pairedCtc(rev: RevisionRow, ctcRows: CtcRow[]): CtcRow | null {
  const same = ctcRows.find((c) => day(c.effectiveFrom) === day(rev.effectiveFrom));
  if (same) return same;
  return rev.effectiveTo === null ? ctcRows.find((c) => c.effectiveTo === null) ?? null : null;
}

function revisionCalc(rev: RevisionRow): { fixedGross: number; rows: CalcRow[]; basicId: string | null } {
  const rows: CalcRow[] = rev.components.map((c) => ({
    salaryComponentId: String(c.salaryComponentId),
    amount: c.amount,
    source: c.salaryComponent.grossTier === 'FIXED' ? 'fixed' : 'manual',
    type: c.salaryComponent.type,
    name: c.salaryComponent.name,
  }));
  const fixedGross = round2(
    rev.components.filter((c) => c.salaryComponent.grossTier === 'FIXED' && c.salaryComponent.type === 'earning').reduce((s, c) => s + Number(c.amount), 0)
  );
  const basic = rev.components.find((c) => c.salaryComponent.code === 'BASIC');
  return { fixedGross, rows, basicId: basic ? String(basic.salaryComponentId) : null };
}

function revisionBreakdown(rev: RevisionRow, ctc: CtcRow | null, ctx: DeductionContext | null) {
  const { fixedGross, rows, basicId } = revisionCalc(rev);
  const ctcOnly = (ctc?.components ?? []).map((c) => ({ key: String(c.id), name: c.salaryComponent.name, amount: Number(c.amount) }));
  return salaryBreakdown(String(fixedGross), rows, ctcOnly, basicId, ctx);
}

/** One amount box shown either per month or per year; typing either side stores the monthly figure. */
function MoneyInput({
  period,
  monthly,
  onChange,
  readOnly,
  highlight,
  className = 'w-full',
}: {
  period: 'month' | 'year';
  monthly: string;
  onChange: (monthly: string) => void;
  readOnly?: boolean;
  highlight?: boolean;
  className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = period === 'month' ? monthly : monthly === '' ? '' : String(annualOf(Number(monthly) || 0));
  return (
    <div className={`relative ${className}`}>
      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs" style={{ color: 'var(--text-muted)' }}>₹</span>
      <input
        type="number"
        step="any"
        min={0}
        inputMode="decimal"
        aria-label={period === 'month' ? 'Per month' : 'Per year'}
        value={draft ?? shown}
        readOnly={readOnly}
        title={readOnly ? 'Auto-filled from Fixed Gross × this component\'s % (Masters > Salary Components)' : undefined}
        onFocus={() => period === 'year' && !readOnly && setDraft(shown)}
        onBlur={() => setDraft(null)}
        onChange={(e) => {
          const v = e.target.value;
          if (period === 'month') return onChange(v);
          setDraft(v);
          onChange(v === '' ? '' : String(monthlyOf(Number(v) || 0)));
        }}
        className="w-full rounded-lg border py-2 pl-6 pr-2.5 text-right text-sm tabular-nums"
        style={{
          ...inputStyle,
          backgroundColor: readOnly ? 'var(--bg-subtle)' : 'var(--bg-card)',
          borderColor: highlight ? 'var(--primary)' : 'var(--border-main)',
          boxShadow: highlight ? `0 0 0 3px ${tint('var(--primary)', 18)}` : undefined,
        }}
      />
    </div>
  );
}

function Kpi({ label, value, sub, accent, badge }: { label: string; value: ReactNode; sub: ReactNode; accent?: boolean; badge?: ReactNode }) {
  return (
    <div
      className="rounded-xl border px-4 py-3.5"
      style={{ borderColor: accent ? tint('var(--primary)', 35) : 'var(--border-main)', backgroundColor: accent ? tint('var(--primary)', 8) : 'var(--bg-card)' }}
    >
      <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-secondary)' }}>
        <span>{label}</span>
        {badge}
      </div>
      <div className="mt-1 text-xl font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{value}</div>
      <div className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>{sub}</div>
    </div>
  );
}

function Pill({ children, tone = 'primary' }: { children: ReactNode; tone?: 'primary' | 'muted' | 'danger' | 'warning' }) {
  const color = { primary: 'var(--primary)', muted: 'var(--text-muted)', danger: 'var(--color-danger)', warning: 'var(--color-warning)' }[tone];
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ backgroundColor: tint(color, 14), color }}>
      {children}
    </span>
  );
}

function IconButton({ label, onClick, tone = 'muted', children }: { label: string; onClick: () => void; tone?: 'muted' | 'primary' | 'danger'; children: ReactNode }) {
  const color = { muted: 'var(--text-secondary)', primary: 'var(--primary)', danger: 'var(--color-danger)' }[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors hover:opacity-80"
      style={{ color, borderColor: tone === 'muted' ? 'var(--border-main)' : tint(color, 35), backgroundColor: tone === 'muted' ? 'var(--bg-card)' : tint(color, 8) }}
    >
      {children}
    </button>
  );
}

/** True inside the form's Live summary panel — only that panel gets the banded look. */
const LiveSummaryStyle = createContext(false);

/**
 * One breakdown line. Item rows: label wraps, amounts stay on one line, the
 * per-year figure is a step quieter. `strong` rows (Actual Gross, Net Pay) sit
 * on a tinted band so the subtotals read at a glance.
 */
function Row({ label, m, y, strong, neg, muted, extra }: { label: ReactNode; m: number | null; y: number | null; strong?: boolean; neg?: boolean; muted?: boolean; extra?: ReactNode }) {
  if (!useContext(LiveSummaryStyle)) {
    return (
      <tr>
        <td className={`whitespace-normal break-words py-1.5 pr-2 ${strong ? 'font-semibold' : ''}`} style={{ color: muted ? 'var(--text-secondary)' : 'var(--text-primary)' }}>
          {label}
          {extra}
        </td>
        {[m, y].map((v, i) => (
          <td key={i} className={`whitespace-nowrap py-1.5 pl-2 text-right tabular-nums ${strong ? 'font-semibold' : ''}`} style={{ color: neg ? 'var(--color-danger)' : 'var(--text-primary)' }}>
            {v === null ? '—' : `${neg ? '− ' : ''}${fmtINR(v)}`}
          </td>
        ))}
      </tr>
    );
  }
  const pad = strong ? 'py-2' : 'py-1.5';
  return (
    <tr style={{ backgroundColor: strong ? tint('var(--primary)', 8) : undefined }}>
      <td className={`whitespace-normal break-words ${pad} pl-2.5 pr-2 ${strong ? 'rounded-l-lg font-semibold' : ''}`} style={{ color: muted ? 'var(--text-secondary)' : 'var(--text-primary)' }}>
        {label}
        {extra}
      </td>
      {[m, y].map((v, i) => (
        <td
          key={i}
          className={`whitespace-nowrap ${pad} pl-2 text-right tabular-nums ${i === 1 ? 'pr-2.5' : ''} ${strong ? 'font-semibold' : ''} ${strong && i === 1 ? 'rounded-r-lg' : ''}`}
          style={{ color: neg ? 'var(--color-danger)' : i === 1 && !strong ? 'var(--text-secondary)' : 'var(--text-primary)' }}
        >
          {v === null ? '—' : `${neg ? '− ' : ''}${fmtINR(v)}`}
        </td>
      ))}
    </tr>
  );
}

/** Section heading with a colour dot: earnings green, deductions red, employer cost blue. */
function Section({ title, tone = 'var(--text-muted)' }: { title: string; tone?: string }) {
  if (!useContext(LiveSummaryStyle)) {
    return (
      <tr>
        <td colSpan={3} className="pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>{title}</td>
      </tr>
    );
  }
  return (
    <tr>
      <td colSpan={3} className="whitespace-normal pt-4 pb-1.5 pl-2.5">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tone }} aria-hidden />
          {title}
        </span>
      </td>
    </tr>
  );
}

function Line() {
  if (!useContext(LiveSummaryStyle)) {
    return <tr><td colSpan={3}><div className="my-1 border-t" style={{ borderColor: 'var(--border-main)' }} /></td></tr>;
  }
  return <tr><td colSpan={3} className="h-1.5" /></tr>;
}

/**
 * Per month / per year breakdown: earnings → Actual Gross → deductions → Net
 * → employer cost + CTC-only → Bonus (yearly) → Total CTC. `onDeduction`
 * adds the per-employee Remove / Edit / Add back actions on Deduction Rate rows.
 */
function Breakdown({
  b,
  earnings,
  ctx,
  onDeduction,
  compact,
}: {
  compact?: boolean;
  b: SalaryBreakdown;
  earnings?: { key: string; name: string; amount: number }[];
  ctx: DeductionContext | null;
  onDeduction?: { toggle: (code: string, excluded: boolean) => void; override: (code: string, amount: number | null) => void };
}) {
  const [editing, setEditing] = useState<{ code: string; amount: string } | null>(null);
  const { d } = b;
  const visibleOther = d.otherDeductions.filter((o) => o.amount > 0 || (onDeduction && o.excluded));
  // The banded Live-summary look is for the form's summary panel only; the
  // View dialog keeps its plain table.
  const live = !!compact;
  const cellL = live ? 'pl-2.5' : '';
  const cellR = live ? 'pr-2.5' : '';

  return (
    <LiveSummaryStyle.Provider value={live}>
    <table className={`w-full ${live ? 'table-fixed border-separate border-spacing-0 text-[13px]' : 'text-sm'}`}>
      {live && (
        <colgroup>
          <col />
          <col className="w-[88px]" />
          <col className="w-[100px]" />
        </colgroup>
      )}
      {live ? (
      <thead>
        <tr className="text-[10px] uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
          <th className="pb-1.5 text-left font-semibold" />
          <th className="whitespace-nowrap border-b pb-1.5 pl-2 text-right font-semibold" style={{ borderColor: 'var(--border-main)' }}>Per month</th>
          <th className="whitespace-nowrap border-b pb-1.5 pl-2 pr-2.5 text-right font-semibold" style={{ borderColor: 'var(--border-main)' }}>Per year</th>
        </tr>
      </thead>
      ) : (
      <thead>
        <tr className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          <th className="pb-1 text-left font-medium" />
          <th className="whitespace-nowrap pb-1 pl-2 text-right font-medium">Per month</th>
          <th className="whitespace-nowrap pb-1 pl-2 text-right font-medium">Per year</th>
        </tr>
      </thead>
      )}
      <tbody>
        {earnings ? (
          <>
            <Section title="Earnings" tone="var(--color-success)" />
            {earnings.map((e) => <Row key={e.key} label={e.name} m={e.amount} y={annualOf(e.amount)} muted />)}
          </>
        ) : (
          <>
            <Row label="Fixed Gross" m={b.fixedGross} y={annualOf(b.fixedGross)} />
            {b.additionalGross > 0 && <Row label="Additional earnings" m={b.additionalGross} y={annualOf(b.additionalGross)} muted />}
          </>
        )}
        <Line />
        <Row label="Actual Gross" m={b.actualGross} y={annualOf(b.actualGross)} strong />

        <Section title="Deductions" tone="var(--color-danger)" />
        {d.pfEmployee > 0 && <Row label="PF (employee)" m={d.pfEmployee} y={annualOf(d.pfEmployee)} neg muted />}
        {d.esiEligible && (
          <Row
            label="ESI (employee)"
            m={d.esiEmployee}
            y={annualOf(d.esiEmployee)}
            neg
            muted
            extra={d.esiOverCeiling ? <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>Over the ₹{ctx?.esiRate?.wageCeilingMonthly} ceiling — only in months earned gross stays under it</span> : null}
          />
        )}
        {d.ptEligible && <Row label="Professional Tax" m={d.ptEmployee} y={annualOf(d.ptEmployee)} neg muted />}
        {visibleOther.map((o) => (
          <tr key={o.code}>
            <td className={`whitespace-normal break-words py-1.5 pr-2 ${cellL}`} style={{ color: 'var(--text-secondary)', textDecoration: o.excluded ? 'line-through' : undefined }}>
              {o.name}
              {o.overrideAmount != null && !o.excluded && <span className="ml-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>(edited)</span>}
              {onDeduction && (
                <span className="ml-2 inline-flex gap-2 text-[11px] font-medium">
                  {editing?.code === o.code ? (
                    <>
                      <button type="button" style={{ color: 'var(--primary)' }} onClick={() => { onDeduction.override(o.code, editing.amount === '' ? null : Number(editing.amount)); setEditing(null); }}>Save</button>
                      <button type="button" style={{ color: 'var(--text-muted)' }} onClick={() => setEditing(null)}>Cancel</button>
                    </>
                  ) : (
                    <>
                      {!o.excluded && <button type="button" style={{ color: 'var(--primary)' }} onClick={() => setEditing({ code: o.code, amount: String(o.amount) })}>Edit</button>}
                      <button type="button" style={{ color: o.excluded ? 'var(--primary)' : 'var(--color-danger)' }} onClick={() => onDeduction.toggle(o.code, o.excluded)}>
                        {o.excluded ? 'Add back' : 'Remove'}
                      </button>
                    </>
                  )}
                </span>
              )}
            </td>
            <td className="whitespace-nowrap py-1.5 pl-2 text-right tabular-nums" style={{ color: 'var(--color-danger)' }}>
              {editing?.code === o.code ? (
                <input
                  type="number"
                  step="any"
                  autoFocus
                  value={editing.amount}
                  onChange={(e) => setEditing({ code: o.code, amount: e.target.value })}
                  className="w-24 rounded border px-2 py-0.5 text-right text-sm"
                  style={inputStyle}
                />
              ) : o.excluded ? '—' : `− ${fmtINR(o.amount)}`}
            </td>
            <td className={`whitespace-nowrap py-1.5 pl-2 text-right tabular-nums ${cellR}`} style={{ color: 'var(--color-danger)' }}>{o.excluded ? '—' : `− ${fmtINR(annualOf(o.amount))}`}</td>
          </tr>
        ))}
        {d.componentDeductions.map((o) => <Row key={o.key} label={o.name} m={o.amount} y={annualOf(o.amount)} neg muted />)}
        {d.total === 0 && visibleOther.length === 0 && (
          <tr><td colSpan={3} className={`whitespace-normal py-1 text-xs ${live ? 'pl-2.5 italic' : ''}`} style={{ color: 'var(--text-muted)' }}>No deductions apply.</td></tr>
        )}
        <Line />
        <Row label="Net Pay" m={b.net} y={annualOf(b.net)} strong />

        <Section title="Employer cost" tone="var(--color-info)" />
        {d.pfEmployer > 0 && <Row label="PF (employer)" m={d.pfEmployer} y={annualOf(d.pfEmployer)} muted />}
        {d.esiEmployer > 0 && <Row label="ESI (employer)" m={d.esiEmployer} y={annualOf(d.esiEmployer)} muted />}
        {b.ctcOnly.map((c) => <Row key={c.key} label={c.name} m={c.amount} y={annualOf(c.amount)} muted />)}
        {b.bonusYearly > 0 && <Row label="Bonus (yearly)" m={null} y={b.bonusYearly} muted />}
        {d.employerTotal === 0 && b.ctcOnly.length === 0 && b.bonusYearly === 0 && (
          <tr><td colSpan={3} className={`whitespace-normal py-1 text-xs ${live ? 'pl-2.5 italic' : ''}`} style={{ color: 'var(--text-muted)' }}>None.</td></tr>
        )}
        {live ? (
        <>
        <tr><td colSpan={3} className="h-3" /></tr>
        <tr style={{ backgroundColor: tint('var(--primary)', 14) }}>
          <td className="whitespace-normal rounded-l-lg py-2.5 pl-2.5 pr-2 text-[14px] font-bold" style={{ color: 'var(--primary)' }}>Total CTC</td>
          <td className="whitespace-nowrap py-2.5 pl-2 text-right text-[14px] font-bold tabular-nums" style={{ color: 'var(--primary)' }}>{fmtINR(b.monthlyCtc)}</td>
          <td className="whitespace-nowrap rounded-r-lg py-2.5 pl-2 pr-2.5 text-right text-[14px] font-bold tabular-nums" style={{ color: 'var(--primary)' }}>{fmtINR(b.annualCtc)}</td>
        </tr>
        </>
        ) : (
        <>
        <tr>
          <td colSpan={3}><div className="my-1 border-t-2" style={{ borderColor: 'var(--primary)' }} /></td>
        </tr>
        <tr>
          <td className="whitespace-normal py-1.5 pr-2 font-semibold" style={{ color: 'var(--primary)' }}>Total CTC</td>
          <td className="whitespace-nowrap py-1.5 pl-2 text-right font-semibold tabular-nums" style={{ color: 'var(--primary)' }}>{fmtINR(b.monthlyCtc)}</td>
          <td className="whitespace-nowrap py-1.5 pl-2 text-right font-semibold tabular-nums" style={{ color: 'var(--primary)' }}>{fmtINR(b.annualCtc)}</td>
        </tr>
        </>
        )}
      </tbody>
    </table>
    </LiveSummaryStyle.Provider>
  );
}

export default function EmployeeSalaryDetails({ employeeId, onDirtyChange }: { employeeId: string; onDirtyChange?: (dirty: boolean) => void }) {
  const toast = useToast();
  const readOnly = useEmployeeTabReadOnly();
  const [revisions, setRevisions] = useState<RevisionRow[]>([]);
  const [ctcRows, setCtcRows] = useState<CtcRow[]>([]);
  const [ctx, setCtx] = useState<DeductionContext | null>(null);
  const [lockedThrough, setLockedThrough] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [allComponents, setAllComponents] = useState<SalaryComponentMeta[]>([]);
  const [ctcOptions, setCtcOptions] = useState<CtcOption[]>([]);

  const [form, setForm] = useState<FormState | null>(null);
  const [touched, setTouched] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saving, setSaving] = useState(false);
  const [viewRev, setViewRev] = useState<RevisionRow | null>(null);
  const [deleteRev, setDeleteRev] = useState<RevisionRow | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleting, setDeleting] = useState(false);
  // "Announce to employee" — latest announcement per revision, the open dialog, and the
  // revision just saved (offered for announcing right away).
  const [announcements, setAnnouncements] = useState<Record<number, { at: string; summary: string }>>({});
  const [announceTargets, setAnnounceTargets] = useState<AnnounceTarget[] | null>(null);
  const [justSaved, setJustSaved] = useState<{ revisionId: number; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [sal, ctc] = await Promise.all([
        fetch(`/api/employees/${employeeId}/salary`).then((r) => r.json()),
        fetch(`/api/employees/${employeeId}/ctc`).then((r) => r.json()),
      ]);
      setRevisions(sal.data ?? []);
      setCtx(sal.deductionContext ?? null);
      setLockedThrough(sal.lockedThrough ?? null);
      setAnnouncements(sal.announcements ?? {});
      setCtcRows(ctc.data ?? []);
    } finally {
      setLoading(false);
    }
  }, [employeeId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    fetch('/api/masters/salary-components').then((r) => r.json()).then((j) => setAllComponents(j.data ?? []));
    fetch('/api/masters/salary-components?grossTier=NON_PAYROLL,PAYROLL_HIDDEN').then((r) => r.json()).then((j) => setCtcOptions(j.data ?? []));
  }, []);

  useEffect(() => {
    onDirtyChange?.(form !== null && touched);
  }, [form, touched, onDirtyChange]);

  const componentById = useMemo(() => new Map(allComponents.map((c) => [String(c.id), c])), [allComponents]);
  // CTC-only choices: the masters list plus anything already attached to a
  // CTC row (so an attached component keeps its name even if the masters
  // filter no longer returns it).
  const ctcChoices = useMemo(() => {
    const m = new Map<string, CtcOption>(ctcOptions.map((c) => [String(c.id), c]));
    for (const row of ctcRows) for (const c of row.components ?? []) if (!m.has(String(c.salaryComponentId))) m.set(String(c.salaryComponentId), c.salaryComponent);
    return m;
  }, [ctcOptions, ctcRows]);
  const ctcOptionById = ctcChoices;
  const fixedComponents = allComponents.filter((c) => c.grossTier === 'FIXED');

  // Oldest → newest, for previous/next lookups.
  const chain = useMemo(() => [...revisions].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom)), [revisions]);
  const prevOf = (rev: RevisionRow) => {
    const i = chain.findIndex((r) => r.id === rev.id);
    return i > 0 ? chain[i - 1] : null;
  };
  const nextOf = (rev: RevisionRow) => {
    const i = chain.findIndex((r) => r.id === rev.id);
    return i >= 0 && i < chain.length - 1 ? chain[i + 1] : null;
  };
  const isLocked = (rev: RevisionRow) => lockedThrough !== null && day(rev.effectiveFrom) <= lockedThrough;

  const current = revisions.find((r) => r.effectiveTo === null) ?? null;
  const currentCtc = ctcRows.find((c) => c.effectiveTo === null) ?? null;
  const live = current ? revisionBreakdown(current, pairedCtc(current, ctcRows), ctx) : null;
  const isFixation = !loading && revisions.length === 0;

  // ── Form ──────────────────────────────────────────────────────────────
  // Insurance Applicable on Job Info: the insurance deduction (Masters > Salary
  // Components, "Insurance deduction") comes in only for an eligible employee.
  const insuranceEligible = ctx?.insuranceApplicable ?? false;
  const insuranceSlab = ctx?.insuranceAmount != null && ctx.insuranceAmount > 0 ? String(ctx.insuranceAmount) : null;
  /** Starting amount: the employee's slab for the insurance deduction, else the component's Default Amount. */
  const startAmountOf = (c: SalaryComponentMeta) => (c.isInsurance && insuranceSlab ? insuranceSlab : defaultAmountOf(c));
  const withFixedDefaults = (rows: FormRow[]) => {
    const present = new Set(rows.filter((r) => r.source === 'fixed').map((r) => r.salaryComponentId));
    const missing = fixedComponents.filter((c) => !present.has(String(c.id)) && (!c.isInsurance || insuranceEligible));
    // An Additional-tier insurance deduction is not a Fixed default, so add it for an eligible employee here.
    const anyPresent = new Set(rows.map((r) => r.salaryComponentId));
    const insuranceRows = insuranceEligible
      ? allComponents.filter((c) => c.isInsurance && c.type === 'deduction' && c.grossTier === 'ADDITIONAL' && !anyPresent.has(String(c.id)))
      : [];
    // A Fixed deduction with a Default Amount (Masters > Salary Components) starts at it; Fixed earnings fill from Gross × %.
    return [
      ...missing.map((c) => ({ salaryComponentId: String(c.id), amount: startAmountOf(c), source: 'fixed' as const })),
      ...rows,
      ...insuranceRows.map((c) => ({ salaryComponentId: String(c.id), amount: startAmountOf(c), source: 'manual' as const })),
    ];
  };

  const applyPercentages = (gross: string, rows: FormRow[]) =>
    rows.map((r) => {
      const meta = componentById.get(r.salaryComponentId);
      if (!meta || meta.grossTier !== 'FIXED' || meta.percentOfGross === null) return r;
      return { ...r, amount: gross === '' ? '' : String(round2(((Number(gross) || 0) * meta.percentOfGross) / 100)) };
    });

  const openCreate = () => {
    const y = new Date().getFullYear();
    const carryCtc = (currentCtc?.components ?? []).map((c) => ({ salaryComponentId: String(c.salaryComponentId), amount: String(Number(c.amount)) }));
    setForm({ mode: 'create', effectiveFrom: '', financialYear: `${y}-${y + 1}`, gross: '', rows: withFixedDefaults([]), ctcRows: carryCtc, reason: '' });
    setTouched(false);
  };

  const openEdit = (rev: RevisionRow) => {
    const ctc = pairedCtc(rev, ctcRows);
    setForm({
      mode: 'edit',
      revisionId: rev.id,
      originalFrom: day(rev.effectiveFrom),
      effectiveFrom: day(rev.effectiveFrom),
      financialYear: rev.financialYear ?? '',
      gross: String(Number(rev.grossSalary)),
      rows: withFixedDefaults(
        rev.components.map((c) => ({ salaryComponentId: String(c.salaryComponentId), amount: String(Number(c.amount)), source: c.salaryComponent.grossTier === 'FIXED' ? 'fixed' : 'manual' }))
      ),
      ctcRows: (ctc?.components ?? []).map((c) => ({ salaryComponentId: String(c.salaryComponentId), amount: String(Number(c.amount)) })),
      reason: '',
    });
    setTouched(false);
  };

  const patch = (p: Partial<FormState>) => {
    setForm((f) => (f ? { ...f, ...p } : f));
    setTouched(true);
  };

  const closeForm = () => {
    if (touched) return setConfirmDiscard(true);
    setForm(null);
  };

  const formCalcRows: CalcRow[] = (form?.rows ?? [])
    .filter((r) => r.salaryComponentId)
    .map((r) => ({ ...r, type: componentById.get(r.salaryComponentId)?.type ?? '', name: componentById.get(r.salaryComponentId)?.name }));
  const formBasicId = allComponents.find((c) => c.code === 'BASIC') ? String(allComponents.find((c) => c.code === 'BASIC')!.id) : null;
  const formB = form
    ? salaryBreakdown(
        form.gross,
        formCalcRows,
        form.ctcRows.filter((c) => c.salaryComponentId && c.amount !== '').map((c) => ({ key: c.salaryComponentId, name: ctcOptionById.get(c.salaryComponentId)?.name ?? 'CTC component', amount: Number(c.amount) || 0 })),
        formBasicId,
        ctx
      )
    : null;
  const computedFixed = round2((form?.rows ?? []).filter((r) => r.source === 'fixed' && componentById.get(r.salaryComponentId)?.type === 'earning').reduce((s, r) => s + (Number(r.amount) || 0), 0));
  const grossMismatch = form !== null && form.gross !== '' && Math.abs(computedFixed - (Number(form.gross) || 0)) > 0.01;

  const editingRev = form?.mode === 'edit' ? revisions.find((r) => r.id === form.revisionId) ?? null : null;
  const formPrev = editingRev ? prevOf(editingRev) : current;
  const formNext = editingRev ? nextOf(editingRev) : null;
  const dateChanged = form?.mode === 'edit' && form.effectiveFrom !== '' && form.effectiveFrom !== form.originalFrom;

  const formError = (() => {
    if (!form) return null;
    if (!form.effectiveFrom) return 'Pick the Effective From date';
    if (form.gross === '' || Number(form.gross) <= 0) return 'Enter the Fixed Gross';
    if (lockedThrough && form.effectiveFrom <= lockedThrough) return `Effective From must be after ${showDate(lockedThrough)} — payroll is paid up to that date`;
    if (formPrev && form.effectiveFrom <= day(formPrev.effectiveFrom)) return `Effective From must be after ${showDate(formPrev.effectiveFrom)} (previous revision's start)`;
    if (formNext && form.effectiveFrom >= day(formNext.effectiveFrom)) return `Effective From must be before ${showDate(formNext.effectiveFrom)} (next revision's start)`;
    if (form.mode === 'edit' && form.reason.trim().length < 3) return 'Enter the reason for the change';
    return null;
  })();
  const [showErrors, setShowErrors] = useState(false);

  const save = async () => {
    if (!form || !formB) return;
    if (formError) return setShowErrors(true);
    setSaving(true);
    try {
      const body = {
        financialYear: form.financialYear || undefined,
        grossSalary: Number(form.gross),
        netSalary: formB.net,
        effectiveFrom: form.effectiveFrom,
        components: form.rows.filter((r) => r.salaryComponentId).map((r) => ({ salaryComponentId: Number(r.salaryComponentId), amount: Number(r.amount || 0) })),
        ctc: {
          basic: formB.basic,
          monthlyCtc: formB.monthlyCtc,
          annualCtc: formB.annualCtc,
          employerPf: formB.d.pfEmployer,
          employerEsi: formB.d.esiEmployer,
          components: form.ctcRows.filter((c) => c.salaryComponentId && c.amount !== '').map((c) => ({ salaryComponentId: Number(c.salaryComponentId), amount: Number(c.amount) || 0 })),
        },
        ...(form.mode === 'edit' ? { reason: form.reason.trim() } : {}),
      };
      const res = await fetch(form.mode === 'edit' ? `/api/employees/${employeeId}/salary/${form.revisionId}` : `/api/employees/${employeeId}/salary`, {
        method: form.mode === 'edit' ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Save failed');
      const saved = (await res.json().catch(() => null)) as { id?: number } | null;
      if (saved?.id) {
        setJustSaved({
          revisionId: saved.id,
          text: `Effective ${showDate(form.effectiveFrom)} · Gross ₹${fmtINR(formB.actualGross)} / month · CTC ₹${fmtINR(formB.annualCtc)} / year`,
        });
      }
      toast.success(form.mode === 'edit' ? 'Salary revision updated' : isFixation ? 'Salary fixed' : 'Salary revision added');
      setForm(null);
      setTouched(false);
      setShowErrors(false);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const doDelete = async () => {
    if (!deleteRev) return;
    if (deleteReason.trim().length < 3) return toast.error('Enter a reason for deleting');
    setDeleting(true);
    try {
      const res = await fetch(`/api/employees/${employeeId}/salary/${deleteRev.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: deleteReason.trim() }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Delete failed');
      toast.success('Salary revision deleted');
      setDeleteRev(null);
      setDeleteReason('');
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  };

  // Per-employee Deduction Rate overrides (Remove / Edit / Add back).
  const deductionActions = {
    toggle: async (code: string, excluded: boolean) => {
      if (excluded) await fetch(`/api/employees/${employeeId}/deduction-exclusions?code=${encodeURIComponent(code)}`, { method: 'DELETE' });
      else
        await fetch(`/api/employees/${employeeId}/deduction-exclusions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deductionCode: code }),
        });
      load();
    },
    override: async (code: string, amount: number | null) => {
      if (amount === null) await fetch(`/api/employees/${employeeId}/deduction-exclusions?code=${encodeURIComponent(code)}`, { method: 'DELETE' });
      else
        await fetch(`/api/employees/${employeeId}/deduction-exclusions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deductionCode: code, excluded: false, overrideAmount: amount }),
        });
      load();
    },
  };

  // ── History table ─────────────────────────────────────────────────────
  const columns: Column<RevisionRow>[] = [
    {
      key: 'effectiveFrom',
      label: 'Effective From',
      render: (r) => <span className={r.effectiveTo === null ? 'font-semibold' : ''}>{showDate(r.effectiveFrom)}</span>,
    },
    {
      key: 'effectiveTo',
      label: 'Effective To',
      // Stored effectiveTo is the next revision's start; show the last day it covers.
      render: (r) => (r.effectiveTo ? showDate(dayBefore(r.effectiveTo)) : <Pill>Current</Pill>),
    },
    { key: 'financialYear', label: 'FY', render: (r) => r.financialYear ?? '—' },
    {
      key: 'gross',
      label: 'Gross / month',
      numeric: true,
      // Actual Gross (Fixed + Additional earnings), the same figure as the Gross Salary card.
      render: (r) => fmtINR(r.effectiveTo === null && live ? live.actualGross : revisionBreakdown(r, pairedCtc(r, ctcRows), ctx).actualGross),
    },
    {
      key: 'net',
      label: 'Net / month',
      numeric: true,
      render: (r) => (r.effectiveTo === null && live ? fmtINR(live.net) : r.netSalary != null ? fmtINR(Number(r.netSalary)) : '—'),
    },
    {
      key: 'ctcM',
      label: 'CTC / month',
      numeric: true,
      render: (r) => {
        if (r.effectiveTo === null && live) return fmtINR(live.monthlyCtc);
        const c = pairedCtc(r, ctcRows);
        return c ? fmtINR(Number(c.monthlyCtc)) : '—';
      },
    },
    {
      key: 'ctcY',
      label: 'CTC / year',
      numeric: true,
      render: (r) => {
        if (r.effectiveTo === null && live) return <span className="font-semibold">{fmtINR(live.annualCtc)}</span>;
        const c = pairedCtc(r, ctcRows);
        return c ? fmtINR(Number(c.annualCtc)) : '—';
      },
    },
    {
      key: 'announced',
      label: 'Announced',
      render: (r) =>
        announcements[r.id] ? (
          <span title={announcements[r.id].summary}>
            <Pill><CheckCircle2 size={11} /> {showDate(announcements[r.id].at)}</Pill>
          </span>
        ) : (
          <Pill tone="warning">Not announced</Pill>
        ),
    },
    {
      key: 'actions',
      label: <span className="block text-right">Actions</span>,
      render: (r) => (
        <div className="flex items-center justify-end gap-1.5">
          {isLocked(r) && (
            <span title={`Used in payroll paid up to ${showDate(lockedThrough)}`}>
              <Pill tone="muted"><Lock size={11} /> Payroll paid</Pill>
            </span>
          )}
          {!readOnly && <IconButton label={announcements[r.id] ? 'Announce again' : 'Announce to employee'} tone="primary" onClick={() => setAnnounceTargets([{ revisionId: r.id, label: `Revision effective ${showDate(r.effectiveFrom)}` }])}>
            <Megaphone size={15} />
          </IconButton>}
          <IconButton label="View" onClick={() => setViewRev(r)}><Eye size={15} /></IconButton>
          {!isLocked(r) && !readOnly && (
            <>
              <IconButton label="Edit" tone="primary" onClick={() => openEdit(r)}><Pencil size={15} /></IconButton>
              <IconButton label="Delete" tone="danger" onClick={() => { setDeleteRev(r); setDeleteReason(''); }}><Trash2 size={15} /></IconButton>
            </>
          )}
        </div>
      ),
    },
  ];

  // ── Render ────────────────────────────────────────────────────────────
  const viewCtc = viewRev ? pairedCtc(viewRev, ctcRows) : null;
  const viewB = viewRev ? revisionBreakdown(viewRev, viewCtc, ctx) : null;
  const deletePrev = deleteRev ? prevOf(deleteRev) : null;
  const deleteCtc = deleteRev ? pairedCtc(deleteRev, ctcRows) : null;
  const bonusEstimate = computeBonusPreview(ctx);

  return (
    <div className="space-y-4">
      {live && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi label="Gross Salary" badge={<Pill>Current</Pill>} value={<>₹{fmtINR(live.actualGross)} <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>/ month</span></>} sub={`₹${fmtINR(annualOf(live.actualGross))} / year`} />
          <Kpi label="Net Pay" value={<>₹{fmtINR(live.net)} <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>/ month</span></>} sub={`₹${fmtINR(annualOf(live.net))} / year`} />
          <Kpi label="Monthly CTC" accent value={`₹${fmtINR(live.monthlyCtc)}`} sub="Gross + employer PF/ESI + CTC-only" />
          <Kpi label="Annual CTC" accent value={`₹${fmtINR(live.annualCtc)}`} sub={`Effective from ${showDate(current!.effectiveFrom)}${live.bonusYearly > 0 ? ' · incl. bonus' : ''}`} />
        </div>
      )}

      <SectionCard
        title="Salary & CTC History"
        icon={<SectionIcon.Wallet />}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {current && (
              <>
                <PreviewButton source={`/api/employees/${employeeId}/salary/breakup`} title="CTC Break-Up" fileName={`ctc-breakup-${employeeId}.pdf`} />
                <Button variant="secondary" size="sm" onClick={() => downloadUrl(`/api/employees/${employeeId}/salary/breakup`)} leftIcon={<Icon name="export" size={14} />}>
                  CTC Break-Up
                </Button>
              </>
            )}
            {!readOnly && (
              <Button variant="primary" size="sm" onClick={openCreate} leftIcon={<Plus size={14} />}>
                {isFixation ? 'Fix Salary' : 'New Revision'}
              </Button>
            )}
          </div>
        }
      >
        <div className="space-y-3">
          {justSaved && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3" style={{ borderColor: tint('var(--primary)', 35), backgroundColor: tint('var(--primary)', 8) }}>
              <div className="text-sm" style={{ color: 'var(--text-primary)' }}>
                <span className="font-semibold">Salary revision saved</span>
                <span className="ml-2 text-xs" style={{ color: 'var(--text-secondary)' }}>{justSaved.text}</span>
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" onClick={() => setJustSaved(null)}>Later</Button>
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<Megaphone size={14} />}
                  onClick={() => {
                    const r = revisions.find((x) => x.id === justSaved.revisionId);
                    setAnnounceTargets([{ revisionId: justSaved.revisionId, label: r ? `Revision effective ${showDate(r.effectiveFrom)}` : 'Salary revision' }]);
                    setJustSaved(null);
                  }}
                >
                  Announce to employee
                </Button>
              </div>
            </div>
          )}
          <DataTable columns={columns} data={revisions} loading={loading} emptyMessage="No salary fixed yet. Use Fix Salary to add the first structure." />
          <div className="flex items-start gap-2 rounded-lg px-3 py-2 text-xs" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
            <Info size={14} className="mt-0.5 shrink-0" />
            <span>
              Every edit and delete is saved in this employee&apos;s Activity tab with the old value, new value, who and when, and the reason.
              {lockedThrough ? ` Revisions used in payroll paid up to ${showDate(lockedThrough)} are locked.` : ''}
            </span>
          </div>
        </div>
      </SectionCard>

      {/* ── Add / Edit ─────────────────────────────────────────────── */}
      {form && formB && (
        <OverlayModal
          open
          size="7xl"
          onClose={closeForm}
          title={form.mode === 'edit' ? 'Edit Salary Revision' : isFixation ? 'Fix Salary' : 'New Salary Revision'}
          subtitle={form.mode === 'edit' ? `Revision effective ${showDate(form.originalFrom)}` : 'Type any amount per month or per year — the other side fills itself'}
          footer={
            <div className="flex w-full items-center justify-between gap-3">
              <span className="text-xs" style={{ color: showErrors && formError ? 'var(--color-danger)' : 'var(--text-muted)' }}>
                {showErrors && formError ? formError : '* Required'}
              </span>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={closeForm}>Cancel</Button>
                <Button variant="primary" onClick={save} loading={saving}>
                  {form.mode === 'edit' ? 'Save Changes' : isFixation ? 'Fix Salary' : 'Add Revision'}
                </Button>
              </div>
            </div>
          }
        >
          <div className="grid grid-cols-1 gap-5 pb-2 xl:grid-cols-[minmax(0,1fr)_420px]">
            <div className="space-y-4 min-w-0">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Effective From *</label>
                  <DateInput
                    value={form.effectiveFrom}
                    onChange={(e) => patch({ effectiveFrom: e.target.value })}
                    className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
                    style={{ ...inputStyle, borderColor: dateChanged ? 'var(--color-warning)' : 'var(--border-main)' }}
                  />
                  {dateChanged && <p className="mt-1 text-xs" style={{ color: 'var(--color-warning)' }}>Changed — was {showDate(form.originalFrom)}</p>}
                </div>
                <div>
                  <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Financial Year</label>
                  <div className="mt-1 flex items-center gap-1">
                    {(() => {
                      const years = Array.from({ length: 11 }, (_, i) => new Date().getFullYear() - 5 + i);
                      const [f, t] = (form.financialYear || '').split('-');
                      const from = f ? Number(f) : new Date().getFullYear();
                      const to = t ? Number(t) : from + 1;
                      return (
                        <>
                          <div className="w-full">
                            <SearchableSelect value={from} onChange={(v) => patch({ financialYear: `${v}-${Number(v) + 1}` })} options={years.map((y) => ({ label: String(y), value: y }))} />
                          </div>
                          <span style={{ color: 'var(--text-muted)' }}>–</span>
                          <div className="w-full">
                            <SearchableSelect value={to} onChange={(v) => patch({ financialYear: `${from}-${v}` })} options={years.map((y) => ({ label: String(y), value: y }))} />
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border p-4" style={{ borderColor: tint('var(--primary)', 35), backgroundColor: tint('var(--primary)', 7) }}>
                <div className="grid grid-cols-[minmax(0,1fr)_36px_minmax(0,1fr)] items-end gap-2">
                  <div>
                    <label className="text-xs font-medium" style={{ color: 'var(--primary)' }}>Fixed Gross — per month *</label>
                    <div className="mt-1">
                      <MoneyInput period="month" monthly={form.gross} highlight onChange={(v) => patch({ gross: v, rows: applyPercentages(v, form.rows) })} />
                    </div>
                  </div>
                  <div className="mb-0.5 flex h-9 w-9 items-center justify-center rounded-full" style={{ backgroundColor: 'var(--primary)', color: '#fff' }}>
                    <ArrowLeftRight size={16} />
                  </div>
                  <div>
                    <label className="text-xs font-medium" style={{ color: 'var(--primary)' }}>Fixed Gross — per year</label>
                    <div className="mt-1">
                      <MoneyInput period="year" monthly={form.gross} onChange={(v) => patch({ gross: v, rows: applyPercentages(v, form.rows) })} />
                    </div>
                  </div>
                </div>
                <p className="mt-2 flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  <Info size={13} /> Type in either box. Components with a % of Gross fill themselves.
                </p>
                {grossMismatch && (
                  <p className="mt-1 text-xs" style={{ color: 'var(--color-warning)' }}>
                    Fixed components add up to ₹{fmtINR(computedFixed)}, not ₹{fmtINR(Number(form.gross) || 0)}.{' '}
                    <button type="button" className="font-medium underline" style={{ color: 'var(--primary)' }} onClick={() => patch({ gross: String(computedFixed) })}>
                      Use ₹{fmtINR(computedFixed)}
                    </button>
                  </p>
                )}
              </div>

              <div className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--border-main)' }}>
                <table className="w-full table-fixed text-sm">
                  <thead>
                    <tr className="text-xs" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
                      <th className="px-3 py-2 text-left font-medium">Component</th>
                      <th className="w-16 px-1.5 py-2 text-right font-medium">% Gross</th>
                      <th className="w-32 px-1.5 py-2 text-right font-medium">Per month</th>
                      <th className="w-32 px-1.5 py-2 text-right font-medium">Per year</th>
                      <th className="w-10 px-1 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {form.rows.map((row, idx) => {
                      const meta = componentById.get(row.salaryComponentId);
                      const auto = meta?.grossTier === 'FIXED' && meta.percentOfGross !== null;
                      const pickedElsewhere = new Set(form.rows.filter((r, i) => i !== idx && r.salaryComponentId).map((r) => r.salaryComponentId));
                      const options = allComponents.filter((c) => c.grossTier === (row.source === 'fixed' ? 'FIXED' : 'ADDITIONAL') && !pickedElsewhere.has(String(c.id)));
                      const setAmount = (v: string) => patch({ rows: form.rows.map((r, i) => (i === idx ? { ...r, amount: v } : r)) });
                      return (
                        <tr key={idx} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                          <td className="px-3 py-1.5">
                            <SearchableSelect
                              value={row.salaryComponentId}
                              placeholder="Select component"
                              options={options.map((c) => ({ label: `${c.name}${c.type === 'deduction' ? ' (deduction)' : ''}`, value: c.id }))}
                              onChange={(v) => {
                                const id = String(v);
                                const m = componentById.get(id);
                                const amount =
                                  m && m.grossTier === 'FIXED' && m.percentOfGross !== null && form.gross !== ''
                                    ? String(round2(((Number(form.gross) || 0) * m.percentOfGross) / 100))
                                    : m && defaultAmountOf(m) !== ''
                                      ? defaultAmountOf(m)
                                      : row.amount;
                                patch({ rows: form.rows.map((r, i) => (i === idx ? { ...r, salaryComponentId: id, amount } : r)) });
                              }}
                            />
                          </td>
                          <td className="px-2 py-1.5 text-right text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>{auto ? `${meta!.percentOfGross}%` : '—'}</td>
                          <td className="px-1.5 py-1.5"><MoneyInput period="month" monthly={row.amount} readOnly={auto} onChange={setAmount} /></td>
                          <td className="px-1.5 py-1.5"><MoneyInput period="year" monthly={row.amount} readOnly={auto} onChange={setAmount} /></td>
                          <td className="px-2 py-1.5 text-center">
                            {row.source === 'manual' && (
                              <IconButton label="Remove component" tone="danger" onClick={() => patch({ rows: form.rows.filter((_, i) => i !== idx) })}><Trash2 size={14} /></IconButton>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    <tr className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                      <td colSpan={5} className="px-3 py-2">
                        <button type="button" className="inline-flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--primary)' }} onClick={() => patch({ rows: [...form.rows, { salaryComponentId: '', amount: '', source: 'manual' }] })}>
                          <Plus size={14} /> Add component
                        </button>
                      </td>
                    </tr>

                    <tr style={{ backgroundColor: 'var(--bg-subtle)' }}>
                      <td colSpan={5} className="px-3 py-1.5 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                        CTC-only components — part of CTC, not of Gross or a normal payroll earning (e.g. Variable Pay, Performance Incentive)
                      </td>
                    </tr>
                    {form.ctcRows.map((row, idx) => {
                      const picked = new Set(form.ctcRows.filter((r, i) => i !== idx && r.salaryComponentId).map((r) => r.salaryComponentId));
                      const setAmount = (v: string) => patch({ ctcRows: form.ctcRows.map((r, i) => (i === idx ? { ...r, amount: v } : r)) });
                      return (
                        <tr key={`ctc-${idx}`} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                          <td className="px-3 py-1.5">
                            <SearchableSelect
                              value={row.salaryComponentId}
                              placeholder="Select CTC-only component"
                              options={[...ctcChoices.values()].filter((o) => !picked.has(String(o.id))).map((o) => ({ label: o.name, value: o.id }))}
                              onChange={(v) => patch({ ctcRows: form.ctcRows.map((r, i) => (i === idx ? { ...r, salaryComponentId: String(v) } : r)) })}
                            />
                          </td>
                          <td className="px-2 py-1.5 text-right text-xs" style={{ color: 'var(--text-muted)' }}>—</td>
                          <td className="px-1.5 py-1.5"><MoneyInput period="month" monthly={row.amount} onChange={setAmount} /></td>
                          <td className="px-1.5 py-1.5"><MoneyInput period="year" monthly={row.amount} onChange={setAmount} /></td>
                          <td className="px-2 py-1.5 text-center">
                            <IconButton label="Remove CTC-only component" tone="danger" onClick={() => patch({ ctcRows: form.ctcRows.filter((_, i) => i !== idx) })}><Trash2 size={14} /></IconButton>
                          </td>
                        </tr>
                      );
                    })}
                    <tr className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                      <td colSpan={5} className="px-3 py-2">
                        {ctcChoices.size <= form.ctcRows.filter((r) => r.salaryComponentId).length ? (
                          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>No more CTC-only components to add — create one under Masters &gt; Salary Components with Gross Tier = Non-Payroll.</span>
                        ) : (
                          <button type="button" className="inline-flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--primary)' }} onClick={() => patch({ ctcRows: [...form.ctcRows, { salaryComponentId: '', amount: '' }] })}>
                            <Plus size={14} /> Add CTC-only component
                          </button>
                        )}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {form.mode === 'edit' && (
                <div>
                  <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Reason for change * <span className="font-normal" style={{ color: 'var(--text-muted)' }}>(saved in the Activity log)</span>
                  </label>
                  <textarea
                    value={form.reason}
                    onChange={(e) => patch({ reason: e.target.value })}
                    rows={2}
                    maxLength={500}
                    placeholder="Effective date corrected as per HR approval mail"
                    className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
                    style={{ ...inputStyle, borderColor: showErrors && form.reason.trim().length < 3 ? 'var(--color-danger)' : 'var(--border-main)' }}
                  />
                </div>
              )}
            </div>

            <div className="space-y-3">
              <div className="rounded-xl border p-4 shadow-sm" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
                <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                  <span className="relative flex h-2 w-2" aria-hidden>
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" style={{ backgroundColor: 'var(--color-success)' }} />
                    <span className="relative inline-flex h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--color-success)' }} />
                  </span>
                  Live summary
                </h4>
                <Breakdown b={formB} ctx={ctx} onDeduction={deductionActions} compact />
              </div>
              {bonusEstimate !== null && bonusEstimate > 0 && (
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Year-end bonus estimate from Basic already paid this year: ₹{fmtINR(bonusEstimate)}. The payable amount comes from Payroll &gt; Bonus.
                </p>
              )}
              {formPrev && form.effectiveFrom !== '' && (form.mode === 'create' || dateChanged) && form.effectiveFrom > day(formPrev.effectiveFrom) && (
                <div className="flex gap-2 rounded-lg px-3 py-2.5 text-xs" style={{ backgroundColor: tint('var(--color-warning)', 14), color: 'var(--text-primary)' }}>
                  <CalendarDays size={14} className="mt-0.5 shrink-0" style={{ color: 'var(--color-warning)' }} />
                  <span>
                    The revision from {showDate(formPrev.effectiveFrom)} will now end on <b>{showDate(dayBefore(form.effectiveFrom))}</b>
                    {form.mode === 'edit' && form.originalFrom ? ` (was ${showDate(dayBefore(form.originalFrom))})` : ''}, so there is no gap.
                  </span>
                </div>
              )}
              {form.mode === 'edit' && (
                <div className="flex gap-2 rounded-lg px-3 py-2.5 text-xs" style={{ backgroundColor: tint('var(--primary)', 10), color: 'var(--text-primary)' }}>
                  <History size={14} className="mt-0.5 shrink-0" style={{ color: 'var(--primary)' }} />
                  <span>On save, the old and new values and your reason are logged in the Activity tab.</span>
                </div>
              )}
            </div>
          </div>
        </OverlayModal>
      )}

      <ConfirmDialog
        title="Discard changes?"
        message="What you typed in this salary form will be lost."
        confirmLabel="Discard"
        layer="nested"
        isOpen={confirmDiscard}
        onConfirm={() => { setConfirmDiscard(false); setForm(null); setTouched(false); setShowErrors(false); }}
        onClose={() => setConfirmDiscard(false)}
      />

      {/* ── View ───────────────────────────────────────────────────── */}
      {viewRev && viewB && (
        <OverlayModal
          open
          size="lg"
          onClose={() => setViewRev(null)}
          title="Salary revision"
          subtitle={`${showDate(viewRev.effectiveFrom)} → ${viewRev.effectiveTo ? showDate(dayBefore(viewRev.effectiveTo)) : 'Current'}${viewRev.financialYear ? ` · FY ${viewRev.financialYear}` : ''}`}
          footer={
            <div className="flex w-full justify-end gap-2">
              {viewRev && (
                <Button variant="secondary" leftIcon={<Icon name="export" size={14} />} onClick={() => downloadUrl(`/api/employees/${employeeId}/salary/breakup?revisionId=${viewRev.id}`)}>
                  CTC Break-Up
                </Button>
              )}
              <Button variant="primary" onClick={() => setViewRev(null)}>Close</Button>
            </div>
          }
        >
          <div className="space-y-3 pb-2">
            <Breakdown
              b={viewB}
              ctx={ctx}
              earnings={viewRev.components
                .filter((c) => c.salaryComponent.type === 'earning')
                .map((c) => ({ key: String(c.salaryComponentId), name: c.salaryComponent.name, amount: Number(c.amount) }))}
            />
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {viewRev.effectiveTo
                ? 'Deductions and employer cost are worked out with today\'s PF/ESI/PT settings. What was actually paid is on that month\'s payslip.'
                : 'Worked out live from today\'s PF/ESI/PT settings. Payroll recalculates with attendance and LOP each month.'}
              {!viewCtc && viewRev.effectiveTo ? ' No CTC row was saved for this revision.' : ''}
            </p>
          </div>
        </OverlayModal>
      )}

      {/* ── Delete ─────────────────────────────────────────────────── */}
      {deleteRev && (
        <OverlayModal
          open
          size="md"
          onClose={() => setDeleteRev(null)}
          title="Delete this salary revision?"
          subtitle="It is removed from salary history. Its details stay in the Activity log."
          footer={
            <div className="flex w-full justify-end gap-2">
              <Button variant="secondary" onClick={() => setDeleteRev(null)}>Cancel</Button>
              <Button variant="danger" onClick={doDelete} loading={deleting} leftIcon={<Trash2 size={14} />}>Delete Revision</Button>
            </div>
          }
        >
          <div className="space-y-3 pb-2 text-sm">
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
              {[
                ['Effective', `${showDate(deleteRev.effectiveFrom)} – ${deleteRev.effectiveTo ? showDate(dayBefore(deleteRev.effectiveTo)) : 'Current'}`],
                ['Gross / month', `₹${fmtINR(Number(deleteRev.grossSalary))}`],
                ['CTC / month', deleteCtc ? `₹${fmtINR(Number(deleteCtc.monthlyCtc))}` : '—'],
                ['CTC / year', deleteCtc ? `₹${fmtINR(Number(deleteCtc.annualCtc))}` : '—'],
              ].map(([k, v]) => (
                <div key={k}>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{k}</div>
                  <div className="font-medium" style={{ color: 'var(--text-primary)' }}>{v}</div>
                </div>
              ))}
            </div>
            <div className="flex gap-2 rounded-lg px-3 py-2.5 text-xs" style={{ backgroundColor: tint('var(--color-warning)', 14), color: 'var(--text-primary)' }}>
              <CalendarDays size={14} className="mt-0.5 shrink-0" style={{ color: 'var(--color-warning)' }} />
              <span>
                {deletePrev
                  ? deleteRev.effectiveTo === null
                    ? <>The revision from {showDate(deletePrev.effectiveFrom)} becomes the <b>current</b> salary again.</>
                    : <>The revision from {showDate(deletePrev.effectiveFrom)} will be extended to <b>{showDate(dayBefore(deleteRev.effectiveTo))}</b> to close the gap.</>
                  : revisions.length === 1
                    ? <>This is the only revision — the employee will have <b>no salary details</b> until a new one is added.</>
                    : <>This is the first revision; the next one keeps its own start date.</>}
              </span>
            </div>
            <div>
              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Reason for delete *</label>
              <textarea
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                rows={2}
                maxLength={500}
                autoFocus
                placeholder="Duplicate entry created by mistake"
                className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
                style={inputStyle}
              />
            </div>
          </div>
        </OverlayModal>
      )}
      {announceTargets && (
        <AnnounceDialog
          targets={announceTargets}
          onClose={() => setAnnounceTargets(null)}
          onDone={() => load()}
        />
      )}
    </div>
  );
}
