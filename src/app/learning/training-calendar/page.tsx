'use client';

import { useState, useEffect, useCallback, useRef, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { Check, Clock, Info, Link2, Presentation, X } from 'lucide-react';
import { saveError, FormSubmitError, Alert, Button, Checkbox, ConfirmDialog, DataTable, EmptyState, Field, InfoTip, KPICard, KPIGrid, OverlayModal, PageHeader, SearchableSelect, Spinner, StatusBadge, StatusPillTabs, Tabs, toneColors, useConfirm } from '@/components/ui';
import type { BadgeTone, Column, FieldDef, FieldValue } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import { usePageSize } from '@/hooks/usePageSize';
import DateInput from '@/components/ui/DateInput';
import SessionResults from '@/components/learning/SessionResults';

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
  // Returned by the list endpoint (full row) — seeded into the edit form so a
  // save doesn't blank what the form didn't show before.
  duration?: string | number | null;
  venueId?: number | null;
  meetingLink?: string | null;
  trainerId?: number | null;
  coTrainerId?: number | null;
  coordinator?: string | null;
  targetDepartmentId?: number | null;
  targetEmployeeIds?: string | null;
  trainingPlanLineId?: number | null;
  trainingProgram: { id: number; name: string };
}

interface TrainingProgram { id: number; name: string; }
interface Trainer { id: number; name: string; }
interface Venue { id: number; name: string; }
interface Mentor { id: number; name: string; }
interface TrainingResource { id: number; name: string; resourceType: string | null; quantity: number; status: string }
interface ChecklistTemplate { id: number; name: string; }
interface Department { id: number; name: string; }
interface EmployeeOption { id: number; label: string; }
interface ChecklistItem { itemId: number; label: string; isMandatory: boolean; auto: boolean; done: boolean; checkedAt: string | null; }
interface ChecklistData { scheduleId: number; checklistId: number | null; checklistName: string | null; items: ChecklistItem[]; completedCount?: number; mandatoryPending?: number; }
interface CostItem { id: number; head: string; amount: number; description: string | null; }
const COST_HEADS = ['TRAINER_FEE', 'VENUE', 'TRAVEL', 'ACCOMMODATION', 'MATERIAL', 'CERTIFICATION', 'SOFTWARE', 'FOOD', 'EMPLOYEE_TRAVEL', 'OTHER'];

// §22/§28: trainer/HR marks attendance per nominee.
interface AttRow { employeeId: number; name: string; status: string; attendedDuration: string; remarks: string; }
const ATT_STATUSES = ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'];
const ATT_LOOK: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' | 'info' }> = {
  PRESENT: { label: 'Present', tone: 'success' },
  LATE: { label: 'Late', tone: 'warning' },
  ABSENT: { label: 'Absent', tone: 'danger' },
  EXCUSED: { label: 'Excused', tone: 'info' },
};
/** Nominations that put a person on the attendance sheet, and ones still waiting for approval. */
const CONFIRMED_NOM = new Set(['APPROVED', 'NOMINATED']);
const WAITING_NOM = new Set(['PENDING', 'RETURNED']);
/** Per session: approved / waiting nominees, and the attendance marked so far. */
interface PeopleCount { approved: number; waiting: number; present: number; absent: number; excused: number }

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
// Where each built-in method happens. A TrainingMethod master row's own `mode`
// (ONLINE | OFFLINE | BLENDED) wins over this for the same name.
const STATIC_METHOD_MODES: Record<string, string> = { CLASSROOM: 'OFFLINE', OJT: 'OFFLINE', SEMINAR: 'OFFLINE', WORKSHOP: 'OFFLINE', ONLINE: 'ONLINE' };
// Radio-card name and caption for the built-in methods in the session drawer.
const METHOD_CARD: Record<string, { label: string; sub: string }> = {
  CLASSROOM: { label: 'Classroom', sub: 'Room or training bay' },
  ONLINE: { label: 'Online live', sub: 'Teams / Zoom / Meet' },
  OJT: { label: 'On-the-job (OJT)', sub: 'On the shop floor' },
  SEMINAR: { label: 'Seminar', sub: 'In person · venue' },
  WORKSHOP: { label: 'Workshop', sub: 'Hands-on · venue' },
};
const MODE_SUB: Record<string, string> = {
  ONLINE: 'Online · meeting link',
  OFFLINE: 'In person · venue',
  BLENDED: 'Blended · venue and link',
};
// No built-in mentoring method — a master method named like one counts.
const isMentoringMethod = (m: unknown) => typeof m === 'string' && /mentor|coach/i.test(m);

/** Any stored time ("9:00", "09:00:00", "3:00 PM") → "HH:mm" (24-hour), the
 * format the time input gives and the overlap checks compare as text. */
