'use client';

import { useState, useEffect, useCallback } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { saveError, Alert, Button, DataTable, FormModal, InfoTip, KPICard, KPIGrid, OverlayModal, PageHeader, SearchableSelect, StatusBadge, StatusPillTabs } from '@/components/ui';
import type { BadgeTone, ButtonVariant, Column, FieldDef } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import DateInput from '@/components/ui/DateInput';

interface PlanLine {
  id: number;
  trainingProgramId: number;
  departmentId: number | null;
  employeeGroup: string | null;
  participantCount: number | null;
  trainerId: number | null;
  mentorEmployeeId: number | null;
  plannedDate: string | null;
  duration: number | null;
  venueId: number | null;
  method: string | null;
  budget: number | null;
  estimatedCost: number | null;
  status: string;
  trainingProgram: { id: number; name: string; category: string | null };
}

interface MonthlyPlan {
  id: number;
  trainingPlanId: number | null;
  year: number;
  month: number;
  departmentId: number | null;
  status: string;
  remarks: string | null;
  lines: PlanLine[];
}

interface Opt { id: number; name: string; }
// Yearly plans carry a title and a financial-year label such as "2026-27".
interface AnnualPlan { id: number; year: string; title: string | null; }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const STATUS_TONE: Record<string, BadgeTone> = {
  DRAFT: 'neutral',
  SUBMITTED: 'warning',
  UNDER_REVIEW: 'warning',
  APPROVED: 'info',
  SCHEDULED: 'info',
  IN_PROGRESS: 'warning',
  COMPLETED: 'success',
  CANCELLED: 'danger',
  POSTPONED: 'warning',
};

// Monthly-plan lifecycle. The list is server-paged: pills carry no counts and
// the selected status goes to the API as `status`.
const PLAN_STATUSES = ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'POSTPONED', 'CANCELLED'];
const PLAN_TONES = { draft: 'neutral', cancelled: 'neutral', in_progress: 'warning', under_review: 'warning', postponed: 'warning', scheduled: 'default' } as const;
const getPlanStatus = (p: MonthlyPlan) => p.status;

// Actions offered per status (mirrors API TRANSITIONS).
const ACTIONS: Record<string, { action: string; label: string; variant: ButtonVariant }[]> = {
  DRAFT: [{ action: 'SUBMIT', label: 'Submit', variant: 'primary' }],
  SUBMITTED: [
    { action: 'REVIEW', label: 'Start Review', variant: 'secondary' },
    { action: 'APPROVE', label: 'Approve', variant: 'success' },
    { action: 'RETURN', label: 'Return', variant: 'secondary' },
  ],
  UNDER_REVIEW: [
    { action: 'APPROVE', label: 'Approve', variant: 'success' },
    { action: 'RETURN', label: 'Return', variant: 'secondary' },
  ],
  APPROVED: [
    { action: 'SCHEDULE', label: 'Schedule', variant: 'primary' },
    { action: 'START', label: 'Start', variant: 'success' },
    { action: 'POSTPONE', label: 'Postpone', variant: 'secondary' },
    { action: 'CANCEL', label: 'Cancel', variant: 'danger' },
  ],
  SCHEDULED: [
    { action: 'START', label: 'Start', variant: 'success' },
    { action: 'POSTPONE', label: 'Postpone', variant: 'secondary' },
    { action: 'CANCEL', label: 'Cancel', variant: 'danger' },
  ],
  IN_PROGRESS: [{ action: 'COMPLETE', label: 'Complete', variant: 'success' }],
  POSTPONED: [
    { action: 'SUBMIT', label: 'Re-Submit', variant: 'primary' },
    { action: 'CANCEL', label: 'Cancel', variant: 'danger' },
  ],
};

interface Session { id: number; trainingProgramId: number; scheduledDate: string | null; status: string; }

