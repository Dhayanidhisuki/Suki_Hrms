/**
 * Interviews > Schedule — schedule, reschedule or cancel an interview.
 *
 * The level comes from the candidate's Interview Process and brings its type and
 * the eligible panel. Mode is the user's choice (the type only pre-selects it) and
 * decides what is asked for: Online a meeting link, In-person a Unit plus an optional
 * spot, Phone nothing. The server applies the same rules and snapshots the scorecard.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Ban, CalendarClock, CheckCircle2, ClipboardCheck, Circle, Lock, Plus } from 'lucide-react';
import { Button, DataTable, OverlayModal, RowAction, SearchableSelect, StatusBadge, StatusFilterTabs, useConfirm, useToast, statusTone, type Column } from '@/components/ui';
import DateInput from '@/components/ui/DateInput';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { usePageSize } from '@/hooks/usePageSize';
import { empId } from '@/lib/employeeId';
import { hintStyle, inputClass, inputStyle, labelClass, labelStyle, localDate } from './formStyles';
import { useCandidateIdParam, useCandidateOptions } from './useCandidateOptions';
import CandidateChooser from './CandidateChooser';
import { useRecruitmentAccess } from './useRecruitmentAccess';

interface InterviewerOption { id: number; firstName: string; lastName: string; employeeCode: string; oldEmployeeCode: string | null }

/** One row of /interview-schedules/options — a level the candidate can (or cannot yet) be put through. */
interface LevelChoice {
  interviewLevelId: number;
  levelName: string;
  levelCode: string;
  mandatory: boolean;
  interviewTypeId: number;
  typeName: string | null;
  defaultMode: Mode;
  state: 'available' | 'passed' | 'open' | 'blocked' | 'failed' | 'exhausted';
  reason: string | null;
  interviewers: { restricted: boolean; items: { id: number; label: string }[] };
}

type Mode = 'Online' | 'In-person' | 'Phone';

interface ScheduleRow {
  id: number;
  scheduledDate: string;
  startTime: string;
  endTime: string | null;
  mode: string;
  locationOrLink: string | null;
  unitId: number | null;
  meetingSpot: string | null;
  status: string;
  candidate: { id: number; applicationNo: string; firstName: string; lastName: string; mobile: string };
  interviewLevel: { id: number; levelName: string };
  interviewType: { id: number; typeName: string };
  interviewer: { id: number; firstName: string; lastName: string };
  evaluationSummary: { result: string; weightedScore: number; recommendation: string } | null;
}

// InterviewSchedule.status (the [id] PATCH accepts exactly these).
const SCHEDULE_STATUSES = ['Pending', 'Scheduled', 'Completed', 'Cancelled'];
const SCHEDULE_TONES = { Pending: 'warning', Scheduled: 'default', Completed: 'success', Cancelled: 'danger' } as const;
const getScheduleStatus = (r: ScheduleRow) => r.status;

/** The next half hour from now, as HH:MM, and whether that rolls into tomorrow. */
function nextHalfHour(now = new Date()): { time: string; date: string } {
  const d = new Date(now);
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return { time: `${pad(d.getHours())}:${pad(d.getMinutes())}`, date: localDate(d) };
}

const blankForm = (candidateId = '') => {
  const start = nextHalfHour();
  return {
    candidateId, interviewLevelId: '', interviewTypeId: '', interviewerId: '',
    scheduledDate: start.date, startTime: start.time, endTime: '',
    mode: 'Online' as Mode, meetingLink: '', unitId: '', meetingSpot: '',
  };
};

