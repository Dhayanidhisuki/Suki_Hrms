'use client';

import { Suspense, useState, useEffect, useMemo, useCallback, useRef, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  ArrowLeftRight, ArrowRight, BookOpen, Briefcase, ChartColumn, ChartPie, Check, CheckCheck, CircleArrowUp, CircleCheck, ClipboardCheck, Cpu, GraduationCap, Handshake,
  Inbox, Layers, Monitor, Plus, Presentation, RefreshCw, Scale, ShieldAlert, Tag, Target, TrendingUp, TriangleAlert, User, UserCheck, UserPlus, Users, Wrench, X,
} from 'lucide-react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, PageHeader, PeriodFilter, PersonCell, StatusBadge, RowIconButton, useConfirm } from '@/components/ui';
import type { BadgeTone, Column, FieldDef, KPITone } from '@/components/ui';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { useStatusTabs, humanizeStatus } from '@/hooks/useStatusTabs';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { employeeOrgFilters } from '@/hooks/employeeOrgFilters';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useReportPeriod } from '@/hooks/useReportPeriod';
import type { ReportPeriod } from '@/lib/reportPeriod';
import { empId } from '@/lib/employeeId';
import { useWaitingManagers, WaitingManagerNote } from '@/components/approvals/WaitingManager';
import EmployeeGapPicker, { needValuesFromGap, useEmployeeGaps, type EmployeeGap } from '@/components/learning/EmployeeGapPicker';

interface TrainingNeed {
  id: number;
  employeeId: number;
  competencyId: number | null;
  trainingProgramId: number | null;
  source: string;
  reason: string | null;
  priority: string;
  status: string;
  tnaReference: string | null;
  tnaYear: number | null;
  category: string | null;
  skillId: number | null;
  currentLevelId: number | null;
  requiredLevelId: number | null;
  gapLevel: string | null;
  businessImpact: string | null;
  isMandatory: boolean;
  proposedMethod: string | null;
  proposedTrainer: string | null;
  targetDate: string | null;
  estimatedCost: number | string | null;
  managerRemarks: string | null;
  createdAt: string;
}

