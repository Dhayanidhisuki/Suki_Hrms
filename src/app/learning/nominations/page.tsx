'use client';

import { Suspense, useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { saveError, Alert, Button, Checkbox, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, PageHeader, PeriodFilter, PreviewButton, StatusBadge, StatusPillTabs, RowIconButton } from '@/components/ui';
import type { BadgeTone, Column, FieldDef } from '@/components/ui';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { exportCsv } from '@/lib/exportCsv';
import { exportXlsx, xlsxBlob } from '@/lib/exportXlsx';
import { printTable } from '@/lib/printTable';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { usePageSize } from '@/hooks/usePageSize';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { employeeOrgFilters } from '@/hooks/employeeOrgFilters';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useReportPeriod } from '@/hooks/useReportPeriod';
import { usePersistedState } from '@/hooks/usePersistedState';
import type { ReportPeriod } from '@/lib/reportPeriod';
import { empId } from '@/lib/employeeId';
import { useNominationFit } from '@/components/learning/useNominationFit';

interface Nomination {
  id: number;
  trainingScheduleId: number;
  employeeId: number;
  reason: string | null;
  priority: string;
  status: string;
  nominationDate: string;
  createdAt: string;
}

interface Schedule {
  id: number;
  title: string | null;
  scheduledDate: string | null;
  startTime: string | null;
  status: string | null;
  trainingProgram: { id: number; code: string; name: string } | null;
}

