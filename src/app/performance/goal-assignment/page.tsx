/**
 * Goal Assignment — apply an Active template to employees for a cycle.
 *
 * Bulk assign deep-copies the template snapshot and lands each set in
 * Pending Acceptance, so later template edits cannot rewrite issued goals.
 * A set the employee returns can be re-assigned, which re-issues it from the
 * (possibly corrected) template.
 */

'use client';

import { Eye, PencilLine, PlayCircle } from 'lucide-react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert, Button, Checkbox, DataTable, FormModal, PageHeader, SearchableSelect, SectionCard, Spinner, StatusBadge, StatusFilterTabs,
  type Column, type BadgeTone, RowAction, useConfirm,
} from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { employeeOrgFilters } from '@/hooks/employeeOrgFilters';
import { ASSESSMENT_STATUS_LABEL, ASSESSMENT_STATUS_TONE } from '@/lib/performance/assessmentWorkflow';
import { empId } from '@/lib/employeeId';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';

interface Cycle { id: number; code: string; name: string; status: string; startDate: string; endDate: string }
interface Employee {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  firstName: string;
  lastName: string;
  jobInfos?: Array<{ department?: { id: number; name: string } | null; designation?: { id: number; name: string } | null }>;
}
interface TemplateKpi { kpiId: number; weightage: string; target: string; unit?: string; kpi?: { code: string; name: string } }
interface TemplateKra {
  kraId: number;
  weightage: string;
  kraCode?: string | null;
  kraName?: string | null;
  kra?: { code: string; name: string };
  kpis: TemplateKpi[];
}
interface TemplateRow {
  id: number;
  code: string;
  name: string;
  departmentId: number | null;
  designationId: number | null;
  kras: TemplateKra[];
  _count?: { kras: number };
}
interface AssignmentRow {
  id: number;
  employeeId: number;
  cycleId: number;
  status: string; // goal-setting statuses, then the assessment phase (see ASSESSMENT_STATUS_LABEL)
  createdAt: string;
  selfAssessmentSubmittedAt?: string | null;
  submittedAt: string | null;
  employeeRemark: string | null;
  employee: { id: number; employeeCode: string; oldEmployeeCode: string | null; firstName: string; lastName: string } | null;
  cycle: { id: number; code: string; name: string; status: string };
  template: { id: number; code: string; name: string } | null;
  _count: { kras: number };
  kras?: Array<{
    id: number;
    weightage: string;
    kraCode?: string | null;
    kraName?: string | null;
    kra: { code: string; name: string; category: string };
    kpis: Array<{
      id: number;
      target: string;
      unit: string;
      weightage: string;
      measurementType: string;
      kpi: { code: string; name: string };
    }>;
  }>;
}

interface Option { id: number; code: string; name: string }

const STATUS_TONE: Record<string, BadgeTone> = {
  ...ASSESSMENT_STATUS_TONE,
  ACCEPTED: 'success',
};
const STATUS_LABEL: Record<string, string> = {
  DRAFT: 'Draft',
  PENDING_ACCEPTANCE: 'Pending Acceptance',
  ACCEPTED: 'Accepted',
  RETURNED: 'Returned',
  ...ASSESSMENT_STATUS_LABEL,
  // RETURNED above is the employee sending goals back; this one is a reviewer sending an assessment back.
  ASSESSMENT_RETURNED: 'Assessment Returned',
};

// Tabs follow the goal-setting lifecycle; every assessment-phase status folds into one "In Assessment" tab.
const ASSIGNMENT_STATUSES = ['DRAFT', 'PENDING_ACCEPTANCE', 'RETURNED', 'ACCEPTED', 'IN_ASSESSMENT', 'COMPLETED'];
const ASSIGNMENT_TAB_LABELS = { PENDING_ACCEPTANCE: 'Pending Acceptance', IN_ASSESSMENT: 'In Assessment' };
const ASSIGNMENT_TAB_TONES = { pending_acceptance: 'warning', in_assessment: 'default', accepted: 'success' } as const;
const IN_ASSESSMENT = new Set(['SELF_ASSESSMENT', 'MANAGER_ASSESSMENT', 'REVIEWER_ASSESSMENT', 'HR_FINALIZATION', 'ASSESSMENT_RETURNED']);
const getAssignmentStatus = (r: AssignmentRow) => (IN_ASSESSMENT.has(r.status) ? 'IN_ASSESSMENT' : r.status);
// A KPI target may be revised until the employee submits their self-assessment (BRD §36, Q5).
const REVISABLE = new Set(['PENDING_ACCEPTANCE', 'ACCEPTED', 'SELF_ASSESSMENT']);
type RevisingKpi = { id: number; label: string; target: string; unit: string };

