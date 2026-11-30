'use client';

import { useState, useEffect, useMemo } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { saveError, Alert, Button, ConfirmDialog, DataTable, FormModal, InfoTip, KPICard, KPIGrid, PageHeader, PreviewButton, SearchableSelect, SectionCard, StatusBadge, StatusPillTabs, statusTone } from '@/components/ui';
import type { ButtonVariant, Column, FieldDef } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { empId } from '@/lib/employeeId';

/**
 * Yearly Training Plan — step 2 of the Learning flow.
 *
 * A PLAN is the year's folder ("FY26-27 Plant Training Plan"); its LINES are
 * the trainings inside it (which program, which month, how many people, cost).
 * The page is plan-first: pick (or create) a plan, then add its trainings,
 * submit it, and once approved schedule each training as a session.
 */

interface TrainingPlan {
  id: number;
  year: string;
  title: string | null;
  departmentId: number | null;
  totalApprovedBudget: number | string | null;
  status: string;
  rejectionReason?: string | null;
}

interface Option { id: number; name: string }

interface TrainingPlanLine {
  id: number;
  plannedMonth: number;
  trainingPlan: { id: number; year: string; title: string | null };
  trainingProgram: { id: number; name: string };
  competency: { id: number; name: string } | null;
  trainerId: number | null;
  participantCount: number | null;
  // Prisma Decimal arrives as a string — always read through Number().
  estimatedCost: number | string | null;
  priority: string;
  isMandatory: boolean;
  status: string;
  traineeCategory: string | null;
  mentorType: string | null;
  mentorEmployeeId: number | null;
  externalMentorName: string | null;
  trainerType: string | null;
  targetDepartments: string | null;
  schedulePeriod: string | null;
  monthFrom: number | null;
  monthTo: number | null;
  remarks: string | null;
  postponedTo: string | null;
}

interface EmployeeOption {
  id: number;
  firstName: string;
  lastName: string;
  employeeCode: string;
  oldEmployeeCode: string | null;
}

/** Current Indian financial year label, e.g. "2026-27" (April–March). */
function currentFinancialYear(d = new Date()): string {
  const start = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}
function nextFinancialYear(fy: string): string {
  const start = Number(fy.slice(0, 4)) + 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}
/** A typed "2026" means the "2026-27" plan year; anything else is used as typed. */
function toFinancialYear(v: string): string {
  const t = v.trim();
  return /^\d{4}$/.test(t) ? `${t}-${String((Number(t) + 1) % 100).padStart(2, '0')}` : t;
}

const money = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const num = (v: number | string | null | undefined) => (v == null || v === '' ? 0 : Number(v) || 0);

const months = Array.from({ length: 12 }, (_, i) => ({ label: new Date(0, i).toLocaleString('default', { month: 'long' }), value: i + 1 }));
const LINE_STATUSES = ['DRAFT', 'SUBMITTED', 'APPROVED', 'SCHEDULED'];
const priorities = ['LOW', 'MEDIUM', 'HIGH'];
const getLineStatus = (l: TrainingPlanLine) => l.status;
const schedulePeriods = [
  { label: 'Quarterly', value: 'QUARTERLY' },
  { label: 'Half-Yearly', value: 'HALF_YEARLY' },
  { label: 'Yearly', value: 'YEARLY' },
  { label: 'Month-wise (From–To)', value: 'MONTH_WISE' },
];

const PRIORITY_TONE: Record<string, 'success' | 'warning' | 'danger'> = { LOW: 'success', MEDIUM: 'warning', HIGH: 'danger' };

/** Plans that can still take new lines / approved needs. */
const EDITABLE = new Set(['DRAFT', 'RETURNED']);
const CLOSED = new Set(['REJECTED', 'CANCELLED']);

const STEPS = [
  { title: 'Create a plan', text: 'The year’s folder, e.g. “FY26-27 Plant Training Plan”.' },
  { title: 'Add trainings', text: 'One line per program: month, people, cost.' },
  { title: 'Submit & approve', text: 'HR approves, returns or rejects the plan.' },
  { title: 'Schedule sessions', text: 'Each training becomes a session in the Training Calendar.' },
];