const toHHmm = (raw: string | null | undefined): string => {
  const m = (raw ?? '').trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?$/i);
  if (!m) return '';
  let h = Number(m[1]);
  const ap = m[3]?.toLowerCase();
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  if (h > 23) return '';
  return `${String(h).padStart(2, '0')}:${m[2]}`;
};
const minutesOf = (t: unknown) => {
  const v = toHHmm(typeof t === 'string' ? t : '');
  if (!v) return null;
  const [h, mm] = v.split(':').map(Number);
  return h * 60 + mm;
};
/** Comma list or JSON array (both are stored today) → id strings. */
const parseIdList = (raw: string | null | undefined): string[] => {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    if (Array.isArray(v)) return v.map(Number).filter((n) => Number.isInteger(n) && n > 0).map(String);
  } catch { /* comma list */ }
  return raw.split(',').map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0).map(String);
};
const idArray = (v: unknown): number[] =>
  (Array.isArray(v) ? v : []).map(Number).filter((n) => Number.isInteger(n) && n > 0);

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
  const [methodModes, setMethodModes] = useState<Record<string, string>>({});
  const [departments, setDepartments] = useState<Department[]>([]);
  const [employeeOptions, setEmployeeOptions] = useState<EmployeeOption[]>([]);
  // ?programId= from another screen: open "Add Schedule" with it chosen.
  const [prefill, setPrefill] = useState<Record<string, FieldValue> | null>(null);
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
  const [attWaiting, setAttWaiting] = useState(0);
  const [attError, setAttError] = useState<string | null>(null);
  const [people, setPeople] = useState<Map<number, PeopleCount>>(() => new Map());
  const [resultsFor, setResultsFor] = useState<TrainingSchedule | null>(null);
  const nameOf = useCallback((id: number) => empNames[id] ?? `Employee #${id}`, [empNames]);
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
      const [p, t, v, c, e, m, r, d] = await Promise.all([
        fetch('/api/training-programs'),
        fetch('/api/trainers'),
        fetch('/api/training-venues'),
        fetch('/api/training-checklists'),
        fetch('/api/employees?limit=1000'),
        fetch('/api/training-mentors'),
        fetch('/api/training-resources'),
        fetch('/api/masters/departments?limit=500'),
      ]);
      if (p.ok) setPrograms(await p.json());
      if (d.ok) { const j = await d.json(); setDepartments(j.data ?? []); }
      const qs = new URLSearchParams(window.location.search);
      const preProgram = Number(qs.get('programId'));
      if (Number.isInteger(preProgram) && preProgram > 0) {
        setPrefill({ trainingProgramId: preProgram });
        setEditing(null);
        setModalOpen(true);
        // Drop the params so a refresh doesn't reopen the form.
        window.history.replaceState(null, '', window.location.pathname);
      }
      if (t.ok) setTrainers(await t.json());
      if (v.ok) setVenues(await v.json());
      if (m.ok) { const j = await m.json(); setMentors(j.data ?? []); }
      if (r.ok) { const j = await r.json(); setResources(j.data ?? []); }
      // §9: method dropdown prefers the TrainingMethod master; legacy values kept.
      try {
        const mj = await fetch('/api/training-methods');
        if (mj.ok) {
          const list = (await mj.json()).data ?? [];
          const active = list.filter((x: { isActive: boolean }) => x.isActive) as { name: string; mode: string | null }[];
          setMethodOptions([...new Set([...methods, ...active.map((x) => x.name)])]);
          const modes: Record<string, string> = {};
          for (const x of active) if (x.mode) modes[x.name] = x.mode.toUpperCase();
          setMethodModes(modes);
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
        const opts: EmployeeOption[] = [];
        for (const emp of list) {
          const name = [emp.firstName, emp.lastName].filter(Boolean).join(' ') || emp.fullName || emp.name || `#${emp.id}`;
          map[emp.id] = name;
          opts.push({ id: emp.id, label: emp.employeeCode ? `${name} (${emp.employeeCode})` : name });
        }
        setEmpNames(map);
        setEmployeeOptions(opts);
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
    if (row.status === 'CANCELLED') { setAttRows([]); setAttWaiting(0); return; } // nothing to mark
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
      const noms: { employeeId: number; status?: string }[] = nJson.data ?? nJson.nominations ?? [];
      // Only approved nominees are on the sheet; people still waiting for approval are counted, not listed.
      setAttWaiting(noms.filter((n) => WAITING_NOM.has(n.status ?? '')).length);
      setAttError(null);
      setAttRows(
        noms
          .filter((n) => CONFIRMED_NOM.has(n.status ?? ''))
          .map((n) => {
            const m = marked.get(n.employeeId);
            return {
              employeeId: n.employeeId,
              name: empNames[n.employeeId] ?? `Employee #${n.employeeId}`,
              status: m?.status ?? '',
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
    // Everyone on the sheet must be marked — someone who did not come is marked Absent, not left blank.
    const unmarked = attRows.filter((r) => !r.status).length;
    if (unmarked > 0) {
      setAttError(`Mark everyone first: ${unmarked} ${unmarked === 1 ? 'person is' : 'people are'} not marked. Use Absent for anyone who did not come.`);
      return;
    }
    setAttError(null);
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
    setRefresh((n) => n + 1);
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

  // People per listed session: approved / waiting nominees, and attendance once it is marked
  // (only sessions dated today or earlier can have attendance).
  useEffect(() => {
    if (records.length === 0) return;
    let alive = true;
    const today = new Date().toISOString().slice(0, 10);
    const json = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const past = records.filter((r) => r.status === 'COMPLETED' || (r.scheduledDate ?? '9999').slice(0, 10) <= today);
    void Promise.all([
      Promise.all(records.map((r) => json(`/api/training-nominations?scheduleId=${r.id}&limit=500`))),
      Promise.all(past.map((r) => json(`/api/training-attendance?scheduleId=${r.id}`))),
    ]).then(([noms, atts]) => {
      if (!alive) return;
      const next = new Map<number, PeopleCount>();
      records.forEach((r, i) => {
        const list: { status: string }[] = noms[i]?.data ?? [];
        next.set(r.id, {
          approved: list.filter((n) => CONFIRMED_NOM.has(n.status)).length,
          waiting: list.filter((n) => WAITING_NOM.has(n.status)).length,
          present: 0, absent: 0, excused: 0,
        });
      });
      past.forEach((r, i) => {
        const c = next.get(r.id);
        const rows: { status: string }[] = atts[i]?.data ?? [];
        if (!c) return;
        c.present = rows.filter((a) => a.status === 'PRESENT' || a.status === 'LATE').length;
        c.absent = rows.filter((a) => a.status === 'ABSENT').length;
        c.excused = rows.filter((a) => a.status === 'EXCUSED').length;
      });
      setPeople(next);
    });
    return () => { alive = false; };
  }, [records]);

  // KPI cards: the whole month with the same program / trainer / venue / method filters, every
  // status — so the cards don't depend on the page or the status pill the list is showing.
  const [kpiRecords, setKpiRecords] = useState<TrainingSchedule[]>([]);
  useEffect(() => {
    let mounted = true;
    void (async () => {
      const params = new URLSearchParams({ page: '1', limit: '500' });
      if (month) params.set('month', month);
      if (programFilter) params.set('programId', programFilter);
      if (trainerFilter) params.set('trainerId', trainerFilter);
      if (venueFilter) params.set('venueId', venueFilter);
      if (methodFilter) params.set('method', methodFilter);
      const res = await fetch(`/api/training-schedules?${params}`);
      if (res.ok && mounted) {
        const j: ApiResponse = await res.json();
        setKpiRecords(j.data ?? []);
      }
    })();
    return () => { mounted = false; };
  }, [month, programFilter, trainerFilter, venueFilter, methodFilter, refresh]);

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

  const methodMode = (m: unknown): string | null => {
    if (typeof m !== 'string' || !m) return null;
    return methodModes[m] ?? STATIC_METHOD_MODES[m.toUpperCase()] ?? null;
  };
  // Venue unless the method is online-only; link unless it is in-person only.
  // No method picked, BLENDED or unknown mode → both.
  const showVenue = (v: Record<string, unknown>) => methodMode(v.method) !== 'ONLINE';
  const showMeetingLink = (v: Record<string, unknown>) => methodMode(v.method) !== 'OFFLINE';
  const showMentorDetails = (v: Record<string, unknown>) => isMentoringMethod(v.method) || Number(v.mentorId) > 0;
  // Radio-card text for a method: built-in methods get a friendly name; the
  // caption follows the method's mode (a master row's own mode wins).
  const methodCard = (m: string) => {
    const known = METHOD_CARD[m];
    const masterMode = methodModes[m];
    return {
      label: known?.label ?? m,
      sub: masterMode ? MODE_SUB[masterMode] ?? 'Venue or meeting link' : known?.sub ?? MODE_SUB[methodMode(m) ?? ''] ?? 'Venue or meeting link',
    };
  };

  const handleSave = async (values: Record<string, FieldValue>) => {
    const startTime = toHHmm(typeof values.startTime === 'string' ? values.startTime : '');
    const endTime = toHHmm(typeof values.endTime === 'string' ? values.endTime : '');
    const s0 = minutesOf(startTime);
    const e0 = minutesOf(endTime);
    if (s0 !== null && e0 !== null && e0 <= s0) {
      throw new FormSubmitError('End Time must be after Start Time', { endTime: 'must be after the Start Time' });
    }
    const mentorDetails = showMentorDetails(values);
    const payload = {
      ...values,
      startTime: startTime || null,
      endTime: endTime || null,
      status: (values.status as string)?.toUpperCase() ?? 'PENDING',
      trainingProgramId: Number(values.trainingProgramId),
      trainerId: values.trainerId ? Number(values.trainerId) : null,
      coTrainerId: values.coTrainerId ? Number(values.coTrainerId) : null,
      venueId: values.venueId ? Number(values.venueId) : null,
      maxParticipants: values.maxParticipants ? Number(values.maxParticipants) : null,
      targetDepartmentId: values.targetDepartmentId ? Number(values.targetDepartmentId) : null,
      // Same shape as before: a comma-separated id string.
      targetEmployeeIds: idArray(values.targetEmployeeIds).join(',') || null,
      trainingPlanLineId: values.trainingPlanLineId ? Number(values.trainingPlanLineId) : null,
      checklistId: values.checklistId ? Number(values.checklistId) : null,
      mentorId: values.mentorId ? Number(values.mentorId) : null,
      // Mentor window fields mean nothing without a mentor — don't keep stale ones.
      mentorRole: mentorDetails ? values.mentorRole || null : null,
      mentorStartDate: mentorDetails ? values.mentorStartDate || null : null,
      mentorEndDate: mentorDetails ? values.mentorEndDate || null : null,
      mentorOutcome: mentorDetails ? values.mentorOutcome || null : null,
      // §19: resourceIds is stored as a JSON array string.
      resourceIds: idArray(values.resourceIds).length ? JSON.stringify(idArray(values.resourceIds)) : null,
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
    setPrefill(null);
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
    { key: 'maxParticipants', label: 'People', render: (row) => {
      const c = people.get(row.id);
      const marked = c ? c.present + c.absent + c.excused : 0;
      return (
        <div className="whitespace-nowrap text-xs leading-5">
          <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
            {c?.approved ?? 0} approved{row.maxParticipants ? <span style={{ color: 'var(--text-muted)' }}> / {row.maxParticipants} seats</span> : null}
          </div>
          {!!c?.waiting && <div style={{ color: 'var(--color-warning-text)' }}>{c.waiting} waiting approval</div>}
          {marked > 0 && (
            <div style={{ color: 'var(--text-muted)' }}>
              <span style={{ color: 'var(--color-success-text)' }}>{c!.present} present</span> · <span style={{ color: 'var(--color-danger-text)' }}>{c!.absent} absent</span>
              {c!.excused ? ` · ${c!.excused} excused` : ''}
            </div>
          )}
        </div>
      );
    } },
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
    { key: 'status2', label: 'Attend.', render: (row) => (row.status === 'CANCELLED' ? '—' : (
      <Button size="xs" variant="success" onClick={() => void openAttendance(row)}>
        Mark
      </Button>
    )) },
    { key: 'close', label: 'Close', render: (row) =>
      row.status === 'CANCELLED' ? '—' : row.status === 'COMPLETED' ? (
        <Button size="xs" variant="secondary" onClick={() => setResultsFor(row)}>
          Evaluate
        </Button>
      ) : (
        <Button size="xs" variant="primary" loading={closingId === row.id} onClick={() => void closeSession(row)}>
          Close session
        </Button>
      ),
    },
  ];

  const none = { label: '— None —', value: 0 };
  const fields: FieldDef[] = [
    // ── Session basics ──
    { name: 'trainingProgramId', section: 'Session', label: 'Training Program', type: 'select', required: true, options: programs.map((p) => ({ label: p.name, value: p.id })),
      info: 'The program this session runs. Its content, assessment and certificate rules come from the program.' },
    { name: 'title', label: 'Session Title', type: 'text', placeholder: 'e.g. Fire Safety — Batch 3',
      info: 'A short name people will see in the calendar. Leave empty to show the program name.' },
    { name: 'scheduledDate', label: 'Date', type: 'date',
      info: 'The day the session happens. Needed before you can book a venue or resources.' },
    { name: 'startTime', label: 'Start Time', type: 'time',
      info: 'When the session starts (24-hour clock, e.g. 14:30 for 2:30 PM).' },
    { name: 'endTime', label: 'End Time', type: 'time',
      info: 'When the session ends. Must be after the start time.' },
    { name: 'duration', label: 'Duration (hours)', type: 'number', step: '0.25', min: 0,
      info: 'Filled in for you from the start and end time (to the nearest quarter hour). You can type over it, e.g. to leave out a lunch break.' },
    { name: 'method', section: 'Where and who runs it', label: 'Method', type: 'select', options: (methodOptions.length ? methodOptions : methods).map((m) => ({ label: m, value: m })),
      info: 'How the session is delivered. Online methods ask for a meeting link; classroom-type methods ask for a venue.' },
    { name: 'venueId', label: 'Venue', type: 'select', options: [none, ...venues.map((v) => ({ label: v.name, value: v.id }))], showIf: showVenue,
      info: 'The room or place for an in-person session. The system stops a double booking of the same venue at the same time.' },
    { name: 'meetingLink', label: 'Meeting Link', type: 'text', placeholder: 'https://…', showIf: showMeetingLink,
      info: 'The Teams / Zoom / Meet link for an online session. Leave empty for a classroom session.' },
    { name: 'trainerId', label: 'Trainer', type: 'select', options: [none, ...trainers.map((t) => ({ label: t.name, value: t.id }))],
      info: 'The main trainer. A trainer cannot be booked for two sessions at the same time.' },
    { name: 'coTrainerId', label: 'Co-Trainer', type: 'select', options: [none, ...trainers.map((t) => ({ label: t.name, value: t.id }))],
      info: 'A second trainer who helps. Leave empty if there is only one trainer.' },
    { name: 'coordinator', label: 'Coordinator', type: 'text', placeholder: 'e.g. HR — Priya',
      info: 'The person who arranges the session (room, material, attendance). Free text.' },
    { name: 'maxParticipants', label: 'Max Participants', type: 'number', min: 0,
      info: 'The most people who can attend, e.g. 25. Leave empty for no limit.' },
    // ── Mentoring (only for a mentoring arrangement) ──
    { name: 'mentorId', section: 'Mentoring', label: 'Mentor', type: 'select', options: [none, ...mentors.map((m) => ({ label: m.name, value: m.id }))],
      info: 'Only for a mentoring arrangement, not a classroom session. Pick a mentor from the Mentor master to show the mentoring details. Leave as None otherwise.' },
    { name: 'mentorRole', label: 'Mentor Role', type: 'text', placeholder: 'e.g. Coach, Guide', showIf: showMentorDetails,
      info: 'What the mentor does in this arrangement, e.g. Coach or Guide.' },
    { name: 'mentorStartDate', label: 'Mentor Start', type: 'date', showIf: showMentorDetails,
      info: 'Only for a mentoring arrangement — the day the mentor starts guiding. Leave empty for a classroom session.' },
    { name: 'mentorEndDate', label: 'Mentor End', type: 'date', showIf: showMentorDetails,
      info: 'The last day of the mentoring arrangement. Leave empty if it has no fixed end.' },
    { name: 'mentorOutcome', label: 'Mentor Expected Outcome', type: 'text', span: 'full', showIf: showMentorDetails,
      info: 'What the mentee should be able to do at the end, e.g. "Run the CNC line alone".' },
    // ── Who attends ──
    { name: 'targetDepartmentId', section: 'Who attends', label: 'Target Department', type: 'select', options: [none, ...departments.map((d) => ({ label: d.name, value: d.id }))],
      info: 'The department this session is meant for. Leave as None if it is open to everyone.' },
    { name: 'targetEmployeeIds', label: 'Target Employees', type: 'multiselect', placeholder: 'Pick employees…', options: employeeOptions.map((e) => ({ label: e.label, value: String(e.id) })),
      info: 'Particular people this session is planned for. This is a plan only — use Nominate on the session row to actually enrol them. Leave empty if not decided yet.' },
    // ── Resources ──
    { name: 'resourceIds', section: 'Resources and checklist', label: 'Resources', type: 'multiselect', placeholder: resources.length ? 'Pick projector, laptops…' : 'No resources set up yet',
      options: resources.map((r) => ({ value: String(r.id), label: `${r.name}${r.resourceType ? ` · ${r.resourceType}` : ''}${r.status !== 'AVAILABLE' ? ` — ${r.status.toLowerCase()}, not bookable` : ''}` })),
      info: 'Equipment to book for this session (projector, laptops, lab). Needs a date. Items marked "not bookable" will be refused on save. Use Availability to see what is free.' },
    // ── Checklist & status ──
    { name: 'checklistId', label: 'Checklist', type: 'select', options: [none, ...checklistTemplates.map((c) => ({ label: c.name, value: c.id }))],
      info: 'A to-do list to tick off for this session (e.g. room ready, material printed). Leave as None if not needed.' },
    {
      name: 'status', label: 'Status', type: 'select', defaultValue: 'PENDING',
      // A session that is already completed keeps showing its status; otherwise COMPLETED is reached only via "Close session".
      options: (editing?.status === 'COMPLETED' ? [...statuses, 'COMPLETED'] : statuses).map((s) => ({ label: s, value: s })),
      info: 'Pending = still being planned; Scheduled = confirmed. To complete a session, use "Close session" in the list — it writes training history and certificates.',
    },
  ];

  // Start/End changed → suggest Duration (nearest 0.25 h). Only on that change,
  // so a typed-over duration stays put while other fields are edited.
  const onFieldChange = (name: string, _value: string | number | boolean, v: Record<string, string | number | boolean | undefined>) => {
    if (name !== 'startTime' && name !== 'endTime') return;
    const s0 = minutesOf(v.startTime);
    const e0 = minutesOf(v.endTime);
    if (s0 === null || e0 === null || e0 <= s0) return;
    return { duration: Math.round(((e0 - s0) / 60) * 4) / 4 };
  };

  const initialValues: Record<string, FieldValue | undefined> = editing
    ? {
        trainingProgramId: editing.trainingProgram.id,
        trainingPlanLineId: editing.trainingPlanLineId ?? undefined,
        title: editing.title ?? '',
        scheduledDate: editing.scheduledDate ? new Date(editing.scheduledDate).toISOString().split('T')[0] : '',
        startTime: toHHmm(editing.startTime),
        endTime: toHHmm(editing.endTime),
        duration: editing.duration != null && editing.duration !== '' ? Number(editing.duration) : '',
        method: editing.method ?? '',
        venueId: editing.venueId ?? 0,
        meetingLink: editing.meetingLink ?? '',
        trainerId: editing.trainerId ?? 0,
        coTrainerId: editing.coTrainerId ?? 0,
        coordinator: editing.coordinator ?? '',
        maxParticipants: editing.maxParticipants ?? '',
        targetDepartmentId: editing.targetDepartmentId ?? 0,
        targetEmployeeIds: parseIdList(editing.targetEmployeeIds),
        status: editing.status,
        checklistId: editing.checklistId ?? 0,
        mentorId: editing.mentorId ?? 0,
        mentorRole: editing.mentorRole ?? '',
        mentorStartDate: editing.mentorStartDate ? editing.mentorStartDate.slice(0, 10) : '',
        mentorEndDate: editing.mentorEndDate ? editing.mentorEndDate.slice(0, 10) : '',
        mentorOutcome: editing.mentorOutcome ?? '',
        resourceIds: parseIdList(editing.resourceIds),
      }
    : { status: 'PENDING', ...(prefill ?? {}) };

  const today = new Date().toISOString().split('T')[0];
  const kpis = {
    total: kpiRecords.length,
    upcoming: kpiRecords.filter((r) => r.status === 'SCHEDULED' && r.scheduledDate && r.scheduledDate >= today).length,
    completed: kpiRecords.filter((r) => r.status === 'COMPLETED').length,
    cancelled: kpiRecords.filter((r) => r.status === 'CANCELLED').length,
    pending: kpiRecords.filter((r) => r.status === 'PENDING').length,
  };
  const kpiFilterCount = [programFilter, trainerFilter, venueFilter, methodFilter].filter(Boolean).length;
  const kpiMonthLabel = month ? new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : 'All months';
  const kpiScope = `${kpiMonthLabel} · ${kpis.total} session${kpis.total === 1 ? '' : 's'}${kpiFilterCount ? ` · ${kpiFilterCount} filter${kpiFilterCount === 1 ? '' : 's'}` : ''}`;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Classroom Sessions"
        description="Schedule sessions, track checklists and costs, and mark attendance."
        actions={
          <Button variant="primary" onClick={() => { setEditing(null); setPrefill(null); setModalOpen(true); }}>
            + Add Schedule
          </Button>
        }
      />

      <KPIGrid columns={4}>
        <KPICard label="Upcoming" value={kpis.upcoming} tone="info" subtitle={kpiScope} />
        <KPICard label="Completed" value={kpis.completed} tone="success" subtitle={kpis.total ? `${Math.round((kpis.completed / kpis.total) * 100)}% of sessions` : undefined} />
        <KPICard label="Pending" value={kpis.pending} tone="warning" subtitle="Not yet scheduled" />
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
            renderRowActions={(row) =>
              row.status === 'COMPLETED' || row.status === 'CANCELLED' ? null : (
                <Link
                  href={`/learning/nominations?scheduleId=${row.id}`}
                  onClick={(e) => e.stopPropagation()}
                  className="text-xs font-medium hover:underline"
                  style={{ color: 'var(--primary)' }}
                  title="Nominate employees for this session"
                >
                  Nominate
                </Link>
              )
            }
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
                {kpiFilterCount > 0 && (
                  <ResetFiltersButton count={kpiFilterCount} onClick={() => { setProgramFilter(''); setTrainerFilter(''); setVenueFilter(''); setMethodFilter(''); setPage(1); }} />
                )}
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

      {modalOpen && (
        <SessionDrawer
          editing={Boolean(editing)}
          fields={fields}
          initialValues={initialValues}
          onClose={() => { setModalOpen(false); setEditing(null); setPrefill(null); }}
          onSubmit={handleSave}
          onFieldChange={onFieldChange}
          methodCard={methodCard}
        />
      )}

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
          onClose={() => { setAttFor(null); setAttRows([]); setAttNotice(null); setAttError(null); }}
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
          {attError && <Alert tone="danger" className="mb-3">{attError}</Alert>}
          {!attLoading && attWaiting > 0 && (
            <Alert tone="warning" className="mb-3">
              {attWaiting} more {attWaiting === 1 ? 'person is' : 'people are'} nominated but still waiting for approval, so not on this sheet.
              Approve them in <Link href="/approvals/learning/nominations" className="font-medium underline">Approvals → Nomination Approval</Link> to add them.
            </Alert>
          )}

          {attLoading && (
            <div className="flex justify-center py-6">
              <Spinner size={28} />
            </div>
          )}

          {!attLoading && attRows.length === 0 && (
            <EmptyState compact title={attFor.status === 'CANCELLED' ? 'This session was cancelled, so there is no attendance to mark.' : 'No approved nominees for this session yet.'} />
          )}

          {!attLoading && attRows.length > 0 && (() => {
            const count = (st: string) => attRows.filter((r) => r.status === st).length;
            const unmarked = attRows.filter((r) => !r.status).length;
            return (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                <span style={{ color: 'var(--text-secondary)' }}>
                  <b style={{ color: 'var(--text-primary)' }}>{attRows.length}</b> approved ·{' '}
                  <span style={{ color: 'var(--color-success-text)' }}>{count('PRESENT') + count('LATE')} present</span> ·{' '}
                  <span style={{ color: 'var(--color-danger-text)' }}>{count('ABSENT')} absent</span>
                  {count('EXCUSED') > 0 && <> · {count('EXCUSED')} excused</>}
                  {unmarked > 0 && <> · <b style={{ color: 'var(--color-warning-text)' }}>{unmarked} not marked</b></>}
                </span>
                {unmarked > 0 && (
                  <Button size="xs" variant="secondary" onClick={() => { setAttError(null); setAttRows((rows) => rows.map((x) => (x.status ? x : { ...x, status: 'PRESENT' }))); }}>
                    Mark the rest present
                  </Button>
                )}
              </div>
            );
          })()}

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
                      <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={`Attendance for ${r.name}`}>
                        {ATT_STATUSES.map((st) => {
                          const on = r.status === st;
                          const look = ATT_LOOK[st];
                          return (
                            <button
                              key={st}
                              type="button"
                              role="radio"
                              aria-checked={on}
                              onClick={() => { setAttError(null); setAttRows((rows) => rows.map((x, j) => (j === i ? { ...x, status: st } : x))); }}
                              className="rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors"
                              style={on
                                ? { backgroundColor: `var(--color-${look.tone}-bg)`, color: `var(--color-${look.tone}-text)`, borderColor: `var(--color-${look.tone})`, fontWeight: 700 }
                                : { backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)', borderColor: 'var(--border-main)' }}
                            >
                              {look.label}
                            </button>
                          );
                        })}
                      </div>
                      {!r.status && <div className="mt-0.5 text-[10px]" style={{ color: 'var(--color-warning-text)' }}>Not marked</div>}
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

      {resultsFor && (
        <SessionResults session={resultsFor} nameOf={nameOf} onClose={() => setResultsFor(null)} />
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

/* ── Add / Edit session drawer ───────────────────────────────────────────────
 * Same contract as the FormModal it replaced — the page's `fields` (labels,
 * options, info, showIf), initial values, required check, FormSubmitError
 * mapping onto fields, the onFieldChange duration suggestion and the
 * discard-changes prompt — laid out as grouped sections: What · When · Where ·
 * Who · Extras. Mounted only while open, so every open starts from that open's
 * initial values (edit pre-fill, ?programId= prefill or a blank form).
 */
type FormValues = Record<string, FieldValue | undefined>;
type NarrowValues = Record<string, string | number | boolean | undefined>;
const narrowValues = (v: FormValues) => v as NarrowValues;
const isBlank = (v: FieldValue | undefined) => v === undefined || v === null || v === '';
const normalizeValue = (v: FieldValue | undefined) => (isBlank(v) ? '' : typeof v === 'object' ? JSON.stringify(v) : v);

// Every field the drawer places by name; anything else in `fields` is shown under Extras.
const PLACED_FIELDS = new Set([
  'trainingProgramId', 'title',
  'scheduledDate', 'startTime', 'endTime', 'duration',
  'method', 'venueId', 'meetingLink',
  'trainerId', 'coTrainerId', 'coordinator', 'maxParticipants', 'targetDepartmentId', 'targetEmployeeIds',
  'checklistId', 'status', 'resourceIds', 'mentorId', 'mentorRole', 'mentorStartDate', 'mentorEndDate', 'mentorOutcome',
]);

/** "3.25" hours → "3 h 15 m". */
const hoursText = (h: number) => {
  const total = Math.round(h * 60);
  return `${Math.floor(total / 60)} h ${String(total % 60).padStart(2, '0')} m`;
};

function DrawerSection({ tag, title, children }: { tag: string; title: string; children: ReactNode }) {
  return (
    <section className="space-y-4">
      <div className="flex items-center gap-2.5 border-b pb-2.5" style={{ borderColor: 'var(--border-main)' }}>
        <span
          className="rounded-md border px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wider"
          style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
        >
          {tag}
        </span>
        <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h3>
      </div>
      {children}
    </section>
  );
}

interface SessionDrawerProps {
  editing: boolean;
  fields: FieldDef[];
  initialValues: FormValues;
  onClose: () => void;
  onSubmit: (values: Record<string, FieldValue>) => Promise<void>;
  onFieldChange: (name: string, value: string | number | boolean, values: NarrowValues) => NarrowValues | void;
  methodCard: (method: string) => { label: string; sub: string };
}

function SessionDrawer({ editing, fields, initialValues, onClose, onSubmit, onFieldChange, methodCard }: SessionDrawerProps) {
  // What the form opened with — a field's defaultValue fills whatever the initial values left unset.
  const [seeded] = useState<FormValues>(() => {
    let seed = initialValues;
    for (const f of fields) {
      if (f.defaultValue !== undefined && seed[f.name] === undefined) seed = { ...seed, [f.name]: f.defaultValue };
    }
    return seed;
  });
  const [values, setValues] = useState<FormValues>(seeded);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const fieldRefs = useRef<Record<string, HTMLDivElement | null>>({});
  // Latest values for the change handler, so onFieldChange runs as a plain call (not inside a setState updater).
  const valuesRef = useRef<FormValues>(seeded);

  const handleChange = (name: string, value: FieldValue) => {
    const merged = { ...valuesRef.current, [name]: value };
    const suggested = onFieldChange(name, value as string | number | boolean, narrowValues(merged));
    const next = suggested ? { ...merged, ...suggested } : merged;
    valuesRef.current = next;
    setValues(next);
    setErrors((prev) => ({ ...prev, [name]: '' }));
  };

  const dirty = fields.some((f) => normalizeValue(values[f.name]) !== normalizeValue(seeded[f.name]));

  // Every "close without saving" path (backdrop, ×, Cancel, Escape) asks first when something changed.
  const requestClose = useCallback(() => {
    if (submitting) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  }, [submitting, dirty, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !confirmDiscard) requestClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmDiscard, requestClose]);

  const focusField = (name: string | undefined) => {
    if (name) fieldRefs.current[name]?.querySelector<HTMLElement>('input, select, textarea, button')?.focus();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setSubmitError(null);
    const newErrors: Record<string, string> = {};
    for (const f of fields) {
      if (f.showIf && !f.showIf(narrowValues(values))) continue;
      const isRequired = f.required || Boolean(f.requiredIf?.(narrowValues(values)));
      if (!isRequired) continue;
      const v = values[f.name];
      if (isBlank(v) || ((f.type === 'multiselect' || f.type === 'toggles') && Array.isArray(v) && v.length === 0)) {
        newErrors[f.name] = f.type === 'toggles' ? `Pick at least one: ${f.label}` : `${f.label} is required`;
      }
    }
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      setSubmitting(false);
      focusField(fields.find((f) => newErrors[f.name])?.name);
      return;
    }
    try {
      await onSubmit(values as Record<string, FieldValue>);
      onClose();
    } catch (err) {
      if (err instanceof FormSubmitError) {
        const onForm = fields.filter((f) => err.fieldErrors[f.name]);
        const notOnForm = Object.keys(err.fieldErrors).filter((k) => !fields.some((f) => f.name === k));
        setErrors((prev) => ({ ...prev, ...Object.fromEntries(onForm.map((f) => [f.name, `${f.label} ${err.fieldErrors[f.name]}`])) }));
        const parts = [...onForm.map((f) => `${f.label} ${err.fieldErrors[f.name]}`), ...notOnForm.map((k) => `${k} ${err.fieldErrors[k]}`)];
        setSubmitError(`Please correct: ${parts.join('; ')}`);
        focusField(onForm[0]?.name);
      } else {
        setSubmitError(err instanceof Error ? err.message : 'Submission failed');
      }
    } finally {
      setSubmitting(false);
    }
  };

  /** The field's definition when it is on screen for the current values. */
  const shown = (name: string) => {
    const f = fields.find((x) => x.name === name);
    return f && !f.hidden && (!f.showIf || f.showIf(narrowValues(values))) ? f : null;
  };
  const renderField = (name: string, full = false) => {
    const f = shown(name);
    if (!f) return null;
    return (
      <div
        key={name}
        data-field={name}
        ref={(el) => { fieldRefs.current[name] = el; }}
        className={full ? 'sm:col-span-2' : ''}
      >
        <Field
          def={f.requiredIf ? { ...f, required: f.required || f.requiredIf(narrowValues(values)) } : f}
          value={values[name]}
          error={errors[name]}
          onChange={(v) => handleChange(name, v)}
        />
      </div>
    );
  };

  // When — the duration chip shows whether it still matches the times (Auto) or was typed over.
  const s0 = minutesOf(values.startTime);
  const e0 = minutesOf(values.endTime);
  const timesBad = s0 !== null && e0 !== null && e0 <= s0;
  const calcDuration = s0 !== null && e0 !== null && e0 > s0 ? Math.round(((e0 - s0) / 60) * 4) / 4 : null;
  const durationRaw = values.duration;
  const durationNum = (typeof durationRaw === 'number' || typeof durationRaw === 'string') && durationRaw !== '' && !Number.isNaN(Number(durationRaw))
    ? Number(durationRaw)
    : null;
  const durationAuto = calcDuration !== null && durationNum === calcDuration;
  const durationDef = shown('duration');

  // Where — every method the select offered, as radio cards (plus a saved one no longer listed).
  const methodDef = shown('method');
  const methodValue = isBlank(values.method) ? '' : String(values.method);
  const methodOptions = (methodDef?.options ?? []).map((o) => String(o.value));
  if (methodValue && !methodOptions.includes(methodValue)) methodOptions.push(methodValue);
  const venueShown = Boolean(shown('venueId'));
  const linkShown = Boolean(shown('meetingLink'));
  const whereHint = !methodValue
    ? 'Pick a method — online methods ask for a meeting link, in-person ones for a venue.'
    : !linkShown && venueShown
      ? 'The meeting link appears when an online or blended method is picked.'
      : linkShown && !venueShown
        ? 'The venue appears when an in-person or blended method is picked.'
        : null;

  const leftovers = fields.filter((f) => !PLACED_FIELDS.has(f.name));
  const mentorDetails = ['mentorRole', 'mentorStartDate', 'mentorEndDate', 'mentorOutcome'].some((n) => shown(n));

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm" onClick={requestClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="session-drawer-title"
        className="animate-slide-in-right flex h-full w-full max-w-2xl flex-col overflow-hidden shadow-2xl"
        style={{ backgroundColor: 'var(--bg-card)', borderLeft: '1px solid var(--border-main)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-4 border-b px-6 py-5" style={{ borderColor: 'var(--border-main)' }}>
          <div className="min-w-0">
            <span
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[10.5px] font-bold uppercase tracking-wider"
              style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
            >
              <Presentation className="h-3.5 w-3.5" aria-hidden="true" />
              Classroom · Training sessions
            </span>
            <h2 id="session-drawer-title" className="mt-2.5 text-xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              {editing ? 'Edit session' : 'Add session'}
            </h2>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
              Schedule an instructor-led, online or on-the-job session and book its venue and resources.
            </p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-hover)]"
            style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-8 overflow-y-auto px-6 py-6">
            <DrawerSection tag="What" title="Course & session identity">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {renderField('trainingProgramId', true)}
                {renderField('title', true)}
              </div>
            </DrawerSection>

            <DrawerSection tag="When" title="Schedule & duration">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="sm:col-span-3">{renderField('scheduledDate')}</div>
                {renderField('startTime')}
                {renderField('endTime')}
                {durationDef && (
                  <div data-field="duration" ref={(el) => { fieldRefs.current.duration = el; }} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="session-duration" className="form-label mb-0">
                        {durationDef.label}
                        {durationDef.info && <InfoTip text={durationDef.info} label={`About ${durationDef.label}`} />}
                      </label>
                      <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {durationAuto ? 'Calculated' : durationNum !== null ? 'Typed in' : 'From the times'}
                      </span>
                    </div>
                    <div
                      className="flex h-10 items-center gap-2 rounded-lg border px-3"
                      style={{ backgroundColor: 'var(--bg-subtle)', borderColor: errors.duration ? 'var(--color-danger)' : 'var(--border-main)' }}
                    >
                      <Clock className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                      <input
                        id="session-duration"
                        type="number"
                        value={isBlank(durationRaw) ? '' : String(durationRaw)}
                        onChange={(e) => handleChange('duration', e.target.value === '' ? '' : Number(e.target.value))}
                        step={durationDef.step ?? 'any'}
                        min={durationDef.min}
                        max={durationDef.max}
                        placeholder="—"
                        autoComplete="off"
                        className="w-12 min-w-0 flex-1 bg-transparent text-sm font-semibold tabular-nums outline-none"
                        style={{ color: 'var(--text-primary)' }}
                      />
                      {durationNum !== null && (
                        <span className="whitespace-nowrap text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>{hoursText(durationNum)}</span>
                      )}
                      {durationAuto && (
                        <span className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>
                          Auto
                        </span>
                      )}
                    </div>
                    {errors.duration && <span className="form-error mt-0">{errors.duration}</span>}
                  </div>
                )}
              </div>
              <p className="flex items-start gap-2 text-xs" style={{ color: timesBad ? 'var(--color-danger)' : 'var(--text-muted)' }}>
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: timesBad ? 'var(--color-danger)' : 'var(--color-info)' }} aria-hidden="true" />
                {timesBad
                  ? 'End must be after start — change the times before saving.'
                  : 'End must be after start. Duration fills in from the times; a venue or trainer already booked at that time is refused on save.'}
              </p>
            </DrawerSection>

            <DrawerSection tag="Where" title="Delivery method & location">
              {methodDef && (
                <div data-field="method" ref={(el) => { fieldRefs.current.method = el; }}>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="form-label mb-0">
                      {methodDef.label}
                      {methodDef.info && <InfoTip text={methodDef.info} label={`About ${methodDef.label}`} />}
                    </span>
                    {methodValue && (
                      <button type="button" onClick={() => handleChange('method', '')} className="text-xs hover:underline" style={{ color: 'var(--text-muted)' }}>
                        Clear
                      </button>
                    )}
                  </div>
                  <div role="radiogroup" aria-label={methodDef.label} className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    {methodOptions.map((m) => {
                      const on = methodValue === m;
                      const card = methodCard(m);
                      return (
                        <button
                          key={m}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          onClick={() => handleChange('method', m)}
                          className="flex items-start gap-3 rounded-xl border p-3 text-left transition hover:border-[var(--primary)]"
                          style={on
                            ? { borderColor: 'var(--primary)', backgroundColor: 'var(--primary-light)', boxShadow: '0 0 0 1px var(--primary)' }
                            : { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
                        >
                          <span
                            className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2"
                            style={{ borderColor: on ? 'var(--primary)' : 'var(--border-main)' }}
                            aria-hidden="true"
                          >
                            {on && <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--primary)' }} />}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold" style={{ color: on ? 'var(--primary)' : 'var(--text-primary)' }}>{card.label}</span>
                            <span className="block truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>{card.sub}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {renderField('venueId', true)}
                {renderField('meetingLink', true)}
              </div>
              {whereHint && (
                <p
                  className="flex items-center gap-2 rounded-lg border border-dashed px-3 py-2.5 text-xs"
                  style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
                >
                  <Link2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {whereHint}
                </p>
              )}
            </DrawerSection>

            <DrawerSection tag="Who" title="Staffing & target attendees">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {renderField('trainerId')}
                {renderField('coTrainerId')}
                {renderField('coordinator')}
                {renderField('maxParticipants')}
                {renderField('targetDepartmentId', true)}
                {renderField('targetEmployeeIds', true)}
              </div>
            </DrawerSection>

            <DrawerSection tag="Extras" title="Checklist, resources & status">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {renderField('checklistId')}
                {renderField('status')}
                {renderField('resourceIds', true)}
                {leftovers.map((f) => renderField(f.name, f.span === 'full' || f.type === 'textarea' || f.type === 'multiselect'))}
              </div>
              {shown('mentorId') && (
                <div className="space-y-4 rounded-xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                  <p className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    Mentoring <span className="font-normal" style={{ color: 'var(--text-muted)' }}>— only for a mentoring arrangement</span>
                  </p>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {renderField('mentorId', !mentorDetails)}
                    {renderField('mentorRole')}
                    {renderField('mentorStartDate')}
                    {renderField('mentorEndDate')}
                    {renderField('mentorOutcome', true)}
                  </div>
                </div>
              )}
            </DrawerSection>

            {submitError && (
              <div
                className="rounded-xl px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger-text)', border: '1px solid color-mix(in srgb, var(--color-danger) 30%, transparent)' }}
              >
                {submitError}
              </div>
            )}
          </div>

          {/* Footer — pinned below the scrolling sections */}
          <div
            className="flex shrink-0 items-center justify-between gap-3 border-t px-6 py-4"
            style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}
          >
            <span className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
              {dirty && (
                <>
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--color-warning)' }} aria-hidden="true" />
                  Unsaved changes
                </>
              )}
            </span>
            <div className="flex gap-2">
              <button type="button" onClick={requestClose} className="form-btn-cancel cursor-pointer">
                Cancel
              </button>
              <button
                type="submit"
                data-form-action="submit"
                disabled={submitting}
                className="form-btn-save inline-flex cursor-pointer items-center gap-1.5 disabled:opacity-50"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                {submitting ? 'Saving...' : editing ? 'Save changes' : 'Save session'}
              </button>
            </div>
          </div>
        </form>

        <ConfirmDialog
          title="Discard unsaved changes?"
          message="You have changes in this form that haven't been saved. Close it and lose them?"
          confirmLabel="Discard"
          cancelLabel="Keep editing"
          isOpen={confirmDiscard}
          onConfirm={onClose}
          onClose={() => setConfirmDiscard(false)}
        />
      </div>
    </div>,
    document.body,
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