const fullName = (e: AssignmentRow['employee'] | Employee | null) =>
  e ? `${empId(e)} — ${e.firstName} ${e.lastName}` : 'Unknown employee';

export default function GoalAssignmentPage() {
  const [cycles, setCycles] = useState<Cycle[]>([]);
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<Option[]>([]);
  const [rows, setRows] = useState<AssignmentRow[]>([]);

  const [cycleId, setCycleId] = usePersistedState('cycleId', '');
  const [departmentId, setDepartmentId] = usePersistedState('departmentId', '');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [wizard, setWizard] = useState(false);
  const [wizCycleId, setWizCycleId] = useState('');
  const [wizTemplateId, setWizTemplateId] = useState('');
  const [wizDept, setWizDept] = useState('');
  const [wizDesig, setWizDesig] = useState('');
  const [wizSearch, setWizSearch] = useState('');
  const [selected, setSelected] = useState<number[]>([]);
  const [viewing, setViewing] = useState<AssignmentRow | null>(null);
  const [revising, setRevising] = useState<RevisingKpi | null>(null);
  const { confirm } = useConfirm();

  const tabs = useStatusTabs(rows, getAssignmentStatus, { statuses: ASSIGNMENT_STATUSES, labels: ASSIGNMENT_TAB_LABELS, tones: ASSIGNMENT_TAB_TONES });
  // Cycle and department refetch from the server; designation / employee type / template slice the loaded rows.
  const dir = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<AssignmentRow>[]>(
    () => [
      ...employeeOrgFilters<AssignmentRow>(dir, (r) => dir.byId.get(r.employeeId), ['designation', 'employeeType']),
      { key: 'template', label: 'Templates', get: (r) => r.template?.name, width: 'w-48' },
    ],
    [dir],
  );
  const f = useTableFilters(tabs.filtered, filterDefs, { showReset: false });

  const fetchRows = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        ...(cycleId ? { cycleId } : {}),
        ...(departmentId ? { departmentId } : {}),
      });
      const res = await fetch(`/api/performance/goal-assignment?${params}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Failed to load assignments');
      setRows((await res.json()).data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [cycleId, departmentId]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void fetchRows(); }, [fetchRows]);

  useEffect(() => {
    void (async () => {
      const [c, t, e, d] = await Promise.all([
        fetch('/api/masters/performance-cycles'),
        fetch('/api/performance/goal-templates'),
        fetch('/api/employees?limit=1000'),
        fetch('/api/masters/departments?limit=500'),
      ]);
      if (c.ok) {
        const list: Cycle[] = (await c.json()).data ?? [];
        setCycles(list);
        const active = list.find((x) => x.status === 'ACTIVE');
        if (active) {
          setCycleId(String(active.id));
          setWizCycleId(String(active.id));
        }
      }
      if (t.ok) setTemplates((await t.json()).data ?? []);
      if (e.ok) setEmployees((await e.json()).data ?? []);
      if (d.ok) setDepartments((await d.json()).data ?? []);
    })();
  }, []);

  const designations = useMemo(() => {
    const map = new Map<number, string>();
    for (const emp of employees) {
      const d = emp.jobInfos?.[0]?.designation;
      if (d) map.set(d.id, d.name);
    }
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [employees]);

  const assignedIds = useMemo(() => {
    const targetCycle = Number(wizCycleId || cycleId);
    return new Set(rows.filter((r) => r.cycleId === targetCycle).map((r) => r.employeeId));
  }, [rows, wizCycleId, cycleId]);

  const pickable = useMemo(() => {
    const q = wizSearch.trim().toLowerCase();
    return employees.filter((emp) => {
      if (assignedIds.has(emp.id)) return false;
      const job = emp.jobInfos?.[0];
      if (wizDept && job?.department?.id !== Number(wizDept)) return false;
      if (wizDesig && job?.designation?.id !== Number(wizDesig)) return false;
      if (!q) return true;
      return `${emp.employeeCode} ${emp.oldEmployeeCode ?? ''} ${emp.firstName} ${emp.lastName}`.toLowerCase().includes(q);
    });
  }, [employees, assignedIds, wizDept, wizDesig, wizSearch]);

  const preview = templates.find((t) => String(t.id) === wizTemplateId);

  const openView = async (row: AssignmentRow) => {
    const res = await fetch(`/api/performance/goal-assignment/${row.id}`);
    if (!res.ok) {
      setError((await res.json().catch(() => ({}))).error ?? 'Failed to load assignment');
      return;
    }
    setViewing(await res.json());
  };

  const assign = async () => {
    if (!wizCycleId || !wizTemplateId || selected.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/performance/goal-assignment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cycleId: Number(wizCycleId),
          templateId: Number(wizTemplateId),
          employeeIds: selected,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error([body.error, ...(body.details ?? [])].filter(Boolean).join(' · '));
      const skipNote = body.skippedCount ? ` ${body.skippedCount} skipped.` : '';
      setNotice(`Assigned goals to ${body.assignedCount} employee${body.assignedCount === 1 ? '' : 's'}.${skipNote}`);
      setWizard(false);
      setSelected([]);
      await fetchRows();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Assign failed');
    } finally {
      setBusy(false);
    }
  };

  // Opens the assessment phase: ACCEPTED → SELF_ASSESSMENT, one set at a time
  // (the API snapshots the cycle's chain type and self-assessment deadline).
  const startAssessment = async (targets: AssignmentRow[]) => {
    const list = targets.filter((r) => r.status === 'ACCEPTED');
    if (list.length === 0) return;
    const ok = await confirm({
      title: 'Start assessment',
      message: list.length === 1
        ? `Open self-assessment for ${fullName(list[0].employee)}? The employee can then enter actuals and self-ratings.`
        : `Open self-assessment for ${list.length} employees with accepted goals?`,
      confirmLabel: 'Start assessment',
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    const failures: string[] = [];
    let started = 0;
    for (const r of list) {
      const res = await fetch(`/api/performance/goal-assignment/${r.id}/start-assessment`, { method: 'POST' });
      if (res.ok) started += 1;
      else failures.push(`${fullName(r.employee)}: ${(await res.json().catch(() => ({}))).error ?? 'failed'}`);
    }
    setBusy(false);
    if (started) setNotice(`Self-assessment opened for ${started} employee${started === 1 ? '' : 's'}.`);
    if (failures.length) setError(failures.join(' · '));
    setViewing(null);
    await fetchRows();
  };

  const requestRevision = async (values: Record<string, string | number | boolean>) => {
    if (!revising) return;
    const res = await fetch('/api/performance/kpi-revisions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        goalKpiId: revising.id,
        revisedTarget: Number(values.revisedTarget),
        revisionDate: String(values.revisionDate),
        reason: String(values.reason ?? ''),
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error ?? 'Failed to request revision');
    setRevising(null);
    setNotice('Target revision sent to HR for approval (Performance → KPI Revisions).');
  };

  const acceptedInView = f.filtered.filter((r) => r.status === 'ACCEPTED');

  const columns: Column<AssignmentRow>[] = [
    { key: 'employee', label: 'Employee Name', render: (r) => fullName(r.employee) },
    { key: 'template', label: 'Template Used', render: (r) => (r.template ? `${r.template.code} — ${r.template.name}` : '—') },
    { key: 'cycle', label: 'Cycle', render: (r) => r.cycle.code },
    {
      key: 'status',
      label: 'Status',
      render: (r) => <StatusBadge tone={STATUS_TONE[r.status] ?? 'neutral'} dot>{STATUS_LABEL[r.status] ?? r.status}</StatusBadge>,
    },
    {
      key: 'assigned',
      label: 'Assigned Date',
      render: (r) => (r.submittedAt ?? r.createdAt).slice(0, 10),
    },
  ];

  const wizCycle = cycles.find((c) => String(c.id) === wizCycleId);
  const canRevise = viewing != null && REVISABLE.has(viewing.status) && !viewing.selfAssessmentSubmittedAt;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Performance"
        title="Goal Assignment"
        description="Assign an Active goal template to employees for a performance cycle. Each assignment copies the template snapshot; the employee then accepts or returns it."
        actions={
          viewing || wizard
            ? <Button variant="ghost" onClick={() => { setViewing(null); setWizard(false); }}>Back to list</Button>
            : (
              <div className="flex flex-wrap gap-2">
                {acceptedInView.length > 0 && (
                  <Button variant="secondary" disabled={busy} onClick={() => void startAssessment(acceptedInView)}>
                    Start assessment ({acceptedInView.length})
                  </Button>
                )}
                <Button variant="primary" onClick={() => { setWizard(true); setError(null); }}>Assign Goals</Button>
              </div>
            )
        }
      />

      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      {viewing ? (
        <SectionCard
          title={fullName(viewing.employee)}
          description={`${viewing.cycle.code} — ${viewing.template ? `${viewing.template.code} ${viewing.template.name}` : 'Custom'}`}
          actions={
            <div className="flex items-center gap-2">
              {viewing.status === 'ACCEPTED' && (
                <Button variant="primary" disabled={busy} onClick={() => void startAssessment([viewing])}>Start assessment</Button>
              )}
              <StatusBadge tone={STATUS_TONE[viewing.status] ?? 'neutral'} dot>{STATUS_LABEL[viewing.status] ?? viewing.status}</StatusBadge>
            </div>
          }
        >
          {viewing.status === 'RETURNED' && viewing.employeeRemark && (
            <Alert tone="warning">Returned: “{viewing.employeeRemark}”</Alert>
          )}
          <div className="space-y-3">
            {(viewing.kras ?? []).map((kra) => (
              <div key={kra.id} className="rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
                <div className="flex justify-between gap-2 border-b p-2.5" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                  <span className="font-medium">{kra.kraCode ?? kra.kra.code} — {kra.kraName ?? kra.kra.name}</span>
                  <StatusBadge tone="accent">{Number(kra.weightage)}%</StatusBadge>
                </div>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left" style={{ color: 'var(--text-muted)' }}>
                      <th className="px-2.5 py-2 font-medium">KPI</th>
                      <th className="px-2.5 py-2 font-medium">Target</th>
                      <th className="px-2.5 py-2 font-medium">Weight</th>
                      {canRevise && <th className="px-2.5 py-2 font-medium" />}
                    </tr>
                  </thead>
                  <tbody>
                    {kra.kpis.map((kpi) => (
                      <tr key={kpi.id} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                        <td className="px-2.5 py-2">{kpi.kpi.code} — {kpi.kpi.name}</td>
                        <td className="px-2.5 py-2 tabular-nums">{Number(kpi.target)} {kpi.unit}</td>
                        <td className="px-2.5 py-2 tabular-nums">{Number(kpi.weightage)}%</td>
                        {canRevise && (
                          <td className="px-2.5 py-2 text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setRevising({ id: kpi.id, label: `${kpi.kpi.code} — ${kpi.kpi.name}`, target: kpi.target, unit: kpi.unit })}
                            >
                              <PencilLine className="mr-1 h-3.5 w-3.5" /> Revise target
                            </Button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </SectionCard>
      ) : wizard ? (
        <SectionCard title="Assign Goals">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs" style={{ color: 'var(--text-muted)' }}>Cycle *</label>
              <SearchableSelect
                value={wizCycleId}
                options={cycles.map((c) => ({ value: c.id, label: `${c.code} — ${c.name} (${c.status})` }))}
                onChange={(v) => setWizCycleId(String(v))}
                placeholder="Choose a cycle…"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs" style={{ color: 'var(--text-muted)' }}>Template *</label>
              <SearchableSelect
                value={wizTemplateId}
                options={templates.map((t) => ({ value: t.id, label: `${t.code} — ${t.name}` }))}
                onChange={(v) => setWizTemplateId(String(v))}
                placeholder="Choose an Active template…"
              />
            </div>
          </div>
          {wizCycle && wizCycle.status !== 'ACTIVE' && (
            <Alert tone="warning">Goals can only be assigned while a cycle is Active — this one is {wizCycle.status.toLowerCase()}.</Alert>
          )}

          {preview && (
            <div className="mt-4 rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
              <div className="mb-2 text-sm font-medium">Preview — {preview.code}</div>
              {/*
                Full KRA → KPI breakdown, not just a count: this is exactly the
                snapshot each selected employee is about to receive, so the
                assigner should see the targets before confirming.
              */}
              <ul className="space-y-2 text-sm">
                {preview.kras.map((k) => (
                  <li key={k.kraId}>
                    <div className="flex justify-between gap-2 font-medium">
                      <span>{k.kraCode ?? k.kra?.code ? `${k.kraCode ?? k.kra?.code} — ${k.kraName ?? k.kra?.name}` : `KRA #${k.kraId}`}</span>
                      <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        {Number(k.weightage)}%
                      </span>
                    </div>
                    <ul className="mt-1 space-y-0.5 pl-3">
                      {k.kpis.map((p) => (
                        <li
                          key={p.kpiId}
                          className="flex justify-between gap-2 text-xs"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <span className="truncate">{p.kpi ? `${p.kpi.code} — ${p.kpi.name}` : `KPI #${p.kpiId}`}</span>
                          <span className="shrink-0 tabular-nums">
                            target {Number(p.target)}{p.unit ? ` ${p.unit}` : ''} · {Number(p.weightage)}%
                          </span>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs" style={{ color: 'var(--text-muted)' }}>Filter department</label>
              <SearchableSelect
                value={wizDept}
                options={departments.map((d) => ({ value: d.id, label: d.name }))}
                onChange={(v) => setWizDept(String(v))}
                placeholder="All"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs" style={{ color: 'var(--text-muted)' }}>Filter designation</label>
              <SearchableSelect
                value={wizDesig}
                options={designations.map((d) => ({ value: d.id, label: d.name }))}
                onChange={(v) => setWizDesig(String(v))}
                placeholder="All"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs" style={{ color: 'var(--text-muted)' }}>Search employees</label>
              <input className="form-control" value={wizSearch} onChange={(e) => setWizSearch(e.target.value)} />
            </div>
          </div>

          <div className="mt-3 max-h-64 overflow-y-auto rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
            {pickable.length === 0 ? (
              <p className="p-3 text-sm" style={{ color: 'var(--text-muted)' }}>No matching employees (or they already have goals for this cycle).</p>
            ) : pickable.map((emp) => (
              <label key={emp.id} className="flex items-center gap-2 border-b px-3 py-2 text-sm last:border-b-0" style={{ borderColor: 'var(--border-main)' }}>
                <Checkbox
                  checked={selected.includes(emp.id)}
                  onChange={(c) => setSelected((curr) => (c ? [...curr, emp.id] : curr.filter((id) => id !== emp.id)))}
                />
                <span>{fullName(emp)}</span>
                <span className="ml-auto text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {emp.jobInfos?.[0]?.department?.name ?? ''}
                </span>
              </label>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              variant="primary"
              onClick={() => void assign()}
              disabled={busy || !wizCycleId || !wizTemplateId || selected.length === 0 || wizCycle?.status !== 'ACTIVE'}
            >
              {busy ? 'Assigning…' : `Confirm assign (${selected.length})`}
            </Button>
            <Button variant="ghost" onClick={() => setWizard(false)}>Cancel</Button>
          </div>
        </SectionCard>
      ) : loading ? (
        <div className="flex justify-center p-8"><Spinner /></div>
      ) : (
        <>
        <StatusFilterTabs tabs={tabs} />
        <DataTable
          variant="card"
          columns={columns}
          data={f.filtered}
          searchPlaceholder="Filter in this list…"
          filters={
            <>
              <div className="w-44">
                <SearchableSelect
                  value={cycleId}
                  options={cycles.map((c) => ({ value: c.id, label: `${c.code} — ${c.name}` }))}
                  onChange={(v) => setCycleId(String(v))}
                  placeholder="All cycles"
                />
              </div>
              <div className="w-44">
                <SearchableSelect
                  value={departmentId}
                  options={departments.map((d) => ({ value: d.id, label: d.name }))}
                  onChange={(v) => setDepartmentId(String(v))}
                  placeholder="All departments"
                />
              </div>
              {f.controls}
              {(cycleId !== '' || departmentId !== '' || f.activeCount > 0) && (
                <ResetFiltersButton count={[(cycleId !== ''), (departmentId !== '')].filter(Boolean).length + f.activeCount} onClick={() => { setCycleId(''); setDepartmentId(''); f.reset(); }} />
              )}
            </>
          }
          emptyMessage={tabs.value ? `No ${tabs.items.find((i) => i.value === tabs.value)?.label.toLowerCase() ?? ''} goal assignments` : 'No goal assignments yet. Use Assign Goals to copy a template onto employees.'}
          renderRowActions={(row) => (
            <>
              <RowAction label="View" onClick={() => void openView(row)}>
                <Eye className="h-3.5 w-3.5" />
              </RowAction>
              {row.status === 'ACCEPTED' && (
                <RowAction label="Start assessment" onClick={() => void startAssessment([row])}>
                  <PlayCircle className="h-3.5 w-3.5" />
                </RowAction>
              )}
            </>
          )}
        />
        </>
      )}

      <FormModal
        isOpen={revising !== null}
        onClose={() => setRevising(null)}
        title="Revise KPI target"
        fields={[
          {
            name: 'revisedTarget', label: 'Revised target', type: 'number', required: true,
            helpText: revising ? `${revising.label} — current target ${Number(revising.target)} ${revising.unit}. HR must approve before it applies.` : undefined,
          },
          { name: 'revisionDate', label: 'Revision date', type: 'date', required: true },
          { name: 'reason', label: 'Reason', type: 'textarea', required: true, placeholder: 'Why the target is changing mid-cycle' },
        ]}
        initialValues={{ revisionDate: new Date().toISOString().slice(0, 10) }}
        onSubmit={requestRevision}
        submitLabel="Send for approval"
      />
    </div>
  );
}