/** "Program/title — 21 Nov 2026, 09:30" — how people recognise a session. */
function scheduleLabel(s: Schedule): string {
  const name = s.title?.trim() || s.trainingProgram?.name || 'Training session';
  const day = s.scheduledDate
    ? new Date(`${s.scheduledDate.slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : 'date not set';
  return `${name} — ${day}${s.startTime ? `, ${s.startTime.slice(0, 5)}` : ''}`;
}

/** Sessions that are over or called off can't take new nominations. */
const CLOSED_SCHEDULE = new Set(['COMPLETED', 'CANCELLED']);

interface ApiResponse {
  data: Nomination[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

const fields: FieldDef[] = [
  { name: 'trainingScheduleId', label: 'Training Session', type: 'select', required: true, typeToSearch: true, placeholder: 'Choose a session',
    info: 'The planned training session the people will attend. Only sessions that are not completed or cancelled are listed. Example: Fire Safety — 21 Nov 2026, 09:30.' },
  { name: 'employeeIds', label: 'Employees', type: 'multiselect', required: true, placeholder: 'Choose one or more employees', span: 'full',
    info: 'Pick everyone you want to send to this session. After you choose the session, people with a training need or skill gap for it are listed first, with what they already have under way. One nomination is created for each person, and each goes for approval on its own.' },
  { name: 'reason', label: 'Reason', type: 'select', info: 'Why these people need this training. Example: Skill Gap when they fall short of the level their job needs. Leave empty if none fits.', options: [
    { value: 'TNA', label: 'TNA' },
    { value: 'SKILL_GAP', label: 'Skill Gap' },
    { value: 'MANDATORY', label: 'Mandatory' },
    { value: 'MANAGER', label: 'Manager Recommendation' },
    { value: 'PLAN', label: 'Training Plan' },
    { value: 'PROMOTION', label: 'Promotion' },
    { value: 'NEW_JOINING', label: 'New Joining' },
  ] },
  { name: 'priority', label: 'Priority', type: 'select', options: [
    { value: 'LOW', label: 'Low' },
    { value: 'MEDIUM', label: 'Medium' },
    { value: 'HIGH', label: 'High' },
  ], defaultValue: 'MEDIUM', info: 'How urgent this is. High nominations are looked at first when seats are short.' },
];

const STATUS_TONE: Record<string, BadgeTone> = {
  PENDING: 'warning',
  NOMINATED: 'warning',
  RETURNED: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
};

// Nomination lifecycle. The list is server-paged, so the pills carry no counts
// and the selected status goes to the API as `status`.
const NOMINATION_STATUSES = ['PENDING', 'NOMINATED', 'RETURNED', 'APPROVED', 'REJECTED', 'CANCELLED'];
const NOMINATION_TONES = { cancelled: 'neutral' } as const;
const getNominationStatus = (n: Nomination) => n.status;
// The API accepts `reason` and `programId` (via the nomination's schedule); both go server-side.
const REASON_OPTIONS = (fields.find((f) => f.name === 'reason')?.options ?? []).map((o) => ({ value: String(o.value), label: o.label }));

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
export default function NominationsPage() {
  return (
    <Suspense fallback={null}>
      <NominationsContent />
    </Suspense>
  );
}

function NominationsContent() {
  const searchParams = useSearchParams();
  const [records, setRecords] = useState<Nomination[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const tabs = useStatusTabs<Nomination>([], getNominationStatus, { statuses: NOMINATION_STATUSES, tones: NOMINATION_TONES, initial: 'PENDING', hideCounts: true });
  const statusFilter = tabs.value.toUpperCase();
  const [myTeam, setMyTeam] = useState(false);
  const [reasonFilter, setReasonFilter] = useState('');
  const [programFilter, setProgramFilter] = useState('');
  const [programs, setPrograms] = useState<{ value: string; label: string }[]>([]);
  const [page, setPage] = useState(1);
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  const [refresh, setRefresh] = useState(0);

  const [modalOpen, setModalOpen] = useState(false);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const directory = useEmployeeDirectory();
  // The session chosen in the form: decides who is listed as needing it.
  const [pickedSchedule, setPickedSchedule] = useState<number | null>(null);

  // Period (by nomination date) and Department / Designation / Employee Type.
  // The list is server-paged and the API has no date or org params, so these
  // narrow the page that is loaded.
  const { period, setPeriod, from, to } = useReportPeriod();
  const [allTime, setAllTime] = usePersistedState('allTime', true);
  const inPeriod = useCallback((v: string | null | undefined) => {
    if (allTime) return true;
    const k = dayKey(v);
    return !!k && k >= from && k <= to;
  }, [allTime, from, to]);
  const periodRows = useMemo(() => records.filter((r) => inPeriod(r.nominationDate ?? r.createdAt)), [records, inPeriod]);
  const orgDefs = useMemo<FilterDef<Nomination>[]>(() => employeeOrgFilters<Nomination>(directory, (r) => directory.byId.get(r.employeeId)), [directory]);
  const f = useTableFilters(periodRows, orgDefs);
  const narrowed = !allTime || f.activeCount > 0;
  const shown = f.filtered;

  const scheduleById = useMemo(() => new Map(schedules.map((s) => [s.id, s])), [schedules]);
  const fit = useNominationFit(modalOpen, pickedSchedule != null ? scheduleById.get(pickedSchedule)?.trainingProgram?.id ?? null : null, pickedSchedule);
  const scheduleText = (id: number) => {
    const s = scheduleById.get(id);
    return s ? scheduleLabel(s) : `Session #${id}`;
  };
  const employeeText = (id: number) => {
    const e = directory.byId.get(id);
    return e ? `${e.name} (${empId(e)})` : directory.loading ? '…' : `#${id}`;
  };

  // Pickers: open sessions (plus one pre-chosen from the URL, even if closed) and active employees.
  const formFields: FieldDef[] = useMemo(() => {
    const keep = Number(initialValues.trainingScheduleId) || null;
    const scheduleOptions = schedules
      .filter((s) => !CLOSED_SCHEDULE.has((s.status ?? '').toUpperCase()) || s.id === keep)
      .map((s) => ({ value: s.id, label: scheduleLabel(s) }));
    const fitFor = fit.fitFor;
    const employeeOptions = [...directory.byId.values()]
      .filter((e) => e.isActive)
      .map((e) => {
        const option = { value: e.id, label: `${e.name} (${empId(e)})` };
        if (!fitFor) return { ...option, needsIt: false };
        const f = fitFor(e.id);
        return { ...option, needsIt: f.needsIt, group: f.needsIt ? 'Need this training' : 'Everyone else', hint: f.hint };
      })
      // People who need the session first, then A to Z.
      .sort((a, b) => Number(b.needsIt) - Number(a.needsIt) || a.label.localeCompare(b.label));
    return fields.map((f) => {
      if (f.name === 'trainingScheduleId') return { ...f, options: scheduleOptions };
      if (f.name === 'employeeIds') return { ...f, options: employeeOptions };
      return f;
    });
  }, [schedules, directory.byId, initialValues.trainingScheduleId, fit.fitFor]);

  useEffect(() => {
    fetch('/api/training-schedules?limit=500')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data?: Schedule[] }) => setSchedules(Array.isArray(j.data) ? j.data : []))
      .catch(() => setSchedules([]));
  }, []);

  // Opened from a session (?scheduleId=…): start the form with that session chosen.
  // Done while rendering (not in an effect) so the form opens on the first paint.
  const presetSchedule = Number(searchParams.get('scheduleId')) || null;
  const [handledPreset, setHandledPreset] = useState<number | null>(null);
  if (presetSchedule && presetSchedule !== handledPreset) {
    setHandledPreset(presetSchedule);
    setInitialValues({ priority: 'MEDIUM', status: 'PENDING', trainingScheduleId: presetSchedule });
    setPickedSchedule(presetSchedule);
    setModalOpen(true);
  }

  useEffect(() => {
    fetch('/api/training-programs')
      .then((r) => (r.ok ? r.json() : []))
      .then((list: { id: number; name: string }[]) => setPrograms(Array.isArray(list) ? list.map((p) => ({ value: String(p.id), label: p.name })) : []))
      .catch(() => setPrograms([]));
  }, []);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        // A period / employee filter needs every row, not one server page: load up to 1000 and page here.
        const params = new URLSearchParams({ page: String(narrowed ? 1 : page), limit: String(narrowed ? 1000 : pager.limit), ...(statusFilter ? { status: statusFilter } : {}), ...(myTeam ? { myTeam: '1' } : {}), ...(reasonFilter ? { reason: reasonFilter } : {}), ...(programFilter ? { programId: programFilter } : {}) });
        const res = await fetch(`/api/training-nominations?${params}`);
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
  }, [page, pager.limit, statusFilter, myTeam, reasonFilter, programFilter, refresh, narrowed]);

  const handleAdd = () => {
    setInitialValues({ priority: 'MEDIUM', status: 'PENDING' });
    setPickedSchedule(null);
    setModalOpen(true);
  };

  // One nomination per chosen employee — the API takes a single employee per call.
  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const { employeeIds, ...rest } = values as Record<string, unknown>;
    const ids = (Array.isArray(employeeIds) ? employeeIds : [employeeIds]).map(Number).filter((n) => n > 0);
    const failed: string[] = [];
    let lastError: Error | null = null;
    for (const employeeId of ids) {
      const payload = { ...rest, employeeId, reason: rest.reason || null };
      const res = await fetch('/api/training-nominations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) {
        lastError = saveError(await res.json().catch(() => null), 'Save failed');
        failed.push(`${employeeText(employeeId)}: ${lastError.message}`);
      }
    }
    if (failed.length < ids.length) setRefresh((n) => n + 1);
    if (failed.length === 1 && ids.length === 1 && lastError) throw lastError;
    if (failed.length) {
      throw new Error(`${ids.length - failed.length} of ${ids.length} saved. Not saved — ${failed.join('; ')}`);
    }
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/training-nominations/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      setError(err.error ?? 'Cancel failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const handleApprove = async (id: number, action: 'APPROVE' | 'REJECT' | 'RETURN' | 'RESUBMIT') => {
    const res = await fetch(`/api/training-nominations/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
    if (!res.ok) {
      const err = await res.json();
      setError(err.error ?? 'Action failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const columns: Column<Nomination>[] = [
    { key: 'trainingScheduleId', label: 'Session', sortable: true, render: (row) => scheduleText(row.trainingScheduleId), sortValue: (row) => scheduleText(row.trainingScheduleId) },
    { key: 'employeeId', label: 'Employee', sortable: true, render: (row) => <span className="font-medium">{employeeText(row.employeeId)}</span>, sortValue: (row) => employeeText(row.employeeId) },
    { key: 'reason', label: 'Reason', render: (row) => row.reason ?? '—' },
    { key: 'priority', label: 'Priority' },
    {
      key: 'status',
      label: 'Status',
      render: (row) => (
        <StatusBadge tone={STATUS_TONE[row.status] ?? 'neutral'}>{row.status}</StatusBadge>
      ),
    },
    {
      key: 'actions',
      label: 'Approve',
      render: (row) =>
        row.status === 'PENDING' || row.status === 'NOMINATED' ? (
          <div className="flex gap-1">
            <RowIconButton kind="approve" onClick={() => handleApprove(row.id, 'APPROVE')} />
            <Button size="xs" variant="secondary" onClick={() => handleApprove(row.id, 'RETURN')}>Return</Button>
            <RowIconButton kind="reject" onClick={() => handleApprove(row.id, 'REJECT')} />
          </div>
        ) : row.status === 'RETURNED' ? (
          <Button size="xs" variant="primary" onClick={() => handleApprove(row.id, 'RESUBMIT')}>Resubmit</Button>
        ) : '—',
    },
  ];

  const pending = shown.filter((r) => r.status === 'PENDING' || r.status === 'NOMINATED').length;
  const approved = shown.filter((r) => r.status === 'APPROVED').length;
  const rejected = shown.filter((r) => r.status === 'REJECTED').length;
  const scopeNote = narrowed ? 'Matching the filters' : 'Shown on this page';

  const exportRows = () => shown.map((r) => ({
    Id: r.id, Session: scheduleText(r.trainingScheduleId), Employee: employeeText(r.employeeId), Reason: r.reason ?? '',
    Priority: r.priority, Status: r.status, Date: r.nominationDate?.slice(0, 10) ?? '',
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Learning"
        title="Training Nominations"
        description="Nominate employees for scheduled trainings and route each nomination through approval."
        actions={
          <>
            <PreviewButton
              source={async () => xlsxBlob(exportRows(), 'Nominations')} disabled={!shown.length}
              title="Training Nominations"
              fileName="nominations.xlsx"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => exportCsv('nominations.csv', exportRows())}
            >
              Export CSV
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => exportXlsx('nominations.xlsx', exportRows(), 'Nominations')}
            >
              Export Excel
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => printTable('Training Nominations', [
              { label: 'ID', value: (r: { id: number }) => r.id },
              { label: 'Session', value: (r: { trainingScheduleId: number }) => scheduleText(r.trainingScheduleId) },
              { label: 'Employee', value: (r: { employeeId: number }) => employeeText(r.employeeId) },
              { label: 'Reason', value: (r: { reason: string | null }) => r.reason },
              { label: 'Priority', value: (r: { priority: string }) => r.priority },
              { label: 'Status', value: (r: { status: string }) => r.status },
              { label: 'Date', value: (r: { nominationDate: string | null }) => r.nominationDate?.slice(0, 10) },
            ], shown)}
              title="Print or save as PDF via the browser print dialog"
            >
              Print / PDF
            </Button>
            <Button variant="primary" size="sm" onClick={handleAdd}>
              + Nominate Employee
            </Button>
          </>
        }
      />

      <KPIGrid columns={4}>
        <KPICard label="Total Nominations" value={pagination.total} tone="info" subtitle={narrowed ? `${shown.length} match the period / filters` : undefined} />
        <KPICard label="Pending Approval" value={pending} tone="warning" subtitle={scopeNote} />
        <KPICard label="Approved" value={approved} tone="success" subtitle={scopeNote} />
        <KPICard label="Rejected" value={rejected} tone="danger" subtitle={scopeNote} />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <StatusPillTabs items={tabs.items} value={tabs.value} onChange={(v) => { tabs.setValue(v); setPage(1); }} className="" />
        <PeriodControl basis="Nominated" allTime={allTime} setAllTime={setAllTime} period={period} setPeriod={setPeriod} />
      </div>
      <DataTable
        variant="card"
        columns={columns}
        data={shown}
        pagination={narrowed ? undefined : pagination}
        loading={loading}
        onPageChange={setPage}
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}
        onDelete={(row) => setDeleteId(row.id)}
        emptyMessage={narrowed && records.length > 0 ? 'No nominations match the period or filters.' : tabs.value ? `No ${tabs.items.find((i) => i.value === tabs.value)?.label.toLowerCase() ?? ''} nominations` : 'No nominations found'}
        filters={
          <>
            <div className="w-52">
              <SearchableSelect
                value={programFilter}
                options={[{ value: '', label: 'All Programs' }, ...programs]}
                onChange={(v) => { setProgramFilter(String(v)); setPage(1); }}
                placeholder="All Programs"
              />
            </div>
            <div className="w-44">
              <SearchableSelect
                value={reasonFilter}
                options={[{ value: '', label: 'All Reasons' }, ...REASON_OPTIONS]}
                onChange={(v) => { setReasonFilter(String(v)); setPage(1); }}
                placeholder="All Reasons"
              />
            </div>
            {f.controls}
            <Checkbox
              checked={myTeam}
              onChange={(c) => { setMyTeam(c); setPage(1); }}
              label="My Team"
            />
          </>
        }
      />

      <FormModal
        title="Nominate Employee"
        fields={formFields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel="Create"
        onFieldChange={(name, value) => { if (name === 'trainingScheduleId') setPickedSchedule(Number(value) || null); }}
      />

      <ConfirmDialog
        title="Cancel Nomination"
        message="Are you sure you want to cancel this nomination?"
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