// Sessions can be created from a line only once the plan has been approved.
const SESSION_STATUSES = ['APPROVED', 'SCHEDULED', 'IN_PROGRESS'];

// Actions that used an amber fill — shown as warning-tinted secondary buttons.
const WARNING_ACTIONS = new Set(['REVIEW', 'RETURN', 'POSTPONE']);

export default function MonthlyPlanPage() {
  const [records, setRecords] = useState<MonthlyPlan[]>([]);
  const [programs, setPrograms] = useState<Opt[]>([]);
  const [trainers, setTrainers] = useState<Opt[]>([]);
  const [venues, setVenues] = useState<Opt[]>([]);
  const [departments, setDepartments] = useState<Opt[]>([]);
  const [annualPlans, setAnnualPlans] = useState<AnnualPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [year, setYear] = usePersistedState('year', String(new Date().getFullYear()));
  const [monthFilter, setMonthFilter] = usePersistedState('monthFilter', '');
  const [deptFilter, setDeptFilter] = usePersistedState('deptFilter', '');
  const tabs = useStatusTabs<MonthlyPlan>([], getPlanStatus, { statuses: PLAN_STATUSES, tones: PLAN_TONES, initial: 'DRAFT', hideCounts: true });
  const status = tabs.value.toUpperCase();
  const [page, setPage] = useState(1);
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  const [modalOpen, setModalOpen] = useState(false);
  const [detail, setDetail] = useState<MonthlyPlan | null>(null);
  const [lineForm, setLineForm] = useState({ trainingProgramId: '', plannedDate: '', trainerId: '', venueId: '', participantCount: '', estimatedCost: '' });
  const [refresh, setRefresh] = useState(0);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [sessionDates, setSessionDates] = useState<Record<number, string>>({});
  const [sessionBusy, setSessionBusy] = useState<number | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);

  // The sessions already on the calendar for the open plan's month.
  const detailMonth = detail ? `${detail.year}-${String(detail.month).padStart(2, '0')}` : null;
  const loadSessions = useCallback(async () => {
    setSessionError(null);
    if (!detailMonth) { setSessions([]); return; }
    const res = await fetch(`/api/training-schedules?month=${detailMonth}&limit=500`);
    if (res.ok) setSessions((await res.json()).data ?? []);
  }, [detailMonth]);

  useEffect(() => {
    const t = setTimeout(() => void loadSessions(), 0);
    return () => clearTimeout(t);
  }, [loadSessions]);

  const sessionFor = (l: PlanLine) => sessions.find((x) =>
    x.status !== 'CANCELLED' && x.trainingProgramId === l.trainingProgramId
    && (!l.plannedDate || x.scheduledDate?.slice(0, 10) === l.plannedDate.slice(0, 10)));

  const createSession = async (l: PlanLine) => {
    const date = l.plannedDate?.slice(0, 10) ?? sessionDates[l.id];
    if (!date) return;
    setSessionBusy(l.id);
    setSessionError(null);
    const res = await fetch('/api/training-schedules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trainingProgramId: l.trainingProgramId, scheduledDate: date, trainerId: l.trainerId, venueId: l.venueId,
        method: l.method, duration: l.duration, maxParticipants: l.participantCount,
      }),
    });
    setSessionBusy(null);
    if (!res.ok) {
      const e = await res.json().catch(() => ({}));
      setSessionError(e.error ?? 'Could not create the session');
      return;
    }
    await loadSessions();
  };

  useEffect(() => {
    const load = async () => {
      const [p, t, v, d, a] = await Promise.all([
        fetch('/api/training-programs'), fetch('/api/trainers'), fetch('/api/training-venues'),
        fetch('/api/masters/departments'), fetch('/api/training-plans?limit=100'),
      ]);
      if (p.ok) setPrograms(await p.json());
      if (t.ok) setTrainers(await t.json());
      if (v.ok) setVenues(await v.json());
      if (d.ok) {
        const j = await d.json();
        setDepartments(j.data ?? j);
      }
      if (a.ok) {
        const j = await a.json();
        setAnnualPlans(j.data ?? []);
      }
    };
    void load();
  }, []);

  const fetchPlans = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(pager.limit) });
      if (year) params.set('year', year);
      if (status) params.set('status', status);
      if (monthFilter) params.set('month', monthFilter);
      if (deptFilter) params.set('departmentId', deptFilter);
      const res = await fetch(`/api/monthly-training-plans?${params}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const json = await res.json();
      setRecords(json.data);
      setPagination(json.pagination);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [page, pager.limit, year, status, monthFilter, deptFilter]);

  useEffect(() => {
    const t = setTimeout(() => void fetchPlans(), 0);
    return () => clearTimeout(t);
  }, [fetchPlans, refresh]);

  const handleCreate = async (values: Record<string, string | number | boolean>) => {
    const res = await fetch('/api/monthly-training-plans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        year: Number(values.year),
        month: Number(values.month),
        departmentId: values.departmentId ? Number(values.departmentId) : null,
        trainingPlanId: values.trainingPlanId ? Number(values.trainingPlanId) : null,
        remarks: values.remarks || null,
        generateFromAnnual: Boolean(values.generateFromAnnual),
        lines: [],
      }),
    });
    if (!res.ok) {
      const e = await res.json();
      throw saveError(e, 'Create failed');
    }
    setModalOpen(false);
    setRefresh((n) => n + 1);
  };

  const handleAction = async (id: number, action: string) => {
    const res = await fetch(`/api/monthly-training-plans/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    if (!res.ok) {
      const e = await res.json();
      setError(e.error ?? `${action} failed`);
      return;
    }
    setRefresh((n) => n + 1);
    if (detail?.id === id) {
      const j = await res.json();
      setDetail(j);
    }
  };

  const handleAddLine = async () => {
    if (!detail || !lineForm.trainingProgramId) return;
    const lines = [
      ...detail.lines.map((l) => ({
        trainingProgramId: l.trainingProgramId, departmentId: l.departmentId, employeeGroup: l.employeeGroup,
        participantCount: l.participantCount, trainerId: l.trainerId, mentorEmployeeId: l.mentorEmployeeId,
        plannedDate: l.plannedDate, duration: l.duration, venueId: l.venueId, method: l.method,
        budget: l.budget, estimatedCost: l.estimatedCost, status: l.status,
      })),
      {
        trainingProgramId: Number(lineForm.trainingProgramId),
        plannedDate: lineForm.plannedDate || null,
        trainerId: lineForm.trainerId ? Number(lineForm.trainerId) : null,
        venueId: lineForm.venueId ? Number(lineForm.venueId) : null,
        participantCount: lineForm.participantCount ? Number(lineForm.participantCount) : null,
        estimatedCost: lineForm.estimatedCost ? Number(lineForm.estimatedCost) : null,
      },
    ];
    const res = await fetch(`/api/monthly-training-plans/${detail.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        year: detail.year, month: detail.month, departmentId: detail.departmentId,
        trainingPlanId: detail.trainingPlanId, remarks: detail.remarks, lines,
      }),
    });
    if (!res.ok) {
      const e = await res.json();
      setError(e.error ?? 'Add line failed');
      return;
    }
    const j = await res.json();
    setDetail(j);
    setLineForm({ trainingProgramId: '', plannedDate: '', trainerId: '', venueId: '', participantCount: '', estimatedCost: '' });
    setRefresh((n) => n + 1);
  };

  const fields: FieldDef[] = [
    { name: 'year', label: 'Year', type: 'number', required: true, defaultValue: new Date().getFullYear() },
    { name: 'month', label: 'Month', type: 'select', required: true, options: MONTHS.map((m, i) => ({ label: m, value: i + 1 })) },
    { name: 'departmentId', label: 'Department', type: 'select', options: [{ label: '— All —', value: 0 }, ...departments.map((d) => ({ label: d.name, value: d.id }))], info: 'The department this month\'s plan is for. Choose "All" for a plant-wide plan. With a department, only that department\'s annual plans are used to fill lines.' },
    { name: 'trainingPlanId', label: 'Source Annual Plan', type: 'select', options: [{ label: '— None —', value: 0 }, ...annualPlans.map((p) => ({ label: `${p.title || 'Training plan'} (${p.year})`, value: p.id }))], info: 'The yearly plan to copy from. Leave as None to use every annual plan of that financial year (April–March).' },
    { name: 'generateFromAnnual', label: 'Generate lines from annual plan', type: 'checkbox', defaultValue: false, info: 'Tick to copy the trainings planned for this month in the annual plan into this plan, with their trainer and head count. Example: November 2026 picks up the FY 2026-27 lines set for November. Untick to add lines by hand.' },
    { name: 'remarks', label: 'Remarks', type: 'text' },
  ];

  const columns: Column<MonthlyPlan>[] = [
    { key: 'year', label: 'Period', render: (r) => `${MONTHS[r.month - 1]} ${r.year}` },
    { key: 'departmentId', label: 'Department', render: (r) => departments.find((d) => d.id === r.departmentId)?.name ?? '— All —' },
    { key: 'lines', label: 'Programs', render: (r) => r.lines.length },
    { key: 'estimatedCost', label: 'Est. Cost', render: (r) => r.lines.reduce((s, l) => s + (Number(l.estimatedCost) || 0), 0).toLocaleString() },
    { key: 'status', label: 'Status', render: (r) => (
      <StatusBadge tone={STATUS_TONE[r.status] ?? 'neutral'}>{r.status.replace(/_/g, ' ')}</StatusBadge>
    ) },
    { key: 'id', label: 'Actions', render: (r) => (
      <div className="flex gap-1.5">
        <Button size="xs" variant="primary" onClick={() => setDetail(r)}>View</Button>
        {(ACTIONS[r.status] ?? []).slice(0, 1).map((a) => (
          <Button
            key={a.action}
            size="xs"
            variant={a.variant}
            onClick={() => void handleAction(r.id, a.action)}
            style={WARNING_ACTIONS.has(a.action) ? { color: 'var(--color-warning)' } : undefined}
          >
            {a.label}
          </Button>
        ))}
      </div>
    ) },
  ];

  // Follows the year / month / department / status filters. Line figures are for the plans on
  // this page (the list is server-paged), so the caption says so when there is more than one page.
  const lines = records.flatMap((r) => r.lines);
  const kpis = {
    total: pagination.total,
    programs: lines.length,
    participants: lines.reduce((s, l) => s + (Number(l.participantCount) || 0), 0),
    cost: lines.reduce((s, l) => s + (Number(l.estimatedCost) || 0), 0),
    linesDone: lines.filter((l) => l.status === 'COMPLETED').length,
  };
  const scopeNote = pagination.totalPages > 1 ? `On this page (${records.length} of ${pagination.total} plans)` : undefined;
  const filterNote = [
    year ? `Year ${year}` : 'All years',
    monthFilter ? MONTHS[Number(monthFilter) - 1] : null,
    deptFilter ? departments.find((d) => String(d.id) === deptFilter)?.name : null,
    tabs.value ? tabs.value.replace(/_/g, ' ').toLowerCase() : null,
  ].filter(Boolean).join(' · ');

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Monthly Training Plan"
        description={<>Monthly plans generated from the annual plan, with the approval workflow. Create the month, copy its trainings from the annual plan, add or change lines, then send it for approval.<InfoTip text="Steps: Draft → Submit → Approve (or Return) → Schedule → Start → Complete. A postponed plan can be sent again." /></>}
        actions={
          <Button variant="primary" onClick={() => setModalOpen(true)}>
            + New Monthly Plan
          </Button>
        }
      />

      <KPIGrid columns={4}>
        <KPICard label="Monthly plans" value={kpis.total} tone="info" subtitle={filterNote} />
        <KPICard label="Programs planned" value={kpis.programs} tone="accent" subtitle={scopeNote ?? `${kpis.linesDone} completed`} />
        <KPICard label="Participants" value={kpis.participants} tone="success" subtitle={scopeNote} />
        <KPICard label="Estimated cost" value={`₹${kpis.cost.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`} tone="warning" subtitle={scopeNote} />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <StatusPillTabs items={tabs.items} value={tabs.value} onChange={(v) => { tabs.setValue(v); setPage(1); }} className="mb-3" />
      <DataTable
        variant="card"
        columns={columns}
        data={records}
        pagination={pagination}
        loading={loading}
        onPageChange={setPage}
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}
        emptyMessage={tabs.value ? `No ${tabs.value.replace(/_/g, ' ')} monthly plans.` : 'No monthly plans yet.'}
        filters={
          <>
            <input
              type="number" step="any"
              value={year}
              onChange={(e) => { setYear(e.target.value); setPage(1); }}
              placeholder="Year"
              className="form-control w-28"
            />
            <div className="w-40">
              <SearchableSelect
                value={monthFilter}
                options={[{ value: '', label: 'All Months' }, ...MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))]}
                onChange={(v) => { setMonthFilter(String(v)); setPage(1); }}
                placeholder="All Months"
              />
            </div>
            <div className="w-52">
              <SearchableSelect
                value={deptFilter}
                options={[{ value: '', label: 'All Departments' }, ...departments.map((d) => ({ value: String(d.id), label: d.name }))]}
                onChange={(v) => { setDeptFilter(String(v)); setPage(1); }}
                placeholder="All Departments"
              />
            </div>
            {(monthFilter !== '' || deptFilter !== '') && (
              <ResetFiltersButton count={[(monthFilter !== ''), (deptFilter !== '')].filter(Boolean).length} onClick={() => { setMonthFilter(''); setDeptFilter(''); setPage(1); }} />
            )}
          </>
        }
      />

      <FormModal
        title="New Monthly Training Plan"
        fields={fields}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleCreate}
        submitLabel="Create"
      />

      <OverlayModal
        open={detail !== null}
        title={detail ? `${MONTHS[detail.month - 1]} ${detail.year} Plan` : ''}
        onClose={() => setDetail(null)}
        size="xl"
      >
        {detail && (
          <>
            <StatusBadge tone={STATUS_TONE[detail.status] ?? 'neutral'} className="mb-4">
              {detail.status.replace(/_/g, ' ')}
            </StatusBadge>

            <div className="mb-4 flex flex-wrap gap-2">
              {(ACTIONS[detail.status] ?? []).map((a) => (
                <Button
                  key={a.action}
                  size="sm"
                  variant={a.variant}
                  onClick={() => void handleAction(detail.id, a.action)}
                  style={WARNING_ACTIONS.has(a.action) ? { color: 'var(--color-warning)' } : undefined}
                >
                  {a.label}
                </Button>
              ))}
            </div>

            <h3 className="mb-2 text-sm font-medium" style={{ color: 'var(--text-muted)' }}>Plan Lines ({detail.lines.length})</h3>
            {sessionError && <Alert tone="danger" className="mb-2">{sessionError}</Alert>}
            <table className="mb-4 w-full text-left text-sm" style={{ color: 'var(--text-primary)' }}>
              <thead>
                <tr style={{ color: 'var(--text-muted)' }}>
                  <th className="py-1 pr-2 font-medium">Program</th>
                  <th className="py-1 pr-2 font-medium">Date</th>
                  <th className="py-1 pr-2 font-medium">Trainer</th>
                  <th className="py-1 pr-2 font-medium">Venue</th>
                  <th className="py-1 pr-2 font-medium">Participants</th>
                  <th className="py-1 pr-2 font-medium">Est. Cost</th>
                  {SESSION_STATUSES.includes(detail.status) && <th className="py-1 pr-2 font-medium">Session</th>}
                </tr>
              </thead>
              <tbody>
                {detail.lines.map((l) => (
                  <tr key={l.id} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                    <td className="py-1.5 pr-2">{l.trainingProgram.name}</td>
                    <td className="py-1.5 pr-2">{l.plannedDate ? new Date(l.plannedDate).toLocaleDateString() : '—'}</td>
                    <td className="py-1.5 pr-2">{trainers.find((t) => t.id === l.trainerId)?.name ?? '—'}</td>
                    <td className="py-1.5 pr-2">{venues.find((v) => v.id === l.venueId)?.name ?? '—'}</td>
                    <td className="py-1.5 pr-2">{l.participantCount ?? '—'}</td>
                    <td className="py-1.5 pr-2">{l.estimatedCost != null ? Number(l.estimatedCost).toLocaleString() : '—'}</td>
                    {SESSION_STATUSES.includes(detail.status) && (
                      <td className="py-1.5 pr-2">
                        {sessionFor(l) ? (
                          <StatusBadge tone="success">On calendar</StatusBadge>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {!l.plannedDate && (
                              <DateInput value={sessionDates[l.id] ?? ''} onChange={(e) => setSessionDates((d) => ({ ...d, [l.id]: e.target.value }))} className="form-control w-36" />
                            )}
                            <Button size="xs" variant="secondary" disabled={sessionBusy === l.id || (!l.plannedDate && !sessionDates[l.id])} onClick={() => void createSession(l)}>
                              Create session
                            </Button>
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
                {detail.lines.length === 0 && <tr><td colSpan={SESSION_STATUSES.includes(detail.status) ? 7 : 6} className="py-4 text-center" style={{ color: 'var(--text-muted)' }}>No lines yet.</td></tr>}
              </tbody>
            </table>

            {['DRAFT', 'POSTPONED'].includes(detail.status) && (
              <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border-main)' }}>
                <h4 className="mb-2 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>Add Line</h4>
                <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
                  <SearchableSelect
                    value={lineForm.trainingProgramId}
                    options={programs.map((p) => ({ value: p.id, label: p.name }))}
                    onChange={(v) => setLineForm((f) => ({ ...f, trainingProgramId: String(v) }))}
                    placeholder="Program…"
                  />
                  <DateInput value={lineForm.plannedDate} onChange={(e) => setLineForm((f) => ({ ...f, plannedDate: e.target.value }))} className="form-control" />
                  <SearchableSelect
                    value={lineForm.trainerId}
                    options={trainers.map((t) => ({ value: t.id, label: t.name }))}
                    onChange={(v) => setLineForm((f) => ({ ...f, trainerId: String(v) }))}
                    placeholder="Trainer…"
                  />
                  <SearchableSelect
                    value={lineForm.venueId}
                    options={venues.map((v) => ({ value: v.id, label: v.name }))}
                    onChange={(v) => setLineForm((f) => ({ ...f, venueId: String(v) }))}
                    placeholder="Venue…"
                  />
                  <input type="number" step="any" value={lineForm.participantCount} onChange={(e) => setLineForm((f) => ({ ...f, participantCount: e.target.value }))} placeholder="Participants" className="form-control" />
                  <input type="number" step="any" value={lineForm.estimatedCost} onChange={(e) => setLineForm((f) => ({ ...f, estimatedCost: e.target.value }))} placeholder="Est. cost" className="form-control" />
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => void handleAddLine()}
                  disabled={!lineForm.trainingProgramId}
                  className="mt-2"
                >
                  + Add Line
                </Button>
              </div>
            )}
          </>
        )}
      </OverlayModal>
    </div>
  );
}