interface ApiResponse {
  data: TrainingNeed[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

const STATUS_TONE: Record<string, BadgeTone> = {
  APPROVED: 'success',
  RESOLVED: 'success',
  REJECTED: 'danger',
  RETURNED: 'warning',
};

// TNA lifecycle. The list is server-paged, so the pills carry no counts and
// the selected status goes to the API as `status`.
const NEED_STATUSES = ['DRAFT', 'SUBMITTED', 'PENDING', 'RETURNED', 'APPROVED', 'REJECTED', 'PLANNED', 'RESOLVED'];
const getNeedStatus = (n: TrainingNeed) => n.status;
// The API accepts `source`, `priority`, `tnaYear` and `programId`; all go server-side.
const PRIORITY_OPTIONS = [{ value: 'LOW', label: 'Low' }, { value: 'MEDIUM', label: 'Medium' }, { value: 'HIGH', label: 'High' }];

const fields: FieldDef[] = [
  { name: 'employeeId', label: 'Employee', type: 'select', required: true, typeToSearch: true, placeholder: 'Choose an employee',
    info: 'The person who needs the training.' },
  { name: 'competencyId', label: 'Competency', type: 'select', typeToSearch: true, placeholder: 'Optional',
    info: 'A wider ability the gap belongs to, such as Quality Awareness. Leave empty if the need is about one skill only.' },
  { name: 'trainingProgramId', label: 'Training Program', type: 'select', typeToSearch: true, placeholder: 'Optional',
    info: 'The course you think will close the gap. Leave empty if you are not sure yet — it can be chosen later when planning.' },
  // §8: source options mirror TNA_SOURCES in @/lib/validations/learning.
  { name: 'source', label: 'Source', type: 'select', options: [
    { value: 'SKILL_GAP', label: 'Skill Gap' },
    { value: 'COMPETENCY_GAP', label: 'Competency Gap' },
    { value: 'PERFORMANCE', label: 'Performance' },
    { value: 'MANAGER_RECOMMENDATION', label: 'Manager Recommendation' },
    { value: 'EMPLOYEE_REQUEST', label: 'Employee Request' },
    { value: 'MANDATORY', label: 'Mandatory' },
    { value: 'NEW_JOINING', label: 'New Joining' },
    { value: 'PROMOTION', label: 'Promotion' },
    { value: 'TRANSFER', label: 'Transfer' },
    { value: 'BUSINESS_REQUIREMENT', label: 'Business Requirement' },
    { value: 'CAREER_DEVELOPMENT', label: 'Career Development' },
    { value: 'AUDIT_FINDING', label: 'Audit Finding' },
    { value: 'CUSTOMER_REQUIREMENT', label: 'Customer Requirement' },
    { value: 'LEGAL_REGULATORY', label: 'Legal / Regulatory' },
    { value: 'SUCCESSION_PLANNING', label: 'Succession Planning' },
    { value: 'REFRESHER', label: 'Refresher' },
    { value: 'RETRAINING', label: 'Retraining' },
    // legacy values still accepted by the API
    { value: 'EMPLOYEE', label: 'Employee (legacy)' },
    { value: 'GAP', label: 'Gap (legacy)' },
    { value: 'MANAGER', label: 'Manager (legacy)' },
    { value: 'SYSTEM', label: 'System (legacy)' },
    { value: 'OTHER', label: 'Other' },
  ], defaultValue: 'SKILL_GAP', info: 'Where this need came from. Example: Skill Gap when the skill matrix shows the person below the level their job needs.' },
  { name: 'priority', label: 'Priority', type: 'select', options: [
    { value: 'LOW', label: 'Low' },
    { value: 'MEDIUM', label: 'Medium' },
    { value: 'HIGH', label: 'High' },
  ], defaultValue: 'MEDIUM', info: 'How soon the training is needed. High needs are planned first.' },
  { name: 'reason', label: 'Reason', type: 'textarea', placeholder: 'Why is this training needed?' },
  // §7.2 extended TNA attributes (all optional).
  { name: 'tnaYear', label: 'TNA Year', type: 'number', placeholder: 'e.g. 2026',
    info: 'The yearly training plan this need goes into. Example: 2026.' },
  { name: 'category', label: 'Category', type: 'text', placeholder: 'e.g. Technical',
    info: 'A simple group for reports, such as Technical, Safety or Soft Skills. Leave empty if not needed.' },
  { name: 'skillId', label: 'Skill', type: 'select', typeToSearch: true, placeholder: 'Optional',
    info: 'The exact skill the person is short of, such as Machine Setting. Leave empty if the need is not about one skill.' },
  { name: 'currentLevelId', label: 'Current Level', type: 'select', placeholder: 'Level now',
    info: 'How good the person is at this skill today. Example: 1 · Beginner.' },
  { name: 'requiredLevelId', label: 'Required Level', type: 'select', placeholder: 'Level needed',
    info: 'The level their job needs. The gap is the difference between this and the current level.' },
  { name: 'gapLevel', label: 'Gap Level', type: 'select', options: [
    { value: 'LOW', label: 'Low' },
    { value: 'MEDIUM', label: 'Medium' },
    { value: 'HIGH', label: 'High' },
    { value: 'CRITICAL', label: 'Critical' },
  ], info: 'How big the gap is. Critical means the person cannot do the job safely or correctly without this training.' },
  { name: 'isMandatory', label: 'Mandatory', type: 'checkbox', info: 'Tick if the training is required by law, a customer or company rule, so it cannot be skipped.' },
  { name: 'businessImpact', label: 'Business Impact', type: 'textarea', info: 'What goes wrong today because of the gap. Example: more rejects on Line 2.' },
  { name: 'proposedMethod', label: 'Proposed Method', type: 'text', placeholder: 'e.g. Classroom / Online', info: 'How the training could be given: Classroom, Online, On the Job, etc.' },
  { name: 'proposedTrainer', label: 'Proposed Trainer', type: 'text', info: 'Name of a person or vendor who could teach it. Leave empty if not known.' },
  { name: 'targetDate', label: 'Target Date', type: 'date', info: 'The date by which the training should be done.' },
  { name: 'estimatedCost', label: 'Estimated Cost', type: 'number', info: 'Rough cost in rupees, if known. Leave empty for in-house training with no cost.' },
  { name: 'managerRemarks', label: 'Manager Remarks', type: 'textarea', info: 'Any note from the manager for the approver.' },
];

const SOURCE_OPTIONS = (fields.find((f) => f.name === 'source')?.options ?? []).map((o) => ({ value: String(o.value), label: o.label }));
const THIS_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = Array.from({ length: 6 }, (_, i) => String(THIS_YEAR + 1 - i)).map((y) => ({ value: y, label: y }));

// ── Row visuals ─────────────────────────────────────────────────────────────
type IconType = typeof Inbox;
/** Source chip: icon, tone and a short label for the long names (full name in the tooltip). */
const SOURCE_STYLE: Record<string, { icon: IconType; tone: BadgeTone; short?: string }> = {
  SKILL_GAP: { icon: ChartColumn, tone: 'warning' },
  GAP: { icon: ChartColumn, tone: 'warning' },
  COMPETENCY_GAP: { icon: Target, tone: 'warning' },
  PERFORMANCE: { icon: TrendingUp, tone: 'info' },
  MANAGER_RECOMMENDATION: { icon: UserCheck, tone: 'info', short: 'Manager Rec.' },
  MANAGER: { icon: UserCheck, tone: 'info' },
  EMPLOYEE_REQUEST: { icon: User, tone: 'neutral', short: 'Employee Req.' },
  EMPLOYEE: { icon: User, tone: 'neutral' },
  MANDATORY: { icon: ShieldAlert, tone: 'danger' },
  NEW_JOINING: { icon: UserPlus, tone: 'success' },
  PROMOTION: { icon: CircleArrowUp, tone: 'success' },
  TRANSFER: { icon: ArrowLeftRight, tone: 'neutral' },
  BUSINESS_REQUIREMENT: { icon: Briefcase, tone: 'info', short: 'Business Req.' },
  CAREER_DEVELOPMENT: { icon: GraduationCap, tone: 'accent', short: 'Career Dev.' },
  AUDIT_FINDING: { icon: ClipboardCheck, tone: 'accent' },
  CUSTOMER_REQUIREMENT: { icon: Handshake, tone: 'info', short: 'Customer Req.' },
  LEGAL_REGULATORY: { icon: Scale, tone: 'danger' },
  SUCCESSION_PLANNING: { icon: Users, tone: 'accent', short: 'Succession' },
  REFRESHER: { icon: RefreshCw, tone: 'success' },
  RETRAINING: { icon: RefreshCw, tone: 'warning' },
  SYSTEM: { icon: Cpu, tone: 'neutral' },
  OTHER: { icon: Tag, tone: 'neutral' },
};
const PRIORITY_TONE: Record<string, BadgeTone> = { HIGH: 'danger', MEDIUM: 'warning', LOW: 'neutral' };
const GAP_TONE: Record<string, BadgeTone> = { CRITICAL: 'danger', HIGH: 'warning', MEDIUM: 'info', LOW: 'neutral' };
/** Statuses that still carry Approve / Return / Reject. */
const isAwaiting = (s: string) => s === 'SUBMITTED' || s === 'DRAFT' || s === 'PENDING';
/** Coloured bottom edge per KPI tone (literal classes so Tailwind emits them). */
const KPI_EDGE: Record<KPITone, string> = {
  info: '!border-b-4 !border-b-[color:var(--color-info)]',
  success: '!border-b-4 !border-b-[color:var(--color-success)]',
  warning: '!border-b-4 !border-b-[color:var(--color-warning)]',
  danger: '!border-b-4 !border-b-[color:var(--color-danger)]',
  accent: '!border-b-4 !border-b-[color:var(--primary)]',
};

/** "2 · Supervised" -> "L2 Supervised". */
const levelShort = (label: string) => label.replace(/^(\d+)\s*·\s*/, 'L$1 ');

/** Current or required level box: amber for where the person is, green for where they need to be. */
function LevelBox({ children, tone }: { children: ReactNode; tone: 'warning' | 'success' }) {
  return (
    <span
      className="inline-flex items-center whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[10px] font-semibold"
      style={{
        backgroundColor: `var(--color-${tone}-bg)`,
        color: `var(--color-${tone}-text)`,
        borderColor: `color-mix(in srgb, var(--color-${tone}) 35%, transparent)`,
      }}
    >
      {children}
    </span>
  );
}

/** A loose icon for the free-text proposed method. */
function methodIcon(method: string): IconType {
  const m = method.toLowerCase();
  if (/blend/.test(m)) return Layers;
  if (/online|e-?learn|virtual|web|video/.test(m)) return Monitor;
  if (/job|ojt|shop|floor|practical|hands/.test(m)) return Wrench;
  if (/class|workshop|seminar/.test(m)) return Presentation;
  if (/vendor|extern|certif/.test(m)) return GraduationCap;
  return BookOpen;
}

/** Parts of a calendar day, from a date-only value or a timestamp. */
function dayParts(v: string | null | undefined): [number, number, number] | null {
  const k = dayKey(v);
  if (!k) return null;
  const [y, m, d] = k.split('-').map(Number);
  return [y, m, d];
}
const fmtDay = (v: string | null | undefined) => {
  const p = dayParts(v);
  return p ? new Date(p[0], p[1] - 1, p[2]).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
};
/** Whole days from today to the date (negative once it has passed). */
function daysUntil(v: string | null | undefined): number | null {
  const p = dayParts(v);
  if (!p) return null;
  const now = new Date();
  return Math.round((Date.UTC(p[0], p[1] - 1, p[2]) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000);
}
const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const costOf = (v: number | string | null) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

/** One removable "Active criteria" chip. */
function CriteriaChip({ label, onClear }: { label: string; onClear?: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>
      {label}
      {onClear && (
        <button type="button" onClick={onClear} aria-label={`Clear ${label}`} className="rounded-sm opacity-70 transition-opacity hover:opacity-100">
          <X className="h-3 w-3" aria-hidden />
        </button>
      )}
    </span>
  );
}

// ── Period: Monthly / Weekly / Day, or All time ────────────────────────────
/** Calendar day ("YYYY-MM-DD") of a date-only value, or the local day of a timestamp. */
function dayKey(v: string | null | undefined): string {
  if (!v) return '';
  if (/^\d{4}-\d{2}-\d{2}(T00:00:00(\.000)?Z)?$/.test(v)) return v.slice(0, 10);
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "All time" pill + the shared PeriodFilter; picking a period turns All time off. */
function PeriodControl({ basis, allTime, setAllTime, period, setPeriod }: {
  basis: string; allTime: boolean; setAllTime: (v: boolean) => void; period: ReportPeriod; setPeriod: (p: ReportPeriod) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {basis && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{basis}</span>}
      <button
        type="button"
        aria-pressed={allTime}
        onClick={() => setAllTime(!allTime)}
        className={`inline-flex h-7 items-center whitespace-nowrap rounded-full border px-3 text-[11px] font-medium transition-colors ${
          allTime
            ? 'border-transparent bg-[var(--primary)] text-white shadow-sm'
            : 'border-[var(--border-main)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        All time
      </button>
      <div className={allTime ? 'opacity-60' : undefined}>
        <PeriodFilter value={period} onChange={(p) => { setPeriod(p); setAllTime(false); }} />
      </div>
    </div>
  );
}

// useSearchParams needs a Suspense boundary for the static prerender.
export default function TrainingNeedsPage() {
  return (
    <Suspense fallback={null}>
      <TrainingNeedsContent />
    </Suspense>
  );
}

interface Lookup { value: number; label: string }

/** Pre-fill keys accepted in the URL, mapped to form fields. */
const PREFILL_PARAMS: [string, string][] = [
  ['employeeId', 'employeeId'],
  ['skillId', 'skillId'],
  ['currentLevelId', 'currentLevelId'],
  ['requiredLevelId', 'requiredLevelId'],
  ['programId', 'trainingProgramId'],
];

function TrainingNeedsContent() {
  const searchParams = useSearchParams();
  const [records, setRecords] = useState<TrainingNeed[]>([]);
  const waiting = useWaitingManagers('TRAINING', records);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = usePersistedState('search', '');
  const tabs = useStatusTabs<TrainingNeed>([], getNeedStatus, { statuses: NEED_STATUSES, hideCounts: true });
  const statusFilter = tabs.value.toUpperCase();
  const [priorityFilter, setPriorityFilter] = usePersistedState('priorityFilter', '');
  const [sourceFilter, setSourceFilter] = useState('');
  const [programFilter, setProgramFilter] = useState('');
  const [yearFilter, setYearFilter] = usePersistedState('yearFilter', '');
  const [programs, setPrograms] = useState<{ value: string; label: string }[]>([]);
  const [page, setPage] = useState(1);
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  const [refresh, setRefresh] = useState(0);
  // Ticked rows for Approve selected — a loop over the single Approve below.
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const { confirm } = useConfirm();
  const [programCodes, setProgramCodes] = useState<Map<string, string>>(() => new Map());

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  // Raise (not edit): the picked employee's gaps fill the form in one click.
  type FormVals = Record<string, string | number | boolean | undefined>;
  const [gapEmp, setGapEmp] = useState<number | null>(null);
  const [pickedGap, setPickedGap] = useState<string | null>(null);
  const [patch, setPatch] = useState<{ key: number; values: FormVals } | undefined>(undefined);
  const formValuesRef = useRef<FormVals>({});
  const lastFillRef = useRef<Record<string, string | number> | null>(null);
  const autoFilledFor = useRef<number | null>(null);
  const gaps = useEmployeeGaps(gapEmp);

  /** A new need: look up the gaps of the employee it starts with (if any). */
  const startGapLookup = (start: FormVals, picked: string | null) => {
    setGapEmp(Number(start.employeeId) > 0 ? Number(start.employeeId) : null);
    setPickedGap(picked);
  };

  /** Fill the form from one gap; `keepProgram` keeps a program already chosen (e.g. from the Skill Matrix). */
  const applyGap = useCallback((g: EmployeeGap, keepProgram = false) => {
    if (gapEmp == null) return;
    const values: Record<string, string | number> = needValuesFromGap(gapEmp, g, THIS_YEAR);
    const program = formValuesRef.current.trainingProgramId;
    if (keepProgram && program) values.trainingProgramId = Number(program);
    lastFillRef.current = values;
    formValuesRef.current = { ...formValuesRef.current, ...values };
    setPickedGap(g.key);
    setPatch((p) => ({ key: (p?.key ?? 0) + 1, values }));
  }, [gapEmp]);

  /** Picking another employee: look up their gaps and clear what the last person's gap filled in. */
  const handleFieldChange = (name: string, value: string | number | boolean, values: FormVals): FormVals | void => {
    formValuesRef.current = values;
    if (name !== 'employeeId') return;
    const id = Number(value) > 0 ? Number(value) : null;
    if (id === gapEmp) return;
    setGapEmp(id);
    setPickedGap(null);
    autoFilledFor.current = null;
    const filled = lastFillRef.current;
    lastFillRef.current = null;
    if (!filled) return;
    const cleared: FormVals = {};
    for (const [k, v] of Object.entries(filled)) {
      if (k === 'employeeId' || k === 'tnaYear' || values[k] !== v) continue; // changed by hand since: keep it
      cleared[k] = k === 'source' ? 'SKILL_GAP' : k === 'priority' ? 'MEDIUM' : '';
    }
    formValuesRef.current = { ...values, ...cleared };
    return cleared;
  };

  // The form opens with these values.
  useEffect(() => {
    if (!modalOpen) return;
    formValuesRef.current = initialValues;
    lastFillRef.current = null;
    autoFilledFor.current = null;
  }, [modalOpen, initialValues]);

  // Gaps loaded: fill the form from the biggest one not raised yet — or, when a
  // skill is already chosen (opened from the Skill Matrix), fill the rest from it.
  useEffect(() => {
    const l = gaps.lookup;
    if (!l || !modalOpen || editingId || autoFilledFor.current === l.employeeId) return;
    autoFilledFor.current = l.employeeId;
    const v = formValuesRef.current;
    const chosen = v.skillId ? `SKILL-${v.skillId}` : v.competencyId ? `COMPETENCY-${v.competencyId}` : null;
    if (chosen) {
      const same = l.gaps.find((g) => g.key === chosen);
      if (same) applyGap(same, true);
      return;
    }
    const first = l.gaps.find((g) => !g.underWay);
    if (first) applyGap(first);
  }, [gaps.lookup, modalOpen, editingId, applyGap]);

  const [skills, setSkills] = useState<Lookup[]>([]);
  const [competencies, setCompetencies] = useState<Lookup[]>([]);
  const [levels, setLevels] = useState<Lookup[]>([]);

  // Needs carry only ids — show the person, skill and level by name instead.
  const directory = useEmployeeDirectory();

  // Period (by the date the need was raised) and Department / Designation /
  // Employee Type. The list is server-paged and the API has no date or org
  // params, so these narrow the page that is loaded.
  const { period, setPeriod, from, to } = useReportPeriod();
  const [allTime, setAllTime] = usePersistedState('allTime', true);
  const inPeriod = useCallback((v: string | null | undefined) => {
    if (allTime) return true;
    const k = dayKey(v);
    return !!k && k >= from && k <= to;
  }, [allTime, from, to]);
  const periodRows = useMemo(() => records.filter((r) => inPeriod(r.createdAt)), [records, inPeriod]);
  const orgDefs = useMemo<FilterDef<TrainingNeed>[]>(() => employeeOrgFilters<TrainingNeed>(directory, (r) => directory.byId.get(r.employeeId)), [directory]);
  const f = useTableFilters(periodRows, orgDefs);
  const narrowed = !allTime || f.activeCount > 0;

  const employeeLabel = (id: number) => {
    const e = directory.byId.get(id);
    return e ? `${e.name} (${empId(e)})` : directory.loading ? '…' : `#${id}`;
  };
  const programLabel = (id: number | null) => (id == null ? '—' : programs.find((p) => p.value === String(id))?.label ?? `#${id}`);
  const lookupLabel = (list: Lookup[], id: number | null) => (id == null ? '' : list.find((o) => o.value === id)?.label ?? `#${id}`);
  const skillCell = (row: TrainingNeed) => {
    if (row.skillId == null && row.competencyId == null) return '';
    const name = row.skillId != null ? lookupLabel(skills, row.skillId) : lookupLabel(competencies, row.competencyId);
    const gap = row.currentLevelId != null || row.requiredLevelId != null
      ? ` (${lookupLabel(levels, row.currentLevelId) || '?'} → ${lookupLabel(levels, row.requiredLevelId) || '?'})`
      : '';
    return `${name}${gap}`;
  };

  // The form picks everything by name instead of typing an internal number.
  // Active employees only, plus the one already on the record being edited.
  const editingEmployee = editingId ? Number(initialValues.employeeId) : null;
  const formFields: FieldDef[] = useMemo(() => {
    const employeeOptions = [...directory.byId.values()]
      .filter((e) => e.isActive || e.id === editingEmployee)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((e) => ({ value: e.id, label: `${e.name} (${empId(e)})${e.department ? ` — ${e.department}` : ''}` }));
    const options: Record<string, Lookup[]> = {
      employeeId: employeeOptions,
      trainingProgramId: programs.map((p) => ({ value: Number(p.value), label: p.label })),
      competencyId: competencies,
      skillId: skills,
      currentLevelId: levels,
      requiredLevelId: levels,
    };
    return fields.map((f) => {
      const withOptions = options[f.name] ? { ...f, options: options[f.name] } : f;
      // A new need: the employee gets the whole row, with their gaps right under it.
      return f.name === 'employeeId' && !editingId ? { ...withOptions, span: 'full' as const, info: 'The person who needs the training. Their skill and competency gaps load below — pick one to fill the form.' } : withOptions;
    });
  }, [directory.byId, editingEmployee, editingId, programs, competencies, skills, levels]);

  useEffect(() => {
    const load = (url: string, map: (r: Record<string, unknown>) => Lookup, set: (l: Lookup[]) => void) =>
      fetch(url)
        .then((r) => (r.ok ? r.json() : { data: [] }))
        .then((j: { data?: Record<string, unknown>[] }) => set(Array.isArray(j.data) ? j.data.map(map) : []))
        .catch(() => set([]));
    void load('/api/skills?limit=500', (r) => ({ value: Number(r.id), label: String(r.name) }), setSkills);
    void load('/api/competencies?limit=500', (r) => ({ value: Number(r.id), label: String(r.name) }), setCompetencies);
    void load('/api/skill-levels?limit=500', (r) => ({ value: Number(r.id), label: `${r.levelNumber} · ${r.name}` }), setLevels);
  }, []);

  // Opened from the skill matrix or a profile (?employeeId=&skillId=&…): start a new need with those filled.
  // Done while rendering (not in an effect) so the form opens on the first paint.
  const query = searchParams.toString();
  const [handledQuery, setHandledQuery] = useState<string | null>(null);
  if (query !== handledQuery) {
    setHandledQuery(query);
    const preset: Record<string, number> = {};
    for (const [param, field] of PREFILL_PARAMS) {
      const n = Number(searchParams.get(param));
      if (n > 0) preset[field] = n;
    }
    if (Object.keys(preset).length) {
      setEditingId(null);
      const start = { source: 'SKILL_GAP', priority: 'MEDIUM', ...preset };
      setInitialValues(start);
      startGapLookup(start, preset.skillId ? `SKILL-${preset.skillId}` : null);
      setModalOpen(true);
    }
  }

  useEffect(() => {
    fetch('/api/training-programs')
      .then((r) => (r.ok ? r.json() : []))
      .then((list: { id: number; name: string; code?: string | null }[]) => {
        setPrograms(Array.isArray(list) ? list.map((p) => ({ value: String(p.id), label: p.name })) : []);
        setProgramCodes(new Map((Array.isArray(list) ? list : []).filter((p) => p.code).map((p) => [String(p.id), String(p.code)])));
      })
      .catch(() => setPrograms([]));
  }, []);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        // A period / employee filter needs every row, not one server page: load up to 1000 and page here.
        const params = new URLSearchParams({ page: String(narrowed ? 1 : page), limit: String(narrowed ? 1000 : pager.limit), ...(search ? { search } : {}), ...(statusFilter ? { status: statusFilter } : {}), ...(priorityFilter ? { priority: priorityFilter } : {}), ...(sourceFilter ? { source: sourceFilter } : {}), ...(programFilter ? { programId: programFilter } : {}), ...(yearFilter ? { tnaYear: yearFilter } : {}) });
        const res = await fetch(`/api/training-needs?${params}`);
        if (!res.ok) throw new Error('Failed to fetch');
        const json: ApiResponse = await res.json();
        if (!mounted) return;
        setRecords(json.data);
        setPagination(json.pagination);
      } catch (err) {
        if (!mounted) return;
        setError(err instanceof Error ? err.message : 'Unknown error');
      } finally {
        if (!mounted) return;
        setLoading(false);
      }
    };
    void load();
    return () => { mounted = false; };
  }, [page, pager.limit, search, statusFilter, priorityFilter, sourceFilter, programFilter, yearFilter, refresh, narrowed]);

  const handleAdd = () => {
    setEditingId(null);
    const start = { source: 'SKILL_GAP', priority: 'MEDIUM' };
    setInitialValues(start);
    startGapLookup(start, null);
    setModalOpen(true);
  };

  const handleEdit = (row: TrainingNeed) => {
    setEditingId(row.id);
    setGapEmp(null);
    setInitialValues({
      employeeId: row.employeeId,
      competencyId: row.competencyId ?? '',
      trainingProgramId: row.trainingProgramId ?? '',
      source: row.source,
      priority: row.priority,
      reason: row.reason ?? '',
      tnaYear: row.tnaYear ?? '',
      category: row.category ?? '',
      skillId: row.skillId ?? '',
      currentLevelId: row.currentLevelId ?? '',
      requiredLevelId: row.requiredLevelId ?? '',
      gapLevel: row.gapLevel ?? '',
      isMandatory: row.isMandatory ?? false,
      businessImpact: row.businessImpact ?? '',
      proposedMethod: row.proposedMethod ?? '',
      proposedTrainer: row.proposedTrainer ?? '',
      targetDate: row.targetDate ? String(row.targetDate).slice(0, 10) : '',
      estimatedCost: row.estimatedCost ?? '',
      managerRemarks: row.managerRemarks ?? '',
    });
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const payload = {
      ...values,
      competencyId: values.competencyId || null,
      trainingProgramId: values.trainingProgramId || null,
      reason: values.reason || null,
    };
    const url = editingId ? `/api/training-needs/${editingId}` : '/api/training-needs';
    const method = editingId ? 'PUT' : 'POST';
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (!res.ok) {
      const err = await res.json();
      throw saveError(err, 'Save failed');
    }
    setRefresh((n) => n + 1);
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/training-needs/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      setError(err.error ?? 'Delete failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const handleApprove = async (id: number, action: 'APPROVE' | 'REJECT' | 'RETURN' | 'RESUBMIT') => {
    const res = await fetch(`/api/training-needs/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
    if (!res.ok) {
      const err = await res.json();
      setError(err.error ?? 'Action failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const shown = f.filtered;

  // Approve selected: the single Approve call, once per ticked need that can still be approved.
  const toggleRow = (row: TrainingNeed) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(row.id)) next.delete(row.id);
    else next.add(row.id);
    return next;
  });
  const bulkIds = shown.filter((r) => selected.has(r.id) && isAwaiting(r.status)).map((r) => r.id);
  const approveSelected = async () => {
    if (!bulkIds.length) return;
    const ok = await confirm({
      title: 'Approve training needs',
      message: `Approve ${bulkIds.length} selected training need${bulkIds.length === 1 ? '' : 's'}?`,
      confirmLabel: 'Approve',
    });
    if (!ok) return;
    setBulkBusy(true);
    for (const id of bulkIds) await handleApprove(id, 'APPROVE');
    setBulkBusy(false);
    setSelected(new Set());
  };

  const skillName = (row: TrainingNeed) =>
    row.skillId != null ? lookupLabel(skills, row.skillId) : lookupLabel(competencies, row.competencyId);

  const columns: Column<TrainingNeed>[] = [
    {
      key: 'employeeId',
      label: 'Employee',
      render: (row) => {
        const e = directory.byId.get(row.employeeId);
        if (!e) return <span className="font-medium">{employeeLabel(row.employeeId)}</span>;
        return <PersonCell name={e.name} employeeId={e.id} sub={e.designation ? `${empId(e)} · ${e.designation}` : empId(e)} />;
      },
      sortValue: (row) => employeeLabel(row.employeeId),
    },
    {
      key: 'skillId',
      label: 'Skill & target level',
      render: (row) => {
        const name = skillName(row);
        const cur = lookupLabel(levels, row.currentLevelId);
        const req = lookupLabel(levels, row.requiredLevelId);
        if (!name && !cur && !req && !row.reason) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
        return (
          <div className="min-w-[200px] max-w-[280px]">
            {name && (
              <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
                {name}
                {row.skillId == null && <span className="text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}> · competency</span>}
              </div>
            )}
            {(cur || req) && (
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <LevelBox tone="warning">{cur ? levelShort(cur) : '?'}</LevelBox>
                <ArrowRight className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} aria-label="to" />
                <LevelBox tone="success">{req ? levelShort(req) : '?'}</LevelBox>
                {row.gapLevel && <StatusBadge tone={GAP_TONE[row.gapLevel] ?? 'neutral'}>{humanizeStatus(row.gapLevel)} gap</StatusBadge>}
              </div>
            )}
            {row.reason && (
              <div className="mt-1 truncate text-[11px]" title={row.reason} style={{ color: 'var(--text-muted)' }}>
                {row.reason}
              </div>
            )}
          </div>
        );
      },
      sortValue: (row) => skillCell(row),
    },
    {
      key: 'source',
      label: 'Source',
      render: (row) => {
        const st = SOURCE_STYLE[row.source] ?? { icon: Tag, tone: 'neutral' as BadgeTone };
        const full = SOURCE_OPTIONS.find((o) => o.value === row.source)?.label ?? humanizeStatus(row.source);
        const SourceIcon = st.icon;
        return (
          <StatusBadge tone={st.tone} size="sm" title={full}>
            <SourceIcon className="h-3 w-3 shrink-0" aria-hidden />
            {st.short ?? full}
          </StatusBadge>
        );
      },
      sortValue: (row) => row.source,
    },
    {
      key: 'priority',
      label: 'Priority',
      render: (row) => (
        <div>
          <StatusBadge tone={PRIORITY_TONE[row.priority] ?? 'neutral'} dot size="sm">{humanizeStatus(row.priority)}</StatusBadge>
          {row.isMandatory && <div className="mt-1 text-[11px] font-medium" style={{ color: 'var(--color-danger)' }}>Mandatory</div>}
        </div>
      ),
      sortValue: (row) => ({ HIGH: 3, MEDIUM: 2, LOW: 1 } as Record<string, number>)[row.priority] ?? 0,
    },
    {
      key: 'trainingProgramId',
      label: 'Program',
      render: (row) => {
        if (row.trainingProgramId == null) return <span style={{ color: 'var(--text-muted)' }}>Not chosen yet</span>;
        const code = programCodes.get(String(row.trainingProgramId));
        return (
          <div className="min-w-[150px] max-w-[220px]">
            <div className="truncate font-medium" title={programLabel(row.trainingProgramId)} style={{ color: 'var(--text-primary)' }}>{programLabel(row.trainingProgramId)}</div>
            {code && <div className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>{code}</div>}
          </div>
        );
      },
      sortValue: (row) => programLabel(row.trainingProgramId),
    },
    {
      key: 'proposedMethod',
      label: 'Proposed method',
      render: (row) => {
        if (!row.proposedMethod && !row.proposedTrainer) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
        const MethodIcon = methodIcon(row.proposedMethod ?? '');
        return (
          <div className="min-w-[120px]">
            {row.proposedMethod && (
              <div className="flex items-center gap-1.5 font-medium" style={{ color: 'var(--text-primary)' }}>
                <MethodIcon className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--primary)' }} aria-hidden />
                <span>{row.proposedMethod}</span>
              </div>
            )}
            {row.proposedTrainer && <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{row.proposedTrainer}</div>}
          </div>
        );
      },
    },
    {
      key: 'targetDate',
      label: 'Target date',
      render: (row) => {
        if (!row.targetDate) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
        const closed = row.status === 'RESOLVED' || row.status === 'REJECTED';
        const days = closed ? null : daysUntil(row.targetDate);
        const late = days != null && days < 0;
        return (
          <div className="whitespace-nowrap">
            <div className="font-medium" style={{ color: late ? 'var(--color-danger)' : 'var(--text-primary)' }}>{fmtDay(row.targetDate)}</div>
            {days != null && (
              <div className="text-[11px]" style={{ color: late ? 'var(--color-danger)' : 'var(--text-muted)' }}>
                {late ? `${-days} day${days === -1 ? '' : 's'} overdue` : days === 0 ? 'Due today' : `Due in ${days} day${days === 1 ? '' : 's'}`}
              </div>
            )}
          </div>
        );
      },
      sortValue: (row) => (row.targetDate ? dayKey(row.targetDate) : ''),
    },
    {
      key: 'estimatedCost',
      label: 'Est. cost',
      numeric: true,
      numericValue: (row) => costOf(row.estimatedCost) ?? -1,
      render: (row) => {
        const cost = costOf(row.estimatedCost);
        return (
          <div>
            {cost != null ? <div className="font-bold">{rupees(cost)}</div> : <div style={{ color: 'var(--text-muted)' }}>—</div>}
            {row.category && <div className="text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>{row.category}</div>}
          </div>
        );
      },
      sortValue: (row) => costOf(row.estimatedCost) ?? -1,
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => (
        <div>
          <StatusBadge tone={STATUS_TONE[row.status] ?? 'warning'} size="sm">{humanizeStatus(row.status)}</StatusBadge>
          <WaitingManagerNote row={waiting.get(row.id)} />
        </div>
      ),
    },
    {
      key: 'actions',
      label: 'Approve',
      render: (row) =>
        row.status === 'SUBMITTED' || row.status === 'DRAFT' || row.status === 'PENDING' ? (
          <div className="flex items-center gap-1.5">
            <Button size="xs" variant="success" leftIcon={<Check className="h-3.5 w-3.5" aria-hidden />} onClick={() => handleApprove(row.id, 'APPROVE')}>Approve</Button>
            <Button size="xs" variant="secondary" onClick={() => handleApprove(row.id, 'RETURN')} style={{ color: 'var(--color-warning)' }}>Return</Button>
            <RowIconButton kind="reject" onClick={() => handleApprove(row.id, 'REJECT')} />
          </div>
        ) : row.status === 'RETURNED' ? (
          <Button size="xs" variant="primary" onClick={() => handleApprove(row.id, 'RESUBMIT')}>Resubmit</Button>
        ) : <span style={{ color: 'var(--text-muted)' }}>—</span>,
    },
  ];

  // ── KPIs over the rows shown ──
  const awaiting = shown.filter((r) => isAwaiting(r.status)).length;
  const returned = shown.filter((r) => r.status === 'RETURNED').length;
  const approved = shown.filter((r) => r.status === 'APPROVED').length;
  const planned = shown.filter((r) => r.status === 'PLANNED').length;
  const fromSkillGaps = shown.filter((r) => r.source === 'SKILL_GAP' || r.source === 'GAP').length;
  const criticalGaps = shown.filter((r) => r.gapLevel === 'CRITICAL').length;
  const highPriority = shown.filter((r) => r.priority === 'HIGH').length;
  const scopeNote = narrowed ? 'matching the filters' : 'shown on this page';
  const shownCost = shown.reduce((sum, r) => sum + (costOf(r.estimatedCost) ?? 0), 0);

  // ── Active criteria chips ──
  const optionLabel = (list: { value: string; label: string }[], v: string) => list.find((o) => o.value === v)?.label ?? v;
  const criteria: { label: string; onClear?: () => void }[] = [
    ...(search ? [{ label: `Reason: “${search}”`, onClear: () => { setSearch(''); setPage(1); } }] : []),
    ...(yearFilter ? [{ label: `TNA ${yearFilter}`, onClear: () => { setYearFilter(''); setPage(1); } }] : []),
    ...(sourceFilter ? [{ label: `Source: ${optionLabel(SOURCE_OPTIONS, sourceFilter)}`, onClear: () => { setSourceFilter(''); setPage(1); } }] : []),
    ...(priorityFilter ? [{ label: `Priority: ${optionLabel(PRIORITY_OPTIONS, priorityFilter)}`, onClear: () => { setPriorityFilter(''); setPage(1); } }] : []),
    ...(programFilter ? [{ label: `Program: ${optionLabel(programs, programFilter)}`, onClear: () => { setProgramFilter(''); setPage(1); } }] : []),
    ...(tabs.value ? [{ label: `Status: ${tabs.items.find((i) => i.value === tabs.value)?.label ?? tabs.value}`, onClear: () => { tabs.setValue(''); setPage(1); } }] : []),
    ...(!allTime ? [{ label: 'Raised in the chosen period', onClear: () => setAllTime(true) }] : []),
    ...f.active.map((a) => ({ label: `${a.label}: ${a.value}` })),
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Training Need Analysis (TNA)"
        description="Raise and approve training needs captured from skill gaps, reviews and manager inputs."
        actions={
          <>
            <PeriodControl basis="Raised" allTime={allTime} setAllTime={setAllTime} period={period} setPeriod={setPeriod} />
            <Button variant="primary" onClick={handleAdd} leftIcon={<Plus className="h-4 w-4" aria-hidden />}>
              Raise Training Need
            </Button>
          </>
        }
      />

      <KPIGrid columns={4}>
        <KPICard label="Open needs" value={returned + awaiting} tone="info" icon={<Inbox />} className={KPI_EDGE.info} wrapFooter
          badge={awaiting ? `${awaiting} to approve` : undefined}
          subtitle={`${returned ? `${returned} returned · ` : 'Awaiting approval · '}${scopeNote}`} />
        <KPICard label="Approved" value={approved} tone="success" icon={<CircleCheck />} className={KPI_EDGE.success} wrapFooter
          badge={planned ? `${planned} planned` : undefined}
          subtitle={`Ready for scheduling · ${scopeNote}`} />
        <KPICard label="From skill gaps" value={fromSkillGaps} tone="warning" icon={<ChartPie />} className={KPI_EDGE.warning} wrapFooter
          badge={shown.length ? `${Math.round((fromSkillGaps / shown.length) * 100)}% of all` : undefined}
          subtitle={`Raised from skill gaps · ${scopeNote}`} />
        <KPICard label="Critical gaps" value={criticalGaps} tone="danger" icon={<TriangleAlert />} className={KPI_EDGE.danger} wrapFooter
          subtitle={`${highPriority} high priority · ${scopeNote}`} />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        pagination={narrowed ? undefined : pagination}
        loading={loading}
        onPageChange={setPage}
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}
        onEdit={handleEdit}
        onDelete={(row) => setDeleteId(row.id)}
        selectedKeys={selected}
        onToggleRow={toggleRow}
        onToggleAll={(checked) => setSelected(checked ? new Set(shown.map((r) => r.id)) : new Set())}
        searchValue={search}
        searchPlaceholder="Search reason..."
        onSearchChange={(v) => { setSearch(v); setPage(1); }}
        filters={
          <>
            <div className="w-40">
              <SearchableSelect value={yearFilter} options={[{ value: '', label: 'All TNA years' }, ...YEAR_OPTIONS]} onChange={(v) => { setYearFilter(String(v)); setPage(1); }} placeholder="All TNA years" />
            </div>
            <div className="w-52">
              <SearchableSelect value={sourceFilter} options={[{ value: '', label: 'All Sources' }, ...SOURCE_OPTIONS]} onChange={(v) => { setSourceFilter(String(v)); setPage(1); }} placeholder="All Sources" />
            </div>
            <div className="w-44">
              <SearchableSelect value={priorityFilter} options={[{ value: '', label: 'All Priorities' }, ...PRIORITY_OPTIONS]} onChange={(v) => { setPriorityFilter(String(v)); setPage(1); }} placeholder="All Priorities" />
            </div>
            <div className="w-52">
              <SearchableSelect value={programFilter} options={[{ value: '', label: 'All Programs' }, ...programs]} onChange={(v) => { setProgramFilter(String(v)); setPage(1); }} placeholder="All Programs" />
            </div>
            <div className="w-44">
              <SearchableSelect
                value={tabs.value}
                options={tabs.items.map((i) => ({ value: i.value, label: i.value ? i.label : 'All Statuses' }))}
                onChange={(v) => { tabs.setValue(String(v)); setPage(1); }}
                placeholder="All Statuses"
              />
            </div>
            {f.controls}
            {(search !== '' || priorityFilter !== '' || yearFilter !== '') && (
              <ResetFiltersButton count={[(search !== ''), (priorityFilter !== ''), (yearFilter !== '')].filter(Boolean).length} onClick={() => { setSearch(''); setPriorityFilter(''); setYearFilter(''); setPage(1); }} />
            )}
            <Button
              variant="secondary"
              size="sm"
              className="ml-auto"
              disabled={!bulkIds.length}
              loading={bulkBusy}
              onClick={() => void approveSelected()}
              title={bulkIds.length ? undefined : 'Tick needs that are waiting for approval to approve them together'}
              leftIcon={<CheckCheck className="h-4 w-4" aria-hidden />}
              style={bulkIds.length ? { backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)', borderColor: 'color-mix(in srgb, var(--color-success) 35%, transparent)' } : undefined}
            >
              Approve selected{bulkIds.length ? ` (${bulkIds.length})` : ''}
            </Button>
            <div data-tour-auto="filters" className="flex w-full flex-wrap items-center gap-2 border-t pt-3 text-[11px]" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
              <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>Active criteria:</span>
              {criteria.length
                ? criteria.map((c) => <CriteriaChip key={c.label} label={c.label} onClear={c.onClear} />)
                : <span>None — every training need</span>}
              <span className="ml-auto whitespace-nowrap">
                Showing <b style={{ color: 'var(--text-primary)' }}>{shown.length}</b> of <b style={{ color: 'var(--text-primary)' }}>{pagination.total}</b> training needs
                {shownCost > 0 && <> · Est. cost <b style={{ color: 'var(--text-primary)' }}>{rupees(shownCost)}</b></>}
              </span>
            </div>
          </>
        }
        emptyMessage={narrowed && records.length > 0 ? 'No training needs match the period or filters.' : tabs.value ? `No ${tabs.value.replace(/_/g, ' ')} training needs.` : 'No training needs yet.'}
      />

      <FormModal
        title={editingId ? 'Edit Training Need' : 'Raise Training Need'}
        fields={formFields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'}
        layout="two-column"
        onFieldChange={editingId ? undefined : handleFieldChange}
        patch={patch}
        fieldSlots={!editingId && gapEmp != null ? {
          employeeId: (
            <EmployeeGapPicker
              firstName={directory.byId.get(gapEmp)?.name.split(' ')[0] ?? 'This employee'}
              lookup={gaps.lookup}
              loading={gaps.loading}
              pickedKey={pickedGap}
              onPick={(g) => applyGap(g)}
            />
          ),
        } : undefined}
      />

      <ConfirmDialog
        title="Delete Training Need"
        message="Are you sure you want to delete this training need request?"
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