export default function SchedulingTab() {
  const toast = useToast();
  const { confirm } = useConfirm();
  const { can } = useRecruitmentAccess();
  const [schedules, setSchedules] = useState<ScheduleRow[]>([]);
  // Server-paged + server-filtered (`status` param), so the pills carry no counts.
  const tabs = useStatusTabs(schedules, getScheduleStatus, { statuses: SCHEDULE_STATUSES, tones: SCHEDULE_TONES, includeUnknown: false, hideCounts: true });
  // The hook lower-cases its value; the API matches the stored casing.
  const statusFilter = SCHEDULE_STATUSES.find((s) => s.toLowerCase() === tabs.value) ?? '';
  const [loading, setLoading] = useState(true);
  const [interviewerFilter, setInterviewerFilter] = useState('');
  const [page, setPage] = useState(1);
  const pager = usePageSize(20, 'scheduling');
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });

  // Hand-off from the pipeline grid: ?candidateId= narrows the list to that
  // candidate and opens the schedule form with them preselected.
  const preselect = useCandidateIdParam();
  const { candidates } = useCandidateOptions(preselect, 200);
  const [candidateFilter, setCandidateFilter] = useState(preselect);
  const [interviewers, setInterviewers] = useState<InterviewerOption[]>([]);
  const [units, setUnits] = useState<{ id: number; name: string }[]>([]);

  const [formOpen, setFormOpen] = useState(false);
  // After mount: a dialog open on the first render would not match the server's HTML.
  useEffect(() => { if (preselect) setFormOpen(true); }, [preselect]);
  const [form, setForm] = useState(() => blankForm(preselect));
  // Set when the dialog is moving an existing interview rather than creating one.
  const [rescheduling, setRescheduling] = useState<ScheduleRow | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Levels this candidate can take next (level gating) with each level's type + eligible panel.
  const [choices, setChoices] = useState<LevelChoice[] | null>(null);
  const [processName, setProcessName] = useState<string | null>(null);
  const [candidateMobile, setCandidateMobile] = useState<string | null>(null);

  useEffect(() => {
    if (!form.candidateId || rescheduling) { setChoices(null); setProcessName(null); return; }
    let alive = true;
    fetch(`/api/recruitment/interview-schedules/options?candidateId=${form.candidateId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!alive) return;
        const list: LevelChoice[] | null = j?.levels ?? null;
        setChoices(list);
        setProcessName(j?.process?.processName ?? null);
        setCandidateMobile(j?.candidate?.mobile ?? null);
        // Only one level is open: pick it, so the common case takes one click less.
        const open = list?.filter((c) => c.state === 'available') ?? [];
        if (open.length >= 1) {
          const first = open[0];
          setForm((f) => (f.interviewLevelId ? f : { ...f, interviewLevelId: String(first.interviewLevelId), interviewTypeId: String(first.interviewTypeId), mode: first.defaultMode }));
        }
      })
      .catch(() => { if (alive) setChoices(null); });
    return () => { alive = false; };
  }, [form.candidateId, rescheduling]);

  const fetchSchedules = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(pager.limit) });
      if (statusFilter) params.set('status', statusFilter);
      if (interviewerFilter) params.set('interviewerId', interviewerFilter);
      if (candidateFilter) params.set('candidateId', candidateFilter);
      const res = await fetch(`/api/recruitment/interview-schedules?${params}`);
      const json = await res.json();
      setSchedules(json.data ?? []);
      setPagination(json.pagination ?? { page: 1, limit: pager.limit, total: 0, totalPages: 0 });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not load interviews');
    } finally {
      setLoading(false);
    }
  }, [page, pager.limit, statusFilter, interviewerFilter, candidateFilter, toast]);

  useEffect(() => { void fetchSchedules(); }, [fetchSchedules]);

  useEffect(() => {
    void Promise.all([
      fetch('/api/employees?limit=500').then((r) => r.json()),
      fetch('/api/org-options?table=Unit').then((r) => r.json()),
    ]).then(([emps, unitList]) => {
      setInterviewers(emps?.data ?? []);
      setUnits(Array.isArray(unitList) ? unitList : []);
    });
  }, []);

  const filteredCandidate = candidateFilter ? candidates.find((c) => String(c.id) === candidateFilter) : undefined;
  const allInterviewerOptions = useMemo(() => interviewers.map((e) => ({ label: `${empId(e)} — ${e.firstName} ${e.lastName}`, value: e.id })), [interviewers]);
  const selectedChoice = choices?.find((c) => String(c.interviewLevelId) === form.interviewLevelId);
  const levelOptions = (choices ?? []).filter((c) => c.state === 'available').map((c) => ({ label: `${c.levelName}${c.mandatory ? '' : ' (optional)'}`, value: c.interviewLevelId }));
  // Panel master → only eligible interviewers for the chosen level (all staff when no panel is configured).
  const formInterviewerOptions = selectedChoice?.interviewers.restricted
    ? selectedChoice.interviewers.items.map((i) => ({ label: i.label, value: i.id }))
    : allInterviewerOptions;
  const unitOptions = units.map((u) => ({ label: u.name, value: u.id }));
  // Every mandatory level done and only optional ones left: the candidate may skip ahead.
  const canSkipToDocuments = Boolean(choices && choices.length > 0 && choices.every((c) => !c.mandatory || c.state === 'passed') && choices.some((c) => c.state === 'available'));
  const allPassed = Boolean(choices && choices.length > 0 && choices.every((c) => c.state === 'passed'));

  const openNew = (candidateId = '') => {
    setRescheduling(null);
    setChoices(null);
    setForm(blankForm(candidateId));
    setFormOpen(true);
  };

  const openReschedule = (row: ScheduleRow) => {
    setRescheduling(row);
    setCandidateMobile(row.candidate.mobile);
    const start = nextHalfHour();
    const day = row.scheduledDate.slice(0, 10);
    setForm({
      candidateId: String(row.candidate.id),
      interviewLevelId: String(row.interviewLevel.id),
      interviewTypeId: String(row.interviewType.id),
      interviewerId: String(row.interviewer.id),
      scheduledDate: day < localDate() ? start.date : day,
      startTime: day < localDate() ? start.time : row.startTime,
      endTime: day < localDate() ? '' : row.endTime ?? '',
      mode: (row.mode as Mode) ?? 'Online',
      meetingLink: row.mode === 'Online' ? row.locationOrLink ?? '' : '',
      unitId: row.unitId ? String(row.unitId) : '',
      meetingSpot: row.meetingSpot ?? '',
    });
    setFormOpen(true);
  };

  const closeForm = () => { setFormOpen(false); setRescheduling(null); };

  const pickLevel = (levelId: string) => {
    const c = choices?.find((x) => String(x.interviewLevelId) === levelId);
    setForm((f) => ({ ...f, interviewLevelId: levelId, interviewTypeId: c ? String(c.interviewTypeId) : '', interviewerId: '', mode: c?.defaultMode ?? f.mode }));
  };

  const problem = (): string | null => {
    if (!rescheduling) {
      if (!form.candidateId) return 'Choose a candidate';
      if (!form.interviewLevelId) return 'Choose the interview level';
      if (!form.interviewerId) return 'Choose the interviewer';
    }
    if (!form.scheduledDate || !form.startTime) return 'Date and start time are required';
    if (form.scheduledDate < localDate()) return 'The interview date cannot be in the past';
    if (form.endTime && form.endTime <= form.startTime) return 'End time must be after the start time';
    if (form.mode === 'Online' && !form.meetingLink.trim()) return 'Enter the meeting link';
    if (form.mode === 'In-person' && !form.unitId) return 'Choose the Unit';
    return null;
  };

  const submit = async () => {
    const p = problem();
    if (p) { toast.error(p); return; }
    setSubmitting(true);
    try {
      const place = {
        mode: form.mode,
        locationOrLink: form.mode === 'Online' ? form.meetingLink.trim() : null,
        unitId: form.mode === 'In-person' ? Number(form.unitId) : null,
        meetingSpot: form.mode === 'In-person' ? form.meetingSpot.trim() || null : null,
      };
      const when = { scheduledDate: form.scheduledDate, startTime: form.startTime, endTime: form.endTime || null };
      const res = rescheduling
        ? await fetch(`/api/recruitment/interview-schedules/${rescheduling.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...when, ...place }),
          })
        : await fetch('/api/recruitment/interview-schedules', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              candidateId: Number(form.candidateId),
              interviewLevelId: Number(form.interviewLevelId),
              interviewTypeId: Number(form.interviewTypeId),
              interviewerId: Number(form.interviewerId),
              ...when,
              ...place,
            }),
          });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not schedule the interview');
      toast.success(rescheduling ? 'Interview rescheduled' : 'Interview scheduled');
      closeForm();
      void fetchSchedules();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not schedule the interview');
    } finally {
      setSubmitting(false);
    }
  };

  const cancelInterview = async (row: ScheduleRow) => {
    const ok = await confirm({
      title: 'Cancel this interview?',
      message: `${row.interviewLevel.levelName} for ${row.candidate.firstName} ${row.candidate.lastName}. The candidate then needs this level scheduled again.`,
      confirmLabel: 'Cancel Interview',
      tone: 'danger',
    });
    if (!ok) return;
    const res = await fetch(`/api/recruitment/interview-schedules/${row.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Cancelled' }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(json.error ?? 'Could not cancel'); return; }
    toast.success('Interview cancelled');
    void fetchSchedules();
  };

  const skipToDocuments = async () => {
    const res = await fetch(`/api/recruitment/candidates/${form.candidateId}/skip-optional`, { method: 'POST' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(json.error ?? 'Could not move on'); return; }
    toast.success('Moved to document verification');
    closeForm();
    void fetchSchedules();
  };

  const columns: Column<ScheduleRow>[] = [
    {
      key: 'candidate',
      label: 'Candidate',
      render: (r) => (
        <div>
          <p className="font-medium" style={{ color: 'var(--text-primary)' }}>{r.candidate.firstName} {r.candidate.lastName}</p>
          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{r.candidate.applicationNo}</p>
        </div>
      ),
    },
    {
      key: 'interviewLevel',
      label: 'Level',
      render: (r) => (
        <div>
          <p style={{ color: 'var(--text-primary)' }}>{r.interviewLevel?.levelName ?? '—'}</p>
          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{r.interviewType?.typeName ?? ''}</p>
        </div>
      ),
    },
    { key: 'interviewer', label: 'Interviewer', render: (r) => (r.interviewer ? `${r.interviewer.firstName} ${r.interviewer.lastName}` : '—') },
    {
      key: 'scheduledDate',
      label: 'When',
      render: (r) => (
        <div className="whitespace-nowrap">
          <p style={{ color: 'var(--text-primary)' }}>{new Date(r.scheduledDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })}</p>
          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{r.startTime}{r.endTime ? ` – ${r.endTime}` : ''}</p>
        </div>
      ),
    },
    {
      key: 'mode',
      label: 'Where',
      render: (r) => (
        <div className="max-w-[220px]">
          <p style={{ color: 'var(--text-primary)' }}>{r.mode}</p>
          {r.locationOrLink && <p className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }} title={r.locationOrLink}>{r.locationOrLink}</p>}
        </div>
      ),
    },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge tone={statusTone(r.status)} dot>{r.status}</StatusBadge> },
    {
      key: 'result',
      label: 'Result',
      render: (r) => (r.evaluationSummary ? `${r.evaluationSummary.result} (${Number(r.evaluationSummary.weightedScore).toFixed(1)}%)` : '—'),
    },
  ];

  const live = (r: ScheduleRow) => r.status === 'Pending' || r.status === 'Scheduled';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <StatusFilterTabs tabs={{ ...tabs, setValue: (v) => { tabs.setValue(v); setPage(1); } }} className="mb-0" />
        {can.work && <Button variant="primary" leftIcon={<Plus size={15} />} onClick={() => openNew(candidateFilter)}>Schedule Interview</Button>}
      </div>

      {candidateFilter && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}>
          <span>
            Showing interviews for{' '}
            <strong>{filteredCandidate ? `${filteredCandidate.applicationNo} — ${filteredCandidate.firstName} ${filteredCandidate.lastName}` : `candidate #${candidateFilter}`}</strong>
          </span>
          <button type="button" onClick={() => { setCandidateFilter(''); setPage(1); }} className="text-xs font-medium hover:underline" style={{ color: 'var(--primary)' }}>Show all</button>
        </div>
      )}

      <DataTable
        columns={columns}
        data={schedules}
        pagination={pagination}
        loading={loading}
        onPageChange={setPage}
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}
        emptyMessage={candidateFilter ? 'No interviews for this candidate yet. Use Schedule Interview.' : statusFilter ? `No ${statusFilter.toLowerCase()} interviews.` : 'No interviews yet.'}
        filters={
          <div className="min-w-[240px]">
            <SearchableSelect
              value={interviewerFilter}
              options={[{ value: '', label: 'All Interviewers' }, ...allInterviewerOptions.map((o) => ({ ...o, value: String(o.value) }))]}
              onChange={(v) => { setInterviewerFilter(String(v)); setPage(1); }}
              placeholder="All Interviewers"
            />
          </div>
        }
        renderRowActions={(r) => (
          <div className="flex items-center gap-1.5">
            {live(r) && (
              <Link href={`/recruitment/interviews?tab=evaluation&scheduleId=${r.id}&candidateId=${r.candidate.id}`} className="rounded-md p-1 hover:bg-[var(--bg-hover)]" title="Evaluate" aria-label="Evaluate" style={{ color: 'var(--text-secondary)' }}>
                <ClipboardCheck size={15} />
              </Link>
            )}
            {can.work && live(r) && <RowAction label="Reschedule" onClick={() => openReschedule(r)}><CalendarClock size={15} /></RowAction>}
            {can.work && live(r) && <RowAction label="Cancel interview" tone="danger" onClick={() => void cancelInterview(r)}><Ban size={15} /></RowAction>}
          </div>
        )}
      />

      <OverlayModal
        open={formOpen}
        title={rescheduling ? 'Reschedule Interview' : 'Schedule Interview'}
        subtitle={rescheduling ? `${rescheduling.candidate.firstName} ${rescheduling.candidate.lastName} · ${rescheduling.interviewLevel.levelName}` : undefined}
        onClose={closeForm}
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={closeForm}>Cancel</Button>
            <Button variant="primary" onClick={() => void submit()} loading={submitting} disabled={!rescheduling && Boolean(choices) && levelOptions.length === 0}>{rescheduling ? 'Save' : 'Schedule'}</Button>
          </div>
        }
      >
        <div className="space-y-4">
          {!rescheduling && (
            <>
              <div>
                <label className={labelClass} style={labelStyle}>Candidate *</label>
                <CandidateChooser value={form.candidateId} onChange={(id) => { setChoices(null); setForm({ ...blankForm(id) }); }} />
                {processName && <p className="mt-1 text-xs" style={hintStyle}>Interview process: {processName}</p>}
              </div>

              {choices && choices.length > 0 && <LevelProgress choices={choices} />}

              {choices && levelOptions.length === 0 && (
                <p className="text-xs" style={{ color: 'var(--color-warning)' }}>
                  {allPassed ? 'Every interview level is passed. The next step is document verification.' : 'No interview level is open for this candidate right now.'}
                </p>
              )}

              {form.candidateId && levelOptions.length > 0 && (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className={labelClass} style={labelStyle}>Interview Level *</label>
                      <SearchableSelect value={form.interviewLevelId} options={levelOptions} onChange={(v) => pickLevel(String(v))} placeholder="Select level" />
                    </div>
                    <div>
                      <label className={labelClass} style={labelStyle}>Interview Type</label>
                      <input className={inputClass} style={{ ...inputStyle, opacity: 0.75 }} value={selectedChoice?.typeName ?? ''} placeholder="Comes from the level" disabled readOnly />
                    </div>
                  </div>
                  {canSkipToDocuments && (
                    <p className="text-xs" style={hintStyle}>
                      This level is optional.{' '}
                      <button type="button" onClick={() => void skipToDocuments()} className="font-medium underline" style={{ color: 'var(--primary)' }}>Skip it and move to document verification</button>
                    </p>
                  )}
                  <div>
                    <label className={labelClass} style={labelStyle}>Interviewer *</label>
                    <SearchableSelect value={form.interviewerId} options={formInterviewerOptions} onChange={(v) => setForm({ ...form, interviewerId: String(v) })} placeholder="Select interviewer" />
                    {selectedChoice?.interviewers.restricted && <p className="mt-1 text-xs" style={hintStyle}>Showing only interviewers on the panel for this level.</p>}
                  </div>
                </>
              )}
            </>
          )}

          {(rescheduling || (form.candidateId && levelOptions.length > 0)) && (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className={labelClass} style={labelStyle}>Date *</label>
                  <DateInput className={inputClass} style={inputStyle} value={form.scheduledDate} onChange={(e) => setForm({ ...form, scheduledDate: e.target.value })} />
                </div>
                <div>
                  <label className={labelClass} style={labelStyle} htmlFor="sch-start">Start *</label>
                  <input id="sch-start" type="time" className={inputClass} style={inputStyle} value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} />
                </div>
                <div>
                  <label className={labelClass} style={labelStyle} htmlFor="sch-end">End</label>
                  <input id="sch-end" type="time" className={inputClass} style={inputStyle} value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} />
                </div>
              </div>

              <div>
                <label className={labelClass} style={labelStyle} htmlFor="sch-mode">Mode *</label>
                <select id="sch-mode" className={inputClass} style={inputStyle} value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value as Mode })}>
                  <option value="Online">Online</option>
                  <option value="In-person">In-person</option>
                  <option value="Phone">Phone</option>
                </select>
              </div>

              {form.mode === 'Online' && (
                <div>
                  <label className={labelClass} style={labelStyle} htmlFor="sch-link">Meeting Link *</label>
                  <input id="sch-link" className={inputClass} style={inputStyle} value={form.meetingLink} onChange={(e) => setForm({ ...form, meetingLink: e.target.value })} placeholder="https://..." />
                </div>
              )}

              {form.mode === 'In-person' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className={labelClass} style={labelStyle}>Location *</label>
                    <SearchableSelect value={form.unitId} options={unitOptions} onChange={(v) => setForm({ ...form, unitId: String(v) })} placeholder="Select unit" />
                  </div>
                  <div>
                    <label className={labelClass} style={labelStyle} htmlFor="sch-spot">Where in the Company</label>
                    <input id="sch-spot" className={inputClass} style={inputStyle} maxLength={100} value={form.meetingSpot} onChange={(e) => setForm({ ...form, meetingSpot: e.target.value })} placeholder="e.g. Cabin 1 (optional)" />
                  </div>
                </div>
              )}

              {form.mode === 'Phone' && (
                <p className="text-xs" style={hintStyle}>The interviewer calls the candidate{candidateMobile ? ` on ${candidateMobile}` : ''}. No location or link is needed.</p>
              )}
            </>
          )}
        </div>
      </OverlayModal>
    </div>
  );
}

/** Which levels are done, which is next, and which are locked, in one compact row. */
function LevelProgress({ choices }: { choices: LevelChoice[] }) {
  const firstOpen = choices.find((c) => c.state === 'available');
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="Interview levels">
      {choices.map((c) => {
        const passed = c.state === 'passed';
        const next = c === firstOpen;
        const color = passed ? 'var(--color-success)' : next ? 'var(--primary)' : 'var(--text-muted)';
        const Icon = passed ? CheckCircle2 : next ? Circle : Lock;
        return (
          <span
            key={c.interviewLevelId}
            title={c.reason ?? (passed ? 'Passed' : next ? 'Next' : undefined)}
            className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
            style={{ borderColor: next ? 'var(--primary)' : 'var(--border-main)', color }}
          >
            <Icon size={12} />
            {c.levelName}
          </span>
        );
      })}
    </div>
  );
}
