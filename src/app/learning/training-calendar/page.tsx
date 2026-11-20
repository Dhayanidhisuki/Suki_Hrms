'use client';

import { useState, useEffect } from 'react';
import { saveError, Alert, Button, Checkbox, DataTable, EmptyState, FormModal, KPICard, KPIGrid, OverlayModal, PageHeader, SearchableSelect, Spinner, StatusBadge, StatusPillTabs, Tabs, toneColors, useConfirm } from '@/components/ui';
import type { BadgeTone, Column, FieldDef } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { usePageSize } from '@/hooks/usePageSize';
import DateInput from '@/components/ui/DateInput';

interface TrainingSchedule {
  id: number;
  title: string | null;
  scheduledDate: string | null;
  startTime: string | null;
  endTime: string | null;
  method: string | null;
  maxParticipants: number | null;
  status: string;
  checklistId: number | null;
  mentorId: number | null;
  mentorRole: string | null;
  mentorStartDate: string | null;
  mentorEndDate: string | null;
  mentorOutcome: string | null;
  resourceIds: string | null;
  trainingProgram: { id: number; name: string };
}

interface TrainingProgram { id: number; name: string; }
interface Trainer { id: number; name: string; }
interface Venue { id: number; name: string; }
interface Mentor { id: number; name: string; }
interface TrainingResource { id: number; name: string; resourceType: string | null; quantity: number; status: string }
interface ChecklistTemplate { id: number; name: string; }
interface ChecklistItem { itemId: number; label: string; isMandatory: boolean; auto: boolean; done: boolean; checkedAt: string | null; }
interface ChecklistData { scheduleId: number; checklistId: number | null; checklistName: string | null; items: ChecklistItem[]; completedCount?: number; mandatoryPending?: number; }
interface CostItem { id: number; head: string; amount: number; description: string | null; }
const COST_HEADS = ['TRAINER_FEE', 'VENUE', 'TRAVEL', 'ACCOMMODATION', 'MATERIAL', 'CERTIFICATION', 'SOFTWARE', 'FOOD', 'EMPLOYEE_TRAVEL', 'OTHER'];

// §22/§28: trainer/HR marks attendance per nominee.
interface AttRow { employeeId: number; name: string; status: string; attendedDuration: string; remarks: string; }
const ATT_STATUSES = ['PRESENT', 'ABSENT', 'EXCUSED', 'LATE'];

interface ApiResponse {
  data: TrainingSchedule[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

// COMPLETED is not offered here: a session is completed only through "Close
// session", which checks attendance/assessment/feedback and writes training
// history and certificates. A plain status edit would skip all of that.
const statuses = ['PENDING', 'SCHEDULED', 'IN_PROGRESS', 'CANCELLED'];
// List-view status pills (server-paged, so no counts; `status` goes to the API).
// Wider than the form's `statuses`: sessions can also be IN_PROGRESS.
const SCHEDULE_STATUSES = ['PENDING', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'];
const SCHEDULE_PILL_TONES = { cancelled: 'neutral' } as const;
const getScheduleStatus = (r: TrainingSchedule) => r.status;
const methods = ['CLASSROOM', 'ONLINE', 'OJT', 'SEMINAR', 'WORKSHOP'];

// Schedule-status → badge tone, shared by the Status column and every calendar view's colour coding.
const SCHEDULE_TONE: Record<string, BadgeTone> = {
  SCHEDULED: 'info',
  COMPLETED: 'success',
  PENDING: 'warning',
  CANCELLED: 'danger',
};

export default function TrainingCalendarPage() {
  const [records, setRecords] = useState<TrainingSchedule[]>([]);
  const [programs, setPrograms] = useState<TrainingProgram[]>([]);
  const [trainers, setTrainers] = useState<Trainer[]>([]);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attNotice, setAttNotice] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [closingId, setClosingId] = useState<number | null>(null);
  const { confirm } = useConfirm();
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const tabs = useStatusTabs<TrainingSchedule>([], getScheduleStatus, { statuses: SCHEDULE_STATUSES, tones: SCHEDULE_PILL_TONES, hideCounts: true });
  const status = tabs.value.toUpperCase();
  const [programFilter, setProgramFilter] = useState('');
  const [trainerFilter, setTrainerFilter] = useState('');
  const [venueFilter, setVenueFilter] = useState('');
  const [methodFilter, setMethodFilter] = useState('');
  const [page, setPage] = useState(1);
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TrainingSchedule | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [checklistTemplates, setChecklistTemplates] = useState<ChecklistTemplate[]>([]);
  const [mentors, setMentors] = useState<Mentor[]>([]);
  const [resources, setResources] = useState<TrainingResource[]>([]);
  const [methodOptions, setMethodOptions] = useState<string[]>([]);
  const [checklistFor, setChecklistFor] = useState<TrainingSchedule | null>(null);
  const [checklistData, setChecklistData] = useState<ChecklistData | null>(null);
  const [checklistLoading, setChecklistLoading] = useState(false);
  const [costsFor, setCostsFor] = useState<TrainingSchedule | null>(null);
  const [costs, setCosts] = useState<CostItem[]>([]);
  const [costsLoading, setCostsLoading] = useState(false);
  const [costForm, setCostForm] = useState({ head: 'TRAINER_FEE', amount: '', description: '' });
  const [attFor, setAttFor] = useState<TrainingSchedule | null>(null);
  const [attRows, setAttRows] = useState<AttRow[]>([]);
  const [attLoading, setAttLoading] = useState(false);
  const [empNames, setEmpNames] = useState<Record<number, string>>({});
  // §16: calendar views — list, month grid, week, day, year (color-coded).
  const [view, setView] = useState<'list' | 'grid' | 'week' | 'day' | 'year'>('list');
  const [gridRecords, setGridRecords] = useState<TrainingSchedule[]>([]);
  const [weekAnchor, setWeekAnchor] = useState(() => new Date().toISOString().slice(0, 10));
  const [dayAnchor, setDayAnchor] = useState(() => new Date().toISOString().slice(0, 10));
  const [yearAnchor, setYearAnchor] = useState(() => new Date().getFullYear());
  // §19: availability browser.
  const [availOpen, setAvailOpen] = useState(false);
  const [availDate, setAvailDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [availData, setAvailData] = useState<{ venues: { id: number; name: string; capacity: number | null; available: boolean; bookings: { id: number; title: string; startTime: string | null; endTime: string | null }[] }[]; resources: { id: number; name: string; resourceType: string | null; quantity: number; status: string; used: number; remaining: number; available: boolean }[] } | null>(null);
  const [availLoading, setAvailLoading] = useState(false);

  const loadAvailability = async (d: string) => {
    setAvailLoading(true);
    try {
      const res = await fetch(`/api/training-schedules/availability?date=${d}`);
      if (res.ok) setAvailData(await res.json());
    } finally {
      setAvailLoading(false);
    }
  };

  useEffect(() => {
    const loadOptions = async () => {
      const [p, t, v, c, e, m, r] = await Promise.all([
        fetch('/api/training-programs'),
        fetch('/api/trainers'),
        fetch('/api/training-venues'),
        fetch('/api/training-checklists'),
        fetch('/api/employees?limit=500'),
        fetch('/api/training-mentors'),
        fetch('/api/training-resources'),
      ]);
      if (p.ok) setPrograms(await p.json());
      if (t.ok) setTrainers(await t.json());
      if (v.ok) setVenues(await v.json());
      if (m.ok) { const j = await m.json(); setMentors(j.data ?? []); }
      if (r.ok) { const j = await r.json(); setResources(j.data ?? []); }
      // §9: method dropdown prefers the TrainingMethod master; legacy values kept.
      try {
        const mj = await fetch('/api/training-methods');
        if (mj.ok) {
          const list = (await mj.json()).data ?? [];
          const names = list.filter((x: { isActive: boolean }) => x.isActive).map((x: { name: string }) => x.name);
          setMethodOptions([...new Set([...methods, ...names])]);
        }
      } catch { /* master unavailable — fall back to static list */ }
      if (c.ok) {
        const j = await c.json();
        setChecklistTemplates(j.data ?? []);
      }
      if (e.ok) {
        const j = await e.json();
        const list = Array.isArray(j) ? j : j.data ?? [];
        const map: Record<number, string> = {};
        for (const emp of list) map[emp.id] = emp.fullName ?? emp.name ?? `#${emp.id}`;
        setEmpNames(map);
      }
    };
    void loadOptions();
  }, []);

  const openChecklist = async (row: TrainingSchedule) => {
    setChecklistFor(row);
    setChecklistLoading(true);
    setChecklistData(null);
    try {
      const res = await fetch(`/api/training-schedules/${row.id}/checklist`);
      if (res.ok) {
        const j = await res.json();
        setChecklistData(j.data);
      }
    } finally {
      setChecklistLoading(false);
    }
  };

  const toggleChecklistItem = async (itemId: number, done: boolean) => {
    if (!checklistFor) return;
    const res = await fetch(`/api/training-schedules/${checklistFor.id}/checklist`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId, done }),
    });
    if (res.ok) await openChecklist(checklistFor);
  };