function StepGuide({ current }: { current: number }) {
  return (
    <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {STEPS.map((s, i) => {
        const n = i + 1;
        const done = n < current;
        const active = n === current;
        return (
          <li
            key={s.title}
            className="flex items-start gap-3 rounded-xl border p-3"
            style={{
              borderColor: active ? 'var(--primary)' : 'var(--border-main)',
              backgroundColor: active ? 'var(--primary-light)' : 'var(--bg-card)',
            }}
          >
            <span
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
              style={{
                backgroundColor: done || active ? 'var(--primary)' : 'var(--bg-subtle)',
                color: done || active ? '#fff' : 'var(--text-muted)',
              }}
              aria-hidden
            >
              {done ? '✓' : n}
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{s.title}</span>
              <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>{s.text}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export default function TrainingPlanPage() {
  const [plans, setPlans] = useState<TrainingPlan[]>([]);
  const [lines, setLines] = useState<TrainingPlanLine[]>([]);
  const [programs, setPrograms] = useState<Option[]>([]);
  const [competencies, setCompetencies] = useState<Option[]>([]);
  const [trainers, setTrainers] = useState<Option[]>([]);
  const [departments, setDepartments] = useState<Option[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

  // Plans are labelled by Indian financial year ("2026-27", April–March).
  const [year, setYear] = usePersistedState('fyYear', currentFinancialYear());
  const fy = toFinancialYear(year);
  const [selectedId, setSelectedId] = usePersistedState<number | null>('planId', null);
  const [month, setMonth] = usePersistedState('month', '');

  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [lineModalOpen, setLineModalOpen] = useState(false);
  const [editingLine, setEditingLine] = useState<TrainingPlanLine | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TrainingPlanLine | null>(null);
  const [actionConfirm, setActionConfirm] = useState<{ planId: number; action: string; label: string } | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [needGroups, setNeedGroups] = useState<Array<{ programId: number; programName: string; needs: number; employees: number; mandatory: boolean; high: boolean }>>([]);
  const [needsOpen, setNeedsOpen] = useState(false);
  /** Approved needs with no program yet, and the program picked for each. */
  const [noProgram, setNoProgram] = useState<Array<{ needId: number; employee: string; item: string | null; reason: string | null; suggestedProgramId: number | null }>>([]);
  const [picked, setPicked] = useState<Record<number, number>>({});
  const [schedulingLine, setSchedulingLine] = useState<TrainingPlanLine | null>(null);

  // Lookups for the forms (programs, competencies, trainers, departments, employees).
  useEffect(() => {
    void (async () => {
      const [programsRes, compRes, trainersRes, deptRes, employeesRes] = await Promise.all([
        fetch('/api/training-programs'),
        fetch('/api/competencies?limit=100'),
        fetch('/api/trainers'),
        fetch('/api/masters/departments?limit=500'),
        fetch('/api/employees?limit=500'),
      ]);
      const list = async (r: Response) => { const j = await r.json(); return Array.isArray(j) ? j : j.data ?? []; };
      if (programsRes.ok) setPrograms(await list(programsRes));
      if (compRes.ok) setCompetencies(await list(compRes));
      if (trainersRes.ok) setTrainers(await list(trainersRes));
      if (deptRes.ok) setDepartments(await list(deptRes));
      if (employeesRes.ok) setEmployees(await list(employeesRes));
    })();
  }, []);

  // Plans (every year, for the year picker) + approved needs waiting to be planned.
  useEffect(() => {
    let mounted = true;
    void (async () => {
      const [plansRes, needsRes] = await Promise.all([
        fetch('/api/training-plans?limit=200'),
        fetch('/api/learning-automation/plan-needs'),
      ]);
      if (!mounted) return;
      if (plansRes.ok) setPlans((await plansRes.json()).data ?? []);
      if (needsRes.ok) {
        const body = await needsRes.json();
        setNeedGroups(body.data ?? []);
        setNoProgram(body.withoutProgram ?? []);
      }
    })();
    return () => { mounted = false; };
  }, [refresh]);

  // Every line of the chosen year — grouped per plan for the plan cards, filtered for the table.
  useEffect(() => {
    let mounted = true;
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/training-plan-lines?${new URLSearchParams({ year: fy, limit: '2000' })}`);
        if (!res.ok) throw new Error('Could not load the training plan');
        const json = await res.json();
        if (mounted) setLines(json.data ?? []);
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err.message : 'Unknown error');
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => { mounted = false; };
  }, [fy, refresh]);

  const yearOptions = useMemo(() => {
    const cur = currentFinancialYear();
    const set = new Set([cur, nextFinancialYear(cur), fy, ...plans.map((p) => p.year)]);
    return [...set].filter(Boolean).sort().reverse().map((y) => ({ label: `FY ${y}`, value: y }));
  }, [plans, fy]);

  const yearPlans = useMemo(() => plans.filter((p) => p.year === fy), [plans, fy]);
  const selected = yearPlans.find((p) => p.id === selectedId) ?? yearPlans[0] ?? null;

  const statsByPlan = useMemo(() => {
    const m = new Map<number, { count: number; cost: number; people: number }>();
    for (const l of lines) {
      const s = m.get(l.trainingPlan.id) ?? { count: 0, cost: 0, people: 0 };
      s.count += 1;
      s.cost += num(l.estimatedCost);
      s.people += num(l.participantCount);
      m.set(l.trainingPlan.id, s);
    }
    return m;
  }, [lines]);

  const planLines = useMemo(
    () => (selected ? lines.filter((l) => l.trainingPlan.id === selected.id && (!month || String(l.plannedMonth) === month)) : []),
    [lines, selected, month],
  );
  // Month (above) → program / priority / competency / trainee dropdowns → status pills.
  const lineFilterDefs = useMemo<FilterDef<TrainingPlanLine>[]>(() => [
    { key: 'program', label: 'Programs', get: (l) => l.trainingProgram?.name, width: 'w-48' },
    { key: 'priority', label: 'Priorities', get: (l) => l.priority, width: 'w-36' },
    { key: 'competency', label: 'Competencies', get: (l) => l.competency?.name, width: 'w-44' },
    { key: 'traineeCategory', label: 'Trainee Categories', get: (l) => l.traineeCategory, width: 'w-44' },
    { key: 'mandatory', label: 'Types', width: 'w-36', options: [
      { value: 'mandatory', label: 'Mandatory', test: (l) => l.isMandatory },
      { value: 'optional', label: 'Optional', test: (l) => !l.isMandatory },
    ] },
  ], []);
  const lineFilters = useTableFilters(planLines, lineFilterDefs);
  const tabs = useStatusTabs(lineFilters.filtered, getLineStatus, { statuses: LINE_STATUSES });
  /** KPI figures for what the month + dropdown filters leave (the whole plan when none is set). */
  const shownStats = useMemo(() => {
    const list = lineFilters.filtered;
    return {
      count: list.length,
      people: list.reduce((s, l) => s + num(l.participantCount), 0),
      cost: list.reduce((s, l) => s + num(l.estimatedCost), 0),
      scheduled: list.filter((l) => l.status === 'SCHEDULED').length,
    };
  }, [lineFilters.filtered]);

  const selStats = selected ? statsByPlan.get(selected.id) ?? { count: 0, cost: 0, people: 0 } : { count: 0, cost: 0, people: 0 };
  const scheduledCount = selected ? lines.filter((l) => l.trainingPlan.id === selected.id && l.status === 'SCHEDULED').length : 0;
  const budget = selected ? num(selected.totalApprovedBudget) : 0;

  const step = !selected ? 1
    : EDITABLE.has(selected.status) ? (selStats.count === 0 ? 2 : 3)
    : selected.status === 'APPROVED' ? 4
    : 3;

  const needsWaiting = needGroups.reduce((s, g) => s + g.needs, 0);
  const planName = (p: TrainingPlan) => p.title || `Plan #${p.id}`;

  // ── Actions ──────────────────────────────────────────────────────────────

  const handleAddPlan = async (values: Record<string, string | number | boolean>) => {
    const res = await fetch('/api/training-plans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: String(values.title ?? '').trim(),
        year: toFinancialYear(String(values.year ?? fy)),
        departmentId: values.departmentId ? Number(values.departmentId) : null,
        totalApprovedBudget: values.totalApprovedBudget === '' ? null : values.totalApprovedBudget,
        status: 'DRAFT',
      }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw saveError(body, 'Save failed');
    setPlanModalOpen(false);
    if (body?.year) setYear(body.year);
    if (body?.id) setSelectedId(body.id);
    setNotice('Plan created. Next: add its trainings with “+ Add Training”.');
    setRefresh((n) => n + 1);
  };

  const handleSaveLine = async (values: Record<string, string | number | boolean>) => {
    const numOrNull = (v: unknown) => (v ? Number(v) : null);
    const textOrNull = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
    const internal = values.mentorType === 'INTERNAL';
    const external = values.mentorType === 'EXTERNAL';
    const monthWise = values.schedulePeriod === 'MONTH_WISE';
    const payload = {
      trainingPlanId: Number(values.trainingPlanId),
      plannedMonth: Number(values.plannedMonth),
      trainingProgramId: Number(values.trainingProgramId),
      competencyId: numOrNull(values.competencyId),
      trainerId: numOrNull(values.trainerId),
      participantCount: values.participantCount === '' ? null : values.participantCount,
      estimatedCost: values.estimatedCost === '' ? null : values.estimatedCost,
      priority: String(values.priority || 'MEDIUM').toUpperCase(),
      isMandatory: !!values.isMandatory,
      status: editingLine ? String(values.status || editingLine.status).toUpperCase() : 'DRAFT',
      traineeCategory: values.traineeCategory || null,
      targetDepartments: textOrNull(values.targetDepartments),
      trainerType: textOrNull(values.trainerType),
      mentorType: values.mentorType || null,
      mentorEmployeeId: internal ? numOrNull(values.mentorEmployeeId) : null,
      externalMentorName: external ? textOrNull(values.externalMentorName) : null,
      schedulePeriod: values.schedulePeriod || null,
      monthFrom: monthWise ? numOrNull(values.monthFrom) : null,
      monthTo: monthWise ? numOrNull(values.monthTo) : null,
      postponedTo: values.postponedTo || null,
      remarks: textOrNull(values.remarks),
    };
    const res = await fetch(editingLine ? `/api/training-plan-lines/${editingLine.id}` : '/api/training-plan-lines', {
      method: editingLine ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw saveError(await res.json().catch(() => null), 'Save failed');
    setLineModalOpen(false);
    setEditingLine(null);
    setRefresh((n) => n + 1);
  };

  const handleDelete = async (row: TrainingPlanLine) => {
    const res = await fetch(`/api/training-plan-lines/${row.id}`, { method: 'DELETE' });
    if (!res.ok) {
      setError((await res.json().catch(() => null))?.error ?? 'Delete failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const saveProgram = async (needId: number, programId: number) => {
    setError(null);
    const res = await fetch('/api/learning-automation/plan-needs', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ needId, programId }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setError(body.error ?? 'Could not set the program'); return; }
    setNotice('Program saved — the need can now be added to the plan.');
    setRefresh((n) => n + 1);
  };

  const addNeeds = async (values: Record<string, string | number | boolean>) => {
    const res = await fetch('/api/learning-automation/plan-needs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        planId: Number(values.planId),
        plannedMonth: Number(values.plannedMonth),
        // Multiselect gives an array of option values (strings); none ticked = all programs.
        programIds: Array.isArray(values.programIds) && values.programIds.length ? (values.programIds as unknown as string[]).map(Number) : null,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error ?? 'Could not add the needs');
    setNeedsOpen(false);
    setNotice(`${body.lines} training(s) added from ${body.needs} approved training need(s). The needs are now marked Planned.`);
    setRefresh((n) => n + 1);
  };

  const scheduleLine = async (values: Record<string, string | number | boolean>) => {
    if (!schedulingLine) return;
    const res = await fetch('/api/learning-automation/schedule-line', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lineId: schedulingLine.id,
        scheduledDate: values.scheduledDate,
        startTime: values.startTime || null,
        endTime: values.endTime || null,
        trainerId: values.trainerId ? Number(values.trainerId) : null,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error ?? 'Could not schedule');
    setSchedulingLine(null);
    setNotice(`Session created in the Training Calendar with ${body.nominated} nominee(s) already approved. Mark attendance and close it there.`);
    setRefresh((n) => n + 1);
  };

  // §14: annual plan approval workflow (SUBMIT/APPROVE/REJECT/RETURN/RESUBMIT/CANCEL).
  const planAction = async (planId: number, action: string, reason?: string) => {
    setError(null);
    const res = await fetch(`/api/training-plans/${planId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, reason }),
    });
    if (!res.ok) {
      setError((await res.json().catch(() => null))?.error ?? `${action} failed`);
      return;
    }
    setRefresh((n) => n + 1);
  };

  const planButtons = (p: TrainingPlan): { action: string; label: string; variant: ButtonVariant }[] => {
    switch (p.status) {
      case 'DRAFT': return [{ action: 'SUBMIT', label: 'Submit for approval', variant: 'primary' }];
      case 'RETURNED': return [{ action: 'RESUBMIT', label: 'Resubmit', variant: 'primary' }];
      case 'SUBMITTED':
      case 'UNDER_REVIEW':
        return [
          { action: 'APPROVE', label: 'Approve', variant: 'success' },
          { action: 'RETURN', label: 'Return', variant: 'secondary' },
          { action: 'REJECT', label: 'Reject', variant: 'danger' },
        ];
      case 'APPROVED': return [{ action: 'CANCEL', label: 'Cancel plan', variant: 'danger' }];
      default: return [];
    }
  };

  const runPlanAction = (planId: number, b: { action: string; label: string }) => {
    if (['REJECT', 'RETURN', 'CANCEL'].includes(b.action)) {
      setActionReason('');
      setActionConfirm({ planId, action: b.action, label: b.label });
    } else {
      void planAction(planId, b.action);
    }
  };

  const nextHint = (p: TrainingPlan): { tone: 'info' | 'warning' | 'success' | 'danger'; text: string } => {
    if (p.status === 'DRAFT' && selStats.count === 0) return { tone: 'info', text: 'This plan is empty. Add its trainings with “+ Add Training”, or pull in approved training needs.' };
    if (p.status === 'DRAFT') return { tone: 'info', text: 'When the list of trainings is complete, click “Submit for approval”.' };
    if (p.status === 'RETURNED') return { tone: 'warning', text: `The approver returned this plan${p.rejectionReason ? `: “${p.rejectionReason}”` : ''}. Fix the trainings, then click “Resubmit”.` };
    if (p.status === 'REJECTED' && p.rejectionReason) return { tone: 'danger', text: `This plan was rejected: “${p.rejectionReason}”.` };
    if (p.status === 'SUBMITTED' || p.status === 'UNDER_REVIEW') return { tone: 'warning', text: 'Waiting for approval. HR — or the approvers set for Training Plan in Masters → Approval Workflows — approves, returns or rejects it.' };
    if (p.status === 'APPROVED') return { tone: 'success', text: 'Approved. Click “Schedule” on each training to create its session in the Training Calendar.' };
    return { tone: 'danger', text: `This plan is ${p.status.toLowerCase()} and can no longer change.` };
  };

  // ── Forms ────────────────────────────────────────────────────────────────

  const planFields: FieldDef[] = [
    { name: 'title', label: 'Plan name', type: 'text', required: true, placeholder: 'e.g. FY26-27 Plant Training Plan', span: 'full' },
    { name: 'year', label: 'Financial year', type: 'select', required: true, options: yearOptions, info: 'The April–March year the plan covers. Example: 2026-27 runs from April 2026 to March 2027.' },
    { name: 'departmentId', label: 'Department', type: 'select', options: [{ label: 'All departments', value: '' }, ...departments.map((d) => ({ label: d.name, value: d.id }))], helpText: 'Leave as “All departments” for a company-wide plan', info: 'Choose a department to give it its own plan. Example: a separate plan for Production and for Quality.' },
    { name: 'totalApprovedBudget', label: 'Approved budget (₹)', type: 'number', helpText: 'Optional', info: 'The money set aside for this plan\'s trainings, so planned costs can be compared with it. Leave empty if there is no fixed budget.' },
  ];

  const lineFields: FieldDef[] = [
    { name: 'trainingPlanId', label: 'Plan', type: 'select', required: true, options: yearPlans.map((p) => ({ label: `${planName(p)} (${p.year})`, value: p.id })) },
    { name: 'trainingProgramId', label: 'Training program', type: 'select', required: true, options: programs.map((p) => ({ label: p.name, value: p.id })), typeToSearch: true },
    { name: 'plannedMonth', label: 'Month', type: 'select', required: true, options: months, info: 'The month the training should run. Monthly plans copy their lines from this month.' },
    { name: 'participantCount', label: 'How many people', type: 'number', min: 0, info: 'Rough head count for the training, for planning seats and cost. Example: 25.' },
    { name: 'estimatedCost', label: 'Estimated cost (₹)', type: 'number', min: 0, info: 'Expected total cost of this training in rupees — trainer fee, material, venue. Leave empty if it costs nothing extra.' },
    { name: 'priority', label: 'Priority', type: 'select', options: priorities.map((p) => ({ label: p.charAt(0) + p.slice(1).toLowerCase(), value: p })), info: 'How urgent the training is. Example: High for a safety or customer audit need.' },
    { name: 'competencyId', label: 'Skill / competency it builds', type: 'select', options: [{ label: '— None —', value: 0 }, ...competencies.map((c) => ({ label: c.name, value: c.id }))], info: 'The competency this training improves, for gap reports. Leave as None if not linked.' },
    { name: 'trainerId', label: 'Trainer', type: 'select', options: [{ label: '— Decide later —', value: 0 }, ...trainers.map((t) => ({ label: t.name, value: t.id }))], info: 'Who will teach it, from the Trainers master. Choose "Decide later" if not fixed yet — you can pick one when scheduling.' },
    { name: 'isMandatory', label: 'Mandatory training', type: 'checkbox', info: 'Tick if everyone in the target group must attend. Example: fire safety.' },
    { name: 'moreDetails', label: 'Add more details (trainees, mentor, schedule period, remarks)', type: 'checkbox', span: 'full' },
    { name: 'traineeCategory', label: 'Trainee category', type: 'select', options: [{ label: '— Select —', value: '' }, { label: 'Staff', value: 'STAFF' }, { label: 'Worker', value: 'WORKER' }], showIf: (v) => !!v.moreDetails, info: 'Who the training is for: Staff (office, engineers, supervisors) or Worker (shop-floor operators).' },
    { name: 'trainerType', label: 'Trainer type', type: 'text', placeholder: 'e.g. Competency based', showIf: (v) => !!v.moreDetails, info: 'The kind of training, in words. Example: Competency based or Awareness based. Leave empty if not needed.' },
    { name: 'targetDepartments', label: 'Departments / trainees', type: 'textarea', placeholder: 'e.g. 1. MED  2. Production  3. Quality', showIf: (v) => !!v.moreDetails, info: 'Which departments or people should attend, as free text for the plan sheet.' },
    { name: 'mentorType', label: 'Mentor', type: 'select', options: [{ label: '— None —', value: '' }, { label: 'Internal (an employee)', value: 'INTERNAL' }, { label: 'External', value: 'EXTERNAL' }], showIf: (v) => !!v.moreDetails, info: 'A person who guides the trainees after the training. Internal = one of your employees; External = someone from outside. Leave None if there is no mentor.' },
    { name: 'mentorEmployeeId', label: 'Internal mentor', type: 'select', options: [{ label: '— Select employee —', value: 0 }, ...employees.map((e) => ({ label: `${e.firstName} ${e.lastName} (${empId(e)})`, value: e.id }))], showIf: (v) => !!v.moreDetails && v.mentorType === 'INTERNAL' },
    { name: 'externalMentorName', label: 'External mentor name', type: 'text', showIf: (v) => !!v.moreDetails && v.mentorType === 'EXTERNAL' },
    { name: 'schedulePeriod', label: 'Schedule period', type: 'select', options: [{ label: '— Select —', value: '' }, ...schedulePeriods], showIf: (v) => !!v.moreDetails, info: 'How often the training repeats in the year. Month-wise lets you give a From and To month. Example: Quarterly for a 5S refresher.' },
    { name: 'monthFrom', label: 'From month', type: 'select', options: [{ label: '—', value: '' }, ...months], showIf: (v) => !!v.moreDetails && v.schedulePeriod === 'MONTH_WISE' },
    { name: 'monthTo', label: 'To month', type: 'select', options: [{ label: '—', value: '' }, ...months], showIf: (v) => !!v.moreDetails && v.schedulePeriod === 'MONTH_WISE' },
    { name: 'postponedTo', label: 'Postponed to', type: 'date', showIf: (v) => !!v.moreDetails, info: 'Fill only if the training was moved. Leave empty if it runs in its planned month.' },
    { name: 'remarks', label: 'Remarks', type: 'textarea', showIf: (v) => !!v.moreDetails },
    ...(editingLine
      ? [{ name: 'status', label: 'Status', type: 'select' as const, options: LINE_STATUSES.map((s) => ({ label: s.charAt(0) + s.slice(1).toLowerCase(), value: s })), helpText: 'Normally follows the plan’s approval — change only to correct a mistake' }]
      : []),
  ];

  const lineInitialValues = editingLine
    ? {
        trainingPlanId: editingLine.trainingPlan.id,
        plannedMonth: editingLine.plannedMonth,
        competencyId: editingLine.competency?.id ?? 0,
        trainingProgramId: editingLine.trainingProgram.id,
        trainerId: editingLine.trainerId ?? 0,
        trainerType: editingLine.trainerType ?? '',
        traineeCategory: editingLine.traineeCategory ?? '',
        targetDepartments: editingLine.targetDepartments ?? '',
        mentorType: editingLine.mentorType ?? '',
        mentorEmployeeId: editingLine.mentorEmployeeId ?? 0,
        externalMentorName: editingLine.externalMentorName ?? '',
        schedulePeriod: editingLine.schedulePeriod ?? '',
        monthFrom: editingLine.monthFrom ?? '',
        monthTo: editingLine.monthTo ?? '',
        postponedTo: editingLine.postponedTo ? editingLine.postponedTo.slice(0, 10) : '',
        remarks: editingLine.remarks ?? '',
        participantCount: editingLine.participantCount ?? '',
        estimatedCost: editingLine.estimatedCost != null ? num(editingLine.estimatedCost) : '',
        priority: editingLine.priority,
        isMandatory: editingLine.isMandatory,
        status: editingLine.status,
        moreDetails: !!(editingLine.traineeCategory || editingLine.trainerType || editingLine.targetDepartments || editingLine.mentorType
          || editingLine.schedulePeriod || editingLine.postponedTo || editingLine.remarks),
      }
    : { trainingPlanId: selected?.id ?? '', priority: 'MEDIUM', isMandatory: false, moreDetails: false };

  const columns: Column<TrainingPlanLine>[] = [
    { key: 'plannedMonth', label: 'Month', sortable: true, render: (row) => months[row.plannedMonth - 1]?.label ?? row.plannedMonth },
    {
      key: 'trainingProgram', label: 'Training', render: (row) => (
        <span>
          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{row.trainingProgram.name}</span>
          {row.isMandatory && <StatusBadge tone="danger" className="ml-2">Mandatory</StatusBadge>}
          {row.competency && <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>Builds: {row.competency.name}</span>}
        </span>
      ),
    },
    { key: 'participantCount', label: 'People', render: (row) => row.participantCount ?? '—' },
    { key: 'estimatedCost', label: 'Est. cost', render: (row) => (row.estimatedCost != null ? money(num(row.estimatedCost)) : '—') },
    { key: 'priority', label: 'Priority', render: (row) => <StatusBadge tone={PRIORITY_TONE[row.priority] ?? 'neutral'}>{row.priority.charAt(0) + row.priority.slice(1).toLowerCase()}</StatusBadge> },
    { key: 'status', label: 'Status', render: (row) => <StatusBadge tone={statusTone(row.status)}>{row.status}</StatusBadge> },
    {
      key: 'session',
      label: 'Session',
      render: (row) => {
        if (row.status === 'SCHEDULED') return <span className="text-xs" style={{ color: 'var(--color-success)' }}>✓ Scheduled</span>;
        return selected?.status === 'APPROVED'
          ? <Button size="xs" variant="primary" onClick={() => setSchedulingLine(row)}>Schedule</Button>
          : <span className="text-xs" title="Approve the plan first" style={{ color: 'var(--text-muted)' }}>After approval</span>;
      },
    },
  ];

  const canAddLines = !!selected && !CLOSED.has(selected.status);
  const hint = selected ? nextHint(selected) : null;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning · Step 2 — Plan"
        title="Yearly Training Plan"
        description={<>A plan is the year’s list of trainings. Create the plan once, then add each training to it as a line.<InfoTip text="Steps: add trainings (or pull in approved training needs) → Submit for approval → once approved, click Schedule on each training to create its session in the Training Calendar." /></>}
        actions={
          <>
            <div className="w-40">
              <SearchableSelect
                value={fy}
                options={yearOptions}
                onChange={(v) => { setYear(String(v)); setSelectedId(null); setMonth(''); }}
                placeholder="Financial year"
              />
            </div>
            <Button variant="primary" onClick={() => setPlanModalOpen(true)}>+ New Plan</Button>
          </>
        }
      />

      <StepGuide current={step} />

      {error && <Alert tone="danger">{error}</Alert>}
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}

      {noProgram.length > 0 && (
        <SectionCard title="Approved needs without a program" count={noProgram.length} description="Choose the training for each one. It can then be added to the plan.">
          <ul className="space-y-2">
            {noProgram.map((n) => {
              const value = picked[n.needId] ?? n.suggestedProgramId ?? 0;
              return (
                <li key={n.needId} className="flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold">{n.employee}{n.item ? ` · ${n.item}` : ''}</div>
                    {n.reason && <div className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>{n.reason}</div>}
                  </div>
                  <select className="form-control w-64 max-w-full" aria-label={`Training program for ${n.employee}`} value={value}
                    onChange={(e) => setPicked((p) => ({ ...p, [n.needId]: Number(e.target.value) }))}>
                    <option value={0}>Choose a program…</option>
                    {programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                  <Button size="xs" variant="primary" disabled={!value} onClick={() => void saveProgram(n.needId, value)}>Save</Button>
                </li>
              );
            })}
          </ul>
        </SectionCard>
      )}

      {/* ── 1. Plans of the year ── */}
      <SectionCard title={`Plans for FY ${fy}`} count={yearPlans.length} description="Click a plan to see and edit its trainings.">
        {yearPlans.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No training plan for FY {fy} yet.</p>
            <Button variant="primary" onClick={() => setPlanModalOpen(true)}>+ Create the FY {fy} plan</Button>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {yearPlans.map((p) => {
              const s = statsByPlan.get(p.id) ?? { count: 0, cost: 0, people: 0 };
              const isSel = selected?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => { setSelectedId(p.id); setMonth(''); }}
                  aria-pressed={isSel}
                  className="rounded-xl border p-3 text-left transition hover:shadow-sm"
                  style={{
                    borderColor: isSel ? 'var(--primary)' : 'var(--border-main)',
                    backgroundColor: isSel ? 'var(--primary-light)' : 'var(--bg-card)',
                    boxShadow: isSel ? '0 0 0 1px var(--primary)' : undefined,
                  }}
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{planName(p)}</span>
                    <StatusBadge tone={statusTone(p.status)}>{p.status.replace('_', ' ')}</StatusBadge>
                  </span>
                  <span className="mt-1 block text-xs" style={{ color: 'var(--text-muted)' }}>
                    {s.count} training{s.count === 1 ? '' : 's'} · {s.people} people · {money(s.cost)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </SectionCard>

      {/* ── 2. The chosen plan's trainings ── */}
      {selected && (
        <SectionCard
          title={
            <span className="flex flex-wrap items-center gap-2">
              {planName(selected)}
              <StatusBadge tone={statusTone(selected.status)}>{selected.status.replace('_', ' ')}</StatusBadge>
            </span>
          }
          description={`Trainings in this plan · FY ${selected.year}`}
          actions={
            <span className="flex flex-wrap items-center gap-1.5">
              <PreviewButton
                size="xs"
                source={`/api/training-plans/${selected.id}/export-excel`}
                title={`Training calendar — ${planName(selected)}`}
                fileName={`training-calendar-${selected.year}.xlsx`}
              />
              <a
                href={`/api/training-plans/${selected.id}/export-excel`}
                className="inline-flex items-center rounded-lg border px-2.5 py-1 text-xs font-semibold transition hover:opacity-80"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
                title="Download the annual training calendar (Excel)"
              >
                Calendar Excel
              </a>
              {planButtons(selected).map((b) => (
                <Button key={b.action} size="xs" variant={b.variant} onClick={() => runPlanAction(selected.id, b)}
                  disabled={b.action === 'SUBMIT' && selStats.count === 0}
                  title={b.action === 'SUBMIT' && selStats.count === 0 ? 'Add at least one training first' : undefined}>
                  {b.label}
                </Button>
              ))}
            </span>
          }
        >
          <div className="space-y-4">
            {hint && <Alert tone={hint.tone}>{hint.text}</Alert>}

            <KPIGrid columns={4}>
              <KPICard label="Trainings" value={shownStats.count} tone="info"
                subtitle={shownStats.count !== selStats.count ? `of ${selStats.count} in the plan` : 'In the plan'} />
              <KPICard label="People planned" value={shownStats.people} tone="accent"
                subtitle={shownStats.count !== selStats.count ? `of ${selStats.people} in the plan` : undefined} />
              <KPICard label="Estimated cost" value={money(shownStats.cost)} tone={budget && selStats.cost > budget ? 'danger' : 'warning'}
                subtitle={budget ? `Plan ${money(selStats.cost)} · budget ${money(budget)}` : shownStats.count !== selStats.count ? `Plan ${money(selStats.cost)}` : undefined} />
              <KPICard label="Scheduled" value={`${shownStats.scheduled} / ${shownStats.count}`} tone="success"
                subtitle={shownStats.count !== selStats.count ? `${scheduledCount} / ${selStats.count} in the plan` : undefined} />
            </KPIGrid>

            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" disabled={!canAddLines}
                onClick={() => { setEditingLine(null); setLineModalOpen(true); }}>
                + Add Training
              </Button>
              {EDITABLE.has(selected.status) && (
                <Button variant="secondary" disabled={needsWaiting === 0} onClick={() => setNeedsOpen(true)}
                  title={needsWaiting === 0 ? 'No approved training needs waiting to be planned' : 'One training per program, with the people who need it'}>
                  Add from approved needs ({needsWaiting})
                </Button>
              )}
            </div>

            <StatusPillTabs items={tabs.items} value={tabs.value} onChange={tabs.setValue} />
            <DataTable
              variant="card"
              clientPaging
              columns={columns}
              data={tabs.filtered}
              loading={loading}
              searchPlaceholder="Search trainings..."
              onEdit={canAddLines ? (row) => { setEditingLine(row); setLineModalOpen(true); } : undefined}
              onDelete={canAddLines ? (row) => setDeleteTarget(row) : undefined}
              emptyMessage={selStats.count === 0 ? 'No trainings in this plan yet. Click “+ Add Training”.' : 'No trainings match this filter.'}
              filters={
                <>
                  <div className="w-40">
                    <SearchableSelect
                      value={month}
                      options={[{ label: 'All months', value: '' }, ...months]}
                      onChange={(v) => setMonth(String(v))}
                      placeholder="All months"
                    />
                  </div>
                  {lineFilters.controls}
                </>
              }
            />
          </div>
        </SectionCard>
      )}

      <FormModal
        title="New training plan"
        fields={planFields}
        initialValues={{ year: fy, departmentId: '' }}
        isOpen={planModalOpen}
        onClose={() => setPlanModalOpen(false)}
        onSubmit={handleAddPlan}
        submitLabel="Create plan"
        layout="two-column"
      >
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          The plan starts as a Draft. You add its trainings next, then submit it for approval.
        </p>
      </FormModal>

      <FormModal
        title={editingLine ? 'Edit training' : `Add a training to ${selected ? planName(selected) : 'the plan'}`}
        fields={lineFields}
        initialValues={lineInitialValues}
        isOpen={lineModalOpen}
        onClose={() => { setLineModalOpen(false); setEditingLine(null); }}
        onSubmit={handleSaveLine}
        submitLabel={editingLine ? 'Update' : 'Add training'}
        layout="two-column"
      />

      <FormModal
        title="Add approved training needs to this plan"
        fields={[
          {
            name: 'planId', label: 'Plan', type: 'select', required: true,
            options: plans.filter((p) => EDITABLE.has(p.status)).map((p) => ({ label: `${planName(p)} (${p.year})`, value: p.id })),
            helpText: 'One training per program, with the people who need it as participants',
          },
          { name: 'plannedMonth', label: 'Planned month', type: 'select', required: true, options: months },
          {
            name: 'programIds', label: 'Training programs', type: 'multiselect',
            options: needGroups.map((g) => ({ label: `${g.programName} — ${g.employees} employee${g.employees === 1 ? '' : 's'}${g.mandatory ? ' (mandatory)' : ''}`, value: g.programId })),
            helpText: 'Leave empty to add every program listed',
          },
        ]}
        initialValues={{ planId: selected?.id ?? '' }}
        isOpen={needsOpen}
        onClose={() => setNeedsOpen(false)}
        onSubmit={addNeeds}
        submitLabel="Add to plan"
      />

      <FormModal
        title={schedulingLine ? `Schedule — ${schedulingLine.trainingProgram.name}` : 'Schedule'}
        fields={[
          { name: 'scheduledDate', label: 'Session date', type: 'date', required: true },
          { name: 'startTime', label: 'Start time', type: 'text', placeholder: '10:00' },
          { name: 'endTime', label: 'End time', type: 'text', placeholder: '12:00' },
          { name: 'trainerId', label: 'Trainer', type: 'select', options: [{ label: '— Plan line trainer —', value: 0 }, ...trainers.map((t) => ({ label: t.name, value: t.id }))] },
        ]}
        initialValues={{}}
        isOpen={schedulingLine !== null}
        onClose={() => setSchedulingLine(null)}
        onSubmit={scheduleLine}
        submitLabel="Create session"
      >
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          {schedulingLine?.participantCount ?? 0} participant(s) on this training are nominated and approved automatically.
        </p>
      </FormModal>

      <ConfirmDialog
        title="Delete training"
        message={deleteTarget ? `Remove “${deleteTarget.trainingProgram.name}” (${months[deleteTarget.plannedMonth - 1]?.label}) from this plan?` : ''}
        isOpen={deleteTarget !== null}
        onConfirm={() => { if (deleteTarget) void handleDelete(deleteTarget); }}
        onClose={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        title={actionConfirm ? `${actionConfirm.label}` : ''}
        message={
          <span className="block">
            {actionConfirm?.action === 'REJECT' ? 'Reject this training plan?'
              : actionConfirm?.action === 'CANCEL' ? 'Cancel this approved plan? Trainings already scheduled stay in the calendar.'
              : 'Return this plan to the person who submitted it?'} You can note a reason below (optional).
            <textarea
              value={actionReason}
              onChange={(e) => setActionReason(e.target.value)}
              rows={2}
              placeholder="Reason (optional)"
              className="form-control mt-2"
            />
          </span>
        }
        confirmLabel={actionConfirm?.label ?? 'Confirm'}
        isOpen={actionConfirm !== null}
        onConfirm={() => { if (actionConfirm) void planAction(actionConfirm.planId, actionConfirm.action, actionReason); }}
        onClose={() => setActionConfirm(null)}
      />
    </div>
  );
}