  const openCosts = async (row: TrainingSchedule) => {
    setCostsFor(row);
    setCostsLoading(true);
    try {
      const res = await fetch(`/api/training-cost-items?scheduleId=${row.id}`);
      if (res.ok) {
        const j = await res.json();
        setCosts(j.data ?? []);
      }
    } finally {
      setCostsLoading(false);
    }
  };

  const addCost = async () => {
    if (!costsFor || !costForm.amount) return;
    const res = await fetch('/api/training-cost-items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trainingScheduleId: costsFor.id,
        head: costForm.head,
        amount: Number(costForm.amount),
        description: costForm.description || null,
      }),
    });
    if (!res.ok) {
      const e = await res.json();
      setError(e.error ?? 'Add cost failed');
      return;
    }
    setCostForm({ head: 'TRAINER_FEE', amount: '', description: '' });
    await openCosts(costsFor);
  };

  const removeCost = async (itemId: number) => {
    const res = await fetch(`/api/training-cost-items/${itemId}`, { method: 'DELETE' });
    if (res.ok && costsFor) await openCosts(costsFor);
  };

  // §22: trainer/HR attendance marking — merge nominations with existing marks.
  const openAttendance = async (row: TrainingSchedule) => {
    setAttFor(row);
    setAttNotice(null);
    setAttLoading(true);
    try {
      const [nRes, aRes] = await Promise.all([
        fetch(`/api/training-nominations?scheduleId=${row.id}&limit=200`),
        fetch(`/api/training-attendance?scheduleId=${row.id}`),
      ]);
      const nJson = nRes.ok ? await nRes.json() : { data: [] };
      const aJson = aRes.ok ? await aRes.json() : { data: [] };
      const marked = new Map<number, { status: string; attendedDuration: number | null; remarks: string | null }>();
      for (const a of aJson.data ?? []) {
        marked.set(a.employeeId, { status: a.status, attendedDuration: a.attendedDuration, remarks: a.remarks });
      }
      const noms = nJson.data ?? nJson.nominations ?? [];
      setAttRows(
        noms
          .filter((n: { status?: string }) => n.status !== 'CANCELLED' && n.status !== 'REJECTED')
          .map((n: { employeeId: number }) => {
            const m = marked.get(n.employeeId);
            return {
              employeeId: n.employeeId,
              name: empNames[n.employeeId] ?? `Employee #${n.employeeId}`,
              status: m?.status ?? 'ABSENT',
              attendedDuration: m?.attendedDuration != null ? String(m.attendedDuration) : '',
              remarks: m?.remarks ?? '',
            };
          }),
      );
    } finally {
      setAttLoading(false);
    }
  };

  // Close a session through the gated endpoint: attendance must exist, and any
  // required assessment / feedback must be in. Writes one TrainingHistory row
  // per attendee and auto-issues certificates when the program requires them.
  const closeSession = async (row: TrainingSchedule, skipConfirm = false) => {
    if (!skipConfirm) {
      const ok = await confirm({
        title: 'Close session',
        message: `Close "${row.title || row.trainingProgram.name}"? This marks it Completed, writes each attendee's training history and issues certificates where required. It cannot be undone.`,
        confirmLabel: 'Close session',
      });
      if (!ok) return false;
    }
    setClosingId(row.id);
    setError(null);
    try {
      const res = await fetch(`/api/training-schedules/${row.id}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? 'Could not close the session');
        return false;
      }
      setNotice(`Session closed — ${json.historyRows ?? 0} training history row(s) written, ${json.certificatesIssued ?? 0} certificate(s) issued.`);
      setRefresh((n) => n + 1);
      return true;
    } finally {
      setClosingId(null);
    }
  };

  const saveAttendance = async (thenClose = false) => {
    if (!attFor || attRows.length === 0) return;
    const res = await fetch('/api/training-attendance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trainingScheduleId: attFor.id,
        rows: attRows.map((r) => ({
          employeeId: r.employeeId,
          status: r.status,
          attendedDuration: r.attendedDuration ? Number(r.attendedDuration) : null,
          remarks: r.remarks || null,
        })),
      }),
    });
    if (!res.ok) {
      setError((await res.json()).error ?? 'Attendance save failed');
      return;
    }
    const session = attFor;
    setAttFor(null);
    setAttRows([]);
    if (thenClose) await closeSession(session);
  };

  // §22: pre-fill attendance rows from HRMS daily attendance for the date.
  const pullHrms = async () => {
    if (!attFor) return;
    const res = await fetch('/api/training-attendance/pull', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trainingScheduleId: attFor.id }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error ?? 'HRMS pull failed');
      return;
    }
    setError(null);
    setAttNotice(`Pulled ${json.pulled} rows from HRMS attendance (${json.skipped} skipped)`);
    await openAttendance(attFor);
  };

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ page: String(page), limit: String(pager.limit) });
        if (month) params.set('month', month);
        if (status) params.set('status', status);
        if (programFilter) params.set('programId', programFilter);
        if (trainerFilter) params.set('trainerId', trainerFilter);
        if (venueFilter) params.set('venueId', venueFilter);
        if (methodFilter) params.set('method', methodFilter);
        const res = await fetch(`/api/training-schedules?${params}`);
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
  }, [page, pager.limit, month, status, programFilter, trainerFilter, venueFilter, methodFilter, refresh]);

  // Non-list views need a wider unpaginated fetch for their range.
  useEffect(() => {
    if (view === 'list') return;
    let mounted = true;
    const load = async () => {
      const params = new URLSearchParams({ page: '1', limit: '500' });
      if (view === 'year') {
        params.set('year', String(yearAnchor));
      } else {
        const anchorMonth = view === 'week' ? weekAnchor.slice(0, 7) : view === 'day' ? dayAnchor.slice(0, 7) : month;
        if (anchorMonth) params.set('month', anchorMonth);
      }
      const res = await fetch(`/api/training-schedules?${params}`);
      if (res.ok && mounted) {
        const j: ApiResponse = await res.json();
        setGridRecords(j.data);
      }
    };
    void load();
    return () => { mounted = false; };
  }, [view, month, refresh, weekAnchor, dayAnchor, yearAnchor]);

  const handleSave = async (values: Record<string, string | number | boolean>) => {
    const payload = {
      ...values,
      status: (values.status as string)?.toUpperCase() ?? 'PENDING',
      trainingProgramId: Number(values.trainingProgramId),
      trainerId: values.trainerId ? Number(values.trainerId) : null,
      coTrainerId: values.coTrainerId ? Number(values.coTrainerId) : null,
      venueId: values.venueId ? Number(values.venueId) : null,
      maxParticipants: values.maxParticipants ? Number(values.maxParticipants) : null,
      targetDepartmentId: values.targetDepartmentId ? Number(values.targetDepartmentId) : null,
      trainingPlanLineId: values.trainingPlanLineId ? Number(values.trainingPlanLineId) : null,
      checklistId: values.checklistId ? Number(values.checklistId) : null,
      mentorId: values.mentorId ? Number(values.mentorId) : null,
      // §19: resourceIds is stored as a JSON array string.
      resourceIds: values.resourceIds
        ? JSON.stringify(String(values.resourceIds).split(',').map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 0))
        : null,
    };

    const url = editing ? `/api/training-schedules/${editing.id}` : '/api/training-schedules';
    const method = editing ? 'PUT' : 'POST';

    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const err = await res.json();
      throw saveError(err, 'Save failed');
    }

    setRefresh((n) => n + 1);
    setModalOpen(false);
    setEditing(null);
  };

  const handleDelete = async (row: TrainingSchedule) => {
    const res = await fetch(`/api/training-schedules/${row.id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      setError(err.error ?? 'Delete failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  // bg/text pair for calendar cells — the same CSS variables StatusBadge uses.
  const statusColor = (s: string) => {
    const t = toneColors(SCHEDULE_TONE[s] ?? 'neutral');
    return { bg: t.bg, text: t.fg };
  };

  const columns: Column<TrainingSchedule>[] = [
    { key: 'scheduledDate', label: 'Date', render: (row) => (row.scheduledDate ? new Date(row.scheduledDate).toLocaleDateString() : '—') },
    { key: 'trainingProgram', label: 'Program', render: (row) => row.trainingProgram.name },
    { key: 'title', label: 'Title', render: (row) => row.title || '—' },
    { key: 'startTime', label: 'Time', render: (row) => [row.startTime, row.endTime].filter(Boolean).join(' - ') || '—' },
    { key: 'method', label: 'Method', render: (row) => row.method || '—' },
    { key: 'maxParticipants', label: 'Max', render: (row) => row.maxParticipants ?? '—' },
    { key: 'status', label: 'Status', render: (row) => (
      <StatusBadge tone={SCHEDULE_TONE[row.status] ?? 'neutral'} dot>{row.status}</StatusBadge>
    ) },
    { key: 'checklistId', label: 'Checklist', render: (row) =>
      row.checklistId ? (
        <Button size="xs" variant="primary" onClick={() => void openChecklist(row)}>
          View
        </Button>
      ) : '—',
    },
    { key: 'id', label: 'Costs', render: (row) => (
      <Button size="xs" variant="secondary" onClick={() => void openCosts(row)}>
        Costs
      </Button>
    ) },
    { key: 'status2', label: 'Attend.', render: (row) => (
      <Button size="xs" variant="success" onClick={() => void openAttendance(row)}>
        Mark
      </Button>
    ) },
    { key: 'close', label: 'Close', render: (row) =>
      row.status === 'COMPLETED' || row.status === 'CANCELLED' ? '—' : (
        <Button size="xs" variant="primary" loading={closingId === row.id} onClick={() => void closeSession(row)}>
          Close session
        </Button>
      ),
    },
  ];

  const fields: FieldDef[] = [
    { name: 'trainingProgramId', label: 'Training Program', type: 'select', required: true, options: programs.map((p) => ({ label: p.name, value: p.id })) },
    { name: 'title', label: 'Title', type: 'text' },
    { name: 'scheduledDate', label: 'Date', type: 'date' },
    { name: 'startTime', label: 'Start Time', type: 'text', placeholder: '09:00' },
    { name: 'endTime', label: 'End Time', type: 'text', placeholder: '17:00' },
    { name: 'duration', label: 'Duration (hours)', type: 'number' },
    { name: 'method', label: 'Method', type: 'select', options: (methodOptions.length ? methodOptions : methods).map((m) => ({ label: m, value: m })) },
    { name: 'venueId', label: 'Venue', type: 'select', options: [{ label: '— None —', value: 0 }, ...venues.map((v) => ({ label: v.name, value: v.id }))] },
    { name: 'meetingLink', label: 'Meeting Link', type: 'text' },
    { name: 'trainerId', label: 'Trainer', type: 'select', options: [{ label: '— None —', value: 0 }, ...trainers.map((t) => ({ label: t.name, value: t.id }))] },
    { name: 'coTrainerId', label: 'Co-Trainer', type: 'select', options: [{ label: '— None —', value: 0 }, ...trainers.map((t) => ({ label: t.name, value: t.id }))] },
    { name: 'coordinator', label: 'Coordinator', type: 'text' },
    // §17: mentor master link + per-schedule engagement window.
    { name: 'mentorId', label: 'Mentor (Master)', type: 'select', options: [{ label: '— None —', value: 0 }, ...mentors.map((m) => ({ label: m.name, value: m.id }))] },
    { name: 'mentorRole', label: 'Mentor Role', type: 'text', placeholder: 'e.g. Coach, Guide' },
    { name: 'mentorStartDate', label: 'Mentor Start', type: 'date' },
    { name: 'mentorEndDate', label: 'Mentor End', type: 'date' },
    { name: 'mentorOutcome', label: 'Mentor Expected Outcome', type: 'text' },
    // §19: bookable resources (comma-separated TrainingResource ids).
    { name: 'resourceIds', label: 'Resources', type: 'text', placeholder: 'comma-separated resource IDs', helpText: resources.length ? `Available: ${resources.filter((r) => r.status === 'AVAILABLE').map((r) => `${r.id}:${r.name}`).join(', ')}` : 'No resources configured' },
    { name: 'maxParticipants', label: 'Max Participants', type: 'number' },
    { name: 'targetDepartmentId', label: 'Target Department ID', type: 'number' },
    { name: 'targetEmployeeIds', label: 'Target Employee IDs', type: 'text', placeholder: 'comma-separated IDs' },
    { name: 'checklistId', label: 'Checklist', type: 'select', options: [{ label: '— None —', value: 0 }, ...checklistTemplates.map((c) => ({ label: c.name, value: c.id }))] },
    {
      name: 'status', label: 'Status', type: 'select', defaultValue: 'PENDING',
      // A session that is already completed keeps showing its status; otherwise COMPLETED is reached only via "Close session".
      options: (editing?.status === 'COMPLETED' ? [...statuses, 'COMPLETED'] : statuses).map((s) => ({ label: s, value: s })),
      helpText: 'To complete a session, use "Close session" in the list — it writes training history and certificates',
    },
  ];

  const initialValues = editing
    ? {
        trainingProgramId: editing.trainingProgram.id,
        title: editing.title ?? '',
        scheduledDate: editing.scheduledDate ? new Date(editing.scheduledDate).toISOString().split('T')[0] : '',
        startTime: editing.startTime ?? '',
        endTime: editing.endTime ?? '',
        method: editing.method ?? '',
        status: editing.status,
        checklistId: editing.checklistId ?? 0,
        mentorId: editing.mentorId ?? 0,
        mentorRole: editing.mentorRole ?? '',
        mentorStartDate: editing.mentorStartDate ? editing.mentorStartDate.slice(0, 10) : '',
        mentorEndDate: editing.mentorEndDate ? editing.mentorEndDate.slice(0, 10) : '',
        mentorOutcome: editing.mentorOutcome ?? '',
        resourceIds: (() => { try { return (JSON.parse(editing.resourceIds ?? '[]') as number[]).join(','); } catch { return ''; } })(),
      }
    : { status: 'PENDING' };

  const today = new Date().toISOString().split('T')[0];
  const kpis = {
    upcoming: records.filter((r) => r.status === 'SCHEDULED' && r.scheduledDate && r.scheduledDate >= today).length,
    completed: records.filter((r) => r.status === 'COMPLETED').length,
    cancelled: records.filter((r) => r.status === 'CANCELLED').length,
    pending: records.filter((r) => r.status === 'PENDING').length,
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Training Calendar"
        description="Schedule sessions, track checklists and costs, and mark attendance."
        actions={
          <Button variant="primary" onClick={() => { setEditing(null); setModalOpen(true); }}>
            + Add Schedule
          </Button>
        }
      />

      <KPIGrid columns={4}>
        <KPICard label="Upcoming" value={kpis.upcoming} tone="info" />
        <KPICard label="Completed" value={kpis.completed} tone="success" />
        <KPICard label="Pending" value={kpis.pending} tone="warning" />
        <KPICard label="Cancelled" value={kpis.cancelled} tone="danger" />
      </KPIGrid>

      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}

      <div className="flex flex-wrap items-center gap-3">
        <div className="w-44">
          <input
            type="month"
            value={month}
            onChange={(e) => { setMonth(e.target.value); setPage(1); }}
            className="form-control"
          />
        </div>
        <Button variant="secondary" size="sm" onClick={() => setAvailOpen(true)}>
          Availability
        </Button>
        <div className="ml-auto">
          <Tabs<'list' | 'grid' | 'week' | 'day' | 'year'>
            variant="segmented"
            active={view}
            onChange={setView}
            tabs={[
              { key: 'list', label: '☰ List' },
              { key: 'grid', label: '▦ Month' },
              { key: 'week', label: 'Week' },
              { key: 'day', label: 'Day' },
              { key: 'year', label: 'Year' },
            ]}
          />
        </div>
      </div>

      {view === 'list' && (
        <>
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
            onEdit={(row) => { setEditing(row); setModalOpen(true); }}
            onDelete={handleDelete}
            emptyMessage={tabs.value ? `No ${tabs.value.replace(/_/g, ' ')} sessions.` : 'No sessions found.'}
            filters={
              <>
                <div className="w-52">
                  <SearchableSelect value={programFilter} options={[{ value: '', label: 'All Programs' }, ...programs.map((p) => ({ value: String(p.id), label: p.name }))]} onChange={(v) => { setProgramFilter(String(v)); setPage(1); }} placeholder="All Programs" />
                </div>
                <div className="w-44">
                  <SearchableSelect value={trainerFilter} options={[{ value: '', label: 'All Trainers' }, ...trainers.map((t) => ({ value: String(t.id), label: t.name }))]} onChange={(v) => { setTrainerFilter(String(v)); setPage(1); }} placeholder="All Trainers" />
                </div>
                <div className="w-44">
                  <SearchableSelect value={venueFilter} options={[{ value: '', label: 'All Venues' }, ...venues.map((x) => ({ value: String(x.id), label: x.name }))]} onChange={(v) => { setVenueFilter(String(v)); setPage(1); }} placeholder="All Venues" />
                </div>
                <div className="w-40">
                  <SearchableSelect value={methodFilter} options={[{ value: '', label: 'All Methods' }, ...methodOptions.map((m) => ({ value: m, label: m }))]} onChange={(v) => { setMethodFilter(String(v)); setPage(1); }} placeholder="All Methods" />
                </div>
              </>
            }
          />
        </>
      )}

      {view === 'grid' && <MonthGrid records={gridRecords} month={month} statusColor={statusColor} onView={openChecklist} onAttend={openAttendance} />}

      {view === 'week' && (
        <WeekGrid records={gridRecords} anchor={weekAnchor} onAnchor={setWeekAnchor} statusColor={statusColor} onAttend={openAttendance} />
      )}
      {view === 'day' && (
        <DayView records={gridRecords} anchor={dayAnchor} onAnchor={setDayAnchor} statusColor={statusColor} onAttend={openAttendance} />
      )}
      {view === 'year' && (
        <YearGrid records={gridRecords} year={yearAnchor} onYear={setYearAnchor} statusColor={statusColor} />
      )}

      <FormModal
        title={editing ? 'Edit Schedule' : 'Add Schedule'}
        fields={fields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => { setModalOpen(false); setEditing(null); }}
        onSubmit={handleSave}
        submitLabel={editing ? 'Update' : 'Create'}
      />

      {checklistFor && (
        <OverlayModal
          open
          size="md"
          title={checklistData?.checklistName ?? 'Checklist'}
          subtitle={`${checklistFor.title ?? checklistFor.trainingProgram.name} — ${checklistFor.scheduledDate ? new Date(checklistFor.scheduledDate).toLocaleDateString() : 'unscheduled'}`}
          onClose={() => { setChecklistFor(null); setChecklistData(null); }}
        >
          {checklistLoading && (
            <div className="flex justify-center py-6">
              <Spinner size={28} />
            </div>
          )}

          {!checklistLoading && checklistData && checklistData.items.length === 0 && (
            <EmptyState compact title="No checklist attached to this schedule." />
          )}

          {!checklistLoading && checklistData && checklistData.items.length > 0 && (
            <>
              <div className="mb-3 flex gap-4 text-xs" style={{ color: 'var(--text-muted)' }}>
                <span>{checklistData.completedCount ?? 0}/{checklistData.items.length} done</span>
                {(checklistData.mandatoryPending ?? 0) > 0 && (
                  <span style={{ color: 'var(--color-danger)' }}>{checklistData.mandatoryPending} mandatory pending</span>
                )}
              </div>
              <ul className="max-h-80 space-y-1 overflow-y-auto">
                {checklistData.items.map((it) => (
                  <li key={it.itemId} className="flex items-center gap-2 rounded-lg border px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
                    {it.auto ? (
                      <span className="flex h-5 w-5 items-center justify-center rounded-full text-xs font-bold text-white" style={{ backgroundColor: it.done ? 'var(--color-success)' : 'var(--border-main)' }} title="Auto-verified by system">
                        {it.done ? '✓' : '…'}
                      </span>
                    ) : (
                      <Checkbox
                        checked={it.done}
                        onChange={(c) => void toggleChecklistItem(it.itemId, c)}
                      />
                    )}
                    <span className="flex-1 text-sm" style={{ color: 'var(--text-primary)', textDecoration: it.done ? 'line-through' : 'none', opacity: it.done ? 0.7 : 1 }}>
                      {it.label}
                    </span>
                    {it.isMandatory && <StatusBadge tone="danger">REQ</StatusBadge>}
                    {it.auto && <StatusBadge tone="info">AUTO</StatusBadge>}
                  </li>
                ))}
              </ul>
            </>
          )}
        </OverlayModal>
      )}

      {costsFor && (
        <OverlayModal
          open
          size="md"
          title="Training Costs"
          subtitle={`${costsFor.title ?? costsFor.trainingProgram.name} — ${costsFor.scheduledDate ? new Date(costsFor.scheduledDate).toLocaleDateString() : 'unscheduled'}`}
          onClose={() => { setCostsFor(null); setCosts([]); }}
        >
          {costsLoading && (
            <div className="flex justify-center py-6">
              <Spinner size={28} />
            </div>
          )}

          {!costsLoading && (
            <>
              {/* Hand-rolled: the totals footer row can't be expressed as a DataTable column. */}
              <table className="mb-3 w-full text-left text-sm">
                <thead>
                  <tr style={{ color: 'var(--text-muted)' }}>
                    <th className="py-1 font-medium">Head</th>
                    <th className="py-1 font-medium">Description</th>
                    <th className="py-1 text-right font-medium">Amount</th>
                    <th className="py-1" />
                  </tr>
                </thead>
                <tbody>
                  {costs.map((c) => (
                    <tr key={c.id} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                      <td className="py-1.5 pr-2 text-xs font-medium">{c.head.replace(/_/g, ' ')}</td>
                      <td className="py-1.5 pr-2 text-xs">{c.description ?? '—'}</td>
                      <td className="py-1.5 pr-2 text-right">{Number(c.amount).toLocaleString()}</td>
                      <td className="py-1.5 text-right">
                        <Button size="xs" variant="danger" onClick={() => void removeCost(c.id)}>✕</Button>
                      </td>
                    </tr>
                  ))}
                  {costs.length === 0 && <tr><td colSpan={4} className="py-4 text-center" style={{ color: 'var(--text-muted)' }}>No cost items yet.</td></tr>}
                  {costs.length > 0 && (
                    <tr className="border-t font-semibold" style={{ borderColor: 'var(--border-main)' }}>
                      <td className="py-1.5" colSpan={2}>Total</td>
                      <td className="py-1.5 text-right">{costs.reduce((s, c) => s + Number(c.amount), 0).toLocaleString()}</td>
                      <td />
                    </tr>
                  )}
                </tbody>
              </table>

              <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
                <div className="w-40">
                  <SearchableSelect
                    value={costForm.head}
                    options={COST_HEADS.map((h) => ({ label: h.replace(/_/g, ' '), value: h }))}
                    onChange={(v) => { if (v !== '') setCostForm((f) => ({ ...f, head: String(v) })); }}
                  />
                </div>
                <div className="w-28">
                  <input type="number" step="any" value={costForm.amount} onChange={(e) => setCostForm((f) => ({ ...f, amount: e.target.value }))} placeholder="Amount" className="form-control" />
                </div>
                <div className="min-w-32 flex-1">
                  <input type="text" value={costForm.description} onChange={(e) => setCostForm((f) => ({ ...f, description: e.target.value }))} placeholder="Description" className="form-control" />
                </div>
                <Button size="sm" variant="primary" onClick={() => void addCost()} disabled={!costForm.amount}>
                  + Add
                </Button>
              </div>
            </>
          )}
        </OverlayModal>
      )}

      {attFor && (
        <OverlayModal
          open
          size="lg"
          title="Mark Attendance"
          subtitle={`${attFor.title ?? attFor.trainingProgram.name} — ${attFor.scheduledDate ? new Date(attFor.scheduledDate).toLocaleDateString() : 'unscheduled'}`}
          onClose={() => { setAttFor(null); setAttRows([]); setAttNotice(null); }}
          footer={!attLoading && attRows.length > 0 ? (
            <>
              <Button
                variant="secondary"
                className="mr-auto"
                onClick={() => void pullHrms()}
                title="Pre-fill rows from HRMS daily attendance for this date"
              >
                ⇣ Pull HRMS
              </Button>
              <Button variant="ghost" onClick={() => { setAttFor(null); setAttRows([]); }}>Cancel</Button>
              <Button variant="secondary" onClick={() => void saveAttendance()}>Save Attendance</Button>
              {attFor.status !== 'COMPLETED' && attFor.status !== 'CANCELLED' && (
                <Button variant="primary" onClick={() => void saveAttendance(true)}>Save &amp; Close Session</Button>
              )}
            </>
          ) : undefined}
        >
          {attNotice && <Alert tone="success" className="mb-3">{attNotice}</Alert>}

          {attLoading && (
            <div className="flex justify-center py-6">
              <Spinner size={28} />
            </div>
          )}

          {!attLoading && attRows.length === 0 && (
            <EmptyState compact title="No confirmed nominations for this schedule." />
          )}

          {!attLoading && attRows.length > 0 && (
            /* Hand-rolled: each row carries three inline editors — not expressible as DataTable columns. */
            <table className="w-full text-left text-sm">
              <thead>
                <tr style={{ color: 'var(--text-muted)' }}>
                  <th className="py-1 font-medium">Employee</th>
                  <th className="py-1 font-medium">Status</th>
                  <th className="py-1 font-medium">Hrs</th>
                  <th className="py-1 font-medium">Remarks</th>
                </tr>
              </thead>
              <tbody>
                {attRows.map((r, i) => (
                  <tr key={r.employeeId} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                    <td className="py-1.5 pr-2 text-xs font-medium">{r.name}</td>
                    <td className="py-1.5 pr-2">
                      <div className="w-32">
                        <SearchableSelect
                          value={r.status}
                          options={ATT_STATUSES.map((s) => ({ label: s, value: s }))}
                          onChange={(v) => { if (v !== '') setAttRows((rows) => rows.map((x, j) => (j === i ? { ...x, status: String(v) } : x))); }}
                        />
                      </div>
                    </td>
                    <td className="py-1.5 pr-2">
                      <div className="w-20">
                        <input
                          type="number" min={0} step="0.5" value={r.attendedDuration}
                          onChange={(e) => setAttRows((rows) => rows.map((x, j) => (j === i ? { ...x, attendedDuration: e.target.value } : x)))}
                          className="form-control"
                        />
                      </div>
                    </td>
                    <td className="py-1.5">
                      <input
                        type="text" value={r.remarks}
                        onChange={(e) => setAttRows((rows) => rows.map((x, j) => (j === i ? { ...x, remarks: e.target.value } : x)))}
                        className="form-control"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </OverlayModal>
      )}

      {/* §19: venue/resource availability browser. */}
      {availOpen && (
        <OverlayModal
          open
          size="lg"
          title="Venue & Resource Availability"
          onClose={() => setAvailOpen(false)}
        >
          <div className="mb-4 flex items-center gap-3">
            <div className="w-44">
              <DateInput
                value={availDate}
                onChange={(e) => { setAvailDate(e.target.value); void loadAvailability(e.target.value); }}
                className="form-control"
              />
            </div>
            {!availData && !availLoading && (
              <Button variant="primary" size="sm" onClick={() => void loadAvailability(availDate)}>Check</Button>
            )}
            {availLoading && <Spinner size={20} label="Checking availability" />}
          </div>
          {availData && (
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <h3 className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Venues</h3>
                <ul className="space-y-1 text-xs">
                  {availData.venues.map((v) => (
                    <li key={v.id} className="flex items-center justify-between rounded border px-2 py-1.5" style={{ borderColor: 'var(--border-main)' }}>
                      <span>{v.name}{v.capacity ? ` (${v.capacity})` : ''}</span>
                      {v.available
                        ? <StatusBadge tone="success">Free</StatusBadge>
                        : <StatusBadge tone="danger" title={v.bookings.map((b) => `${b.title} ${b.startTime ?? ''}-${b.endTime ?? ''}`).join('; ')}>Booked ({v.bookings.length})</StatusBadge>}
                    </li>
                  ))}
                  {availData.venues.length === 0 && <li className="text-xs" style={{ color: 'var(--text-muted)' }}>No venues configured.</li>}
                </ul>
              </div>
              <div>
                <h3 className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Resources</h3>
                <ul className="space-y-1 text-xs">
                  {availData.resources.map((r) => (
                    <li key={r.id} className="flex items-center justify-between rounded border px-2 py-1.5" style={{ borderColor: 'var(--border-main)' }}>
                      <span>{r.name}{r.resourceType ? ` · ${r.resourceType}` : ''}</span>
                      {r.available
                        ? <StatusBadge tone="success">{r.remaining}/{r.quantity} free</StatusBadge>
                        : <StatusBadge tone="danger">{r.status !== 'AVAILABLE' ? r.status : 'Fully booked'}</StatusBadge>}
                    </li>
                  ))}
                  {availData.resources.length === 0 && <li className="text-xs" style={{ color: 'var(--text-muted)' }}>No resources configured.</li>}
                </ul>
              </div>
            </div>
          )}
        </OverlayModal>
      )}
    </div>
  );
}

// §16: month-grid calendar — schedules placed in day cells, color-coded by status.
function MonthGrid({
  records,
  month,
  statusColor,
  onView,
  onAttend,
}: {
  records: TrainingSchedule[];
  month: string;
  statusColor: (s: string) => { bg: string; text: string };
  onView: (row: TrainingSchedule) => void;
  onAttend: (row: TrainingSchedule) => void;
}) {
  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const daysInMonth = new Date(y, m, 0).getDate();
  const startDow = first.getDay(); // 0=Sun
  const cells: (number | null)[] = [
    ...Array<null>(startDow).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const byDay = new Map<number, TrainingSchedule[]>();
  for (const r of records) {
    if (!r.scheduledDate) continue;
    const d = new Date(r.scheduledDate);
    if (d.getFullYear() === y && d.getMonth() === m - 1) {
      const list = byDay.get(d.getDate()) ?? [];
      list.push(r);
      byDay.set(d.getDate(), list);
    }
  }

  const today = new Date();
  const isToday = (d: number) => today.getFullYear() === y && today.getMonth() === m - 1 && today.getDate() === d;

  return (
    <div className="rounded-xl border" style={{ borderColor: 'var(--border-main)' }}>
      <div className="grid grid-cols-7 text-center text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
          <div key={d} className="border-b py-2" style={{ borderColor: 'var(--border-main)' }}>{d}</div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {cells.map((day, i) => (
          <div
            key={i}
            className="min-h-24 border-b border-r p-1"
            style={{ borderColor: 'var(--border-main)', backgroundColor: day && isToday(day) ? 'var(--primary-light)' : 'transparent' }}
          >
            {day && (
              <>
                <div className="mb-1 text-xs font-medium" style={{ color: isToday(day) ? 'var(--primary)' : 'var(--text-muted)' }}>
                  {day}
                </div>
                <div className="space-y-1">
                  {(byDay.get(day) ?? []).map((r) => {
                    const c = statusColor(r.status);
                    return (
                      <button
                        key={r.id}
                        onClick={() => onAttend(r)}
                        onContextMenu={(e) => { e.preventDefault(); onView(r); }}
                        title={`${r.trainingProgram.name}${r.title ? ` — ${r.title}` : ''} (${r.status})`}
                        className="block w-full truncate rounded px-1.5 py-0.5 text-left text-[10px] font-medium"
                        style={{ backgroundColor: c.bg, color: c.text }}
                      >
                        {r.startTime ? `${r.startTime} ` : ''}{r.trainingProgram.name}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        ))}
      </div>
      <div className="flex gap-3 px-3 py-2 text-[10px]" style={{ color: 'var(--text-muted)' }}>
        {['SCHEDULED', 'PENDING', 'COMPLETED', 'CANCELLED'].map((s) => {
          const c = statusColor(s);
          return (
            <span key={s} className="flex items-center gap-1">
              <span className="inline-block h-2 w-2 rounded" style={{ backgroundColor: c.bg, border: `1px solid ${c.text}` }} />
              {s}
            </span>
          );
        })}
        <span className="ml-auto">Click = attendance · Right-click = checklist</span>
      </div>
    </div>
  );
}

// §16: week view — 7 day columns around the anchor date.
function WeekGrid({
  records,
  anchor,
  onAnchor,
  statusColor,
  onAttend,
}: {
  records: TrainingSchedule[];
  anchor: string;
  onAnchor: (d: string) => void;
  statusColor: (s: string) => { bg: string; text: string };
  onAttend: (row: TrainingSchedule) => void;
}) {
  const base = new Date(`${anchor}T00:00:00`);
  const weekStart = new Date(base);
  weekStart.setDate(base.getDate() - base.getDay());
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(weekStart.getDate() + i);
    return d;
  });
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const byDay = new Map<string, TrainingSchedule[]>();
  for (const r of records) {
    if (!r.scheduledDate) continue;
    const k = new Date(r.scheduledDate).toISOString().slice(0, 10);
    const list = byDay.get(k) ?? [];
    list.push(r);
    byDay.set(k, list);
  }
  const shift = (n: number) => {
    const d = new Date(base);
    d.setDate(base.getDate() + n * 7);
    onAnchor(d.toISOString().slice(0, 10));
  };
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="rounded-xl border" style={{ borderColor: 'var(--border-main)' }}>
      <div className="flex items-center gap-2 border-b px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
        <Button size="xs" variant="secondary" onClick={() => shift(-1)}>‹ Prev</Button>
        <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
          Week of {iso(weekStart)} — {iso(days[6])}
        </span>
        <Button size="xs" variant="secondary" onClick={() => shift(1)}>Next ›</Button>
        <Button size="xs" variant="secondary" className="ml-auto" onClick={() => onAnchor(today)}>Today</Button>
      </div>
      <div className="grid grid-cols-7">
        {days.map((d) => {
          const key = iso(d);
          const items = byDay.get(key) ?? [];
          return (
            <div key={key} className="min-h-40 border-r p-1.5 last:border-r-0" style={{ borderColor: 'var(--border-main)', backgroundColor: key === today ? 'var(--primary-light)' : 'transparent' }}>
              <div className="mb-1 text-xs font-medium" style={{ color: key === today ? 'var(--primary)' : 'var(--text-muted)' }}>
                {d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })}
              </div>
              <div className="space-y-1">
                {items.map((r) => {
                  const c = statusColor(r.status);
                  return (
                    <button
                      key={r.id}
                      onClick={() => onAttend(r)}
                      title={`${r.trainingProgram.name}${r.title ? ` — ${r.title}` : ''} (${r.status})`}
                      className="block w-full truncate rounded px-1.5 py-0.5 text-left text-[10px] font-medium"
                      style={{ backgroundColor: c.bg, color: c.text }}
                    >
                      {r.startTime ? `${r.startTime} ` : ''}{r.trainingProgram.name}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// §16: day view — all sessions on the anchor date, sorted by start time.
function DayView({
  records,
  anchor,
  onAnchor,
  statusColor,
  onAttend,
}: {
  records: TrainingSchedule[];
  anchor: string;
  onAnchor: (d: string) => void;
  statusColor: (s: string) => { bg: string; text: string };
  onAttend: (row: TrainingSchedule) => void;
}) {
  const items = records
    .filter((r) => r.scheduledDate && new Date(r.scheduledDate).toISOString().slice(0, 10) === anchor)
    .sort((a, b) => (a.startTime ?? '').localeCompare(b.startTime ?? ''));
  const shift = (n: number) => {
    const d = new Date(`${anchor}T00:00:00`);
    d.setDate(d.getDate() + n);
    onAnchor(d.toISOString().slice(0, 10));
  };
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="rounded-xl border" style={{ borderColor: 'var(--border-main)' }}>
      <div className="flex items-center gap-2 border-b px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
        <Button size="xs" variant="secondary" onClick={() => shift(-1)}>‹ Prev</Button>
        <div className="w-36">
          <DateInput value={anchor} onChange={(e) => onAnchor(e.target.value)} className="form-control h-7 text-xs" />
        </div>
        <Button size="xs" variant="secondary" onClick={() => shift(1)}>Next ›</Button>
        <Button size="xs" variant="secondary" className="ml-auto" onClick={() => onAnchor(today)}>Today</Button>
      </div>
      {items.length === 0 && (
        <EmptyState compact title="No trainings on this day." />
      )}
      <div className="divide-y" style={{ borderColor: 'var(--border-main)' }}>
        {items.map((r) => {
          const c = statusColor(r.status);
          return (
            <button key={r.id} onClick={() => onAttend(r)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:opacity-80">
              <span className="w-24 font-mono text-xs" style={{ color: 'var(--text-muted)' }}>
                {r.startTime ?? '—'}{r.endTime ? `–${r.endTime}` : ''}
              </span>
              <span className="rounded px-2 py-0.5 text-[10px] font-bold" style={{ backgroundColor: c.bg, color: c.text }}>{r.status}</span>
              <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                {r.trainingProgram.name}{r.title ? ` — ${r.title}` : ''}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// §16: year view — 12 month cells with session counts by status.
function YearGrid({
  records,
  year,
  onYear,
  statusColor,
}: {
  records: TrainingSchedule[];
  year: number;
  onYear: (y: number) => void;
  statusColor: (s: string) => { bg: string; text: string };
}) {
  const byMonth = new Map<number, TrainingSchedule[]>();
  for (const r of records) {
    if (!r.scheduledDate) continue;
    const d = new Date(r.scheduledDate);
    if (d.getFullYear() !== year) continue;
    const list = byMonth.get(d.getMonth()) ?? [];
    list.push(r);
    byMonth.set(d.getMonth(), list);
  }
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  return (
    <div className="rounded-xl border" style={{ borderColor: 'var(--border-main)' }}>
      <div className="flex items-center gap-2 border-b px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
        <Button size="xs" variant="secondary" onClick={() => onYear(year - 1)}>‹ {year - 1}</Button>
        <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>{year}</span>
        <Button size="xs" variant="secondary" onClick={() => onYear(year + 1)}>{year + 1} ›</Button>
      </div>
      <div className="grid grid-cols-4 gap-3 p-3">
        {monthNames.map((name, i) => {
          const items = byMonth.get(i) ?? [];
          const counts = new Map<string, number>();
          for (const r of items) counts.set(r.status, (counts.get(r.status) ?? 0) + 1);
          return (
            <div key={name} className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>{name}</span>
                <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{items.length} session{items.length === 1 ? '' : 's'}</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {[...counts.entries()].map(([s, n]) => {
                  const c = statusColor(s);
                  return (
                    <span key={s} className="rounded px-1.5 py-0.5 text-[9px] font-bold" style={{ backgroundColor: c.bg, color: c.text }}>
                      {s} {n}
                    </span>
                  );
                })}
                {items.length === 0 && <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>—</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
