/**
 * Holiday Master — three tabs:
 * 1. Declared Holidays (existing holiday calendar)
 * 2. Department Weekly Off (Mon-Sun buttons per department, freeze/unfreeze)
 * 3. Yearly Leave Calendar (calendar view with color-coded leave types)
 *
 * UI pass (2026-09): shared Tabs/SectionCard/Alert primitives, department
 * weekly-off rendered as a searchable list of day-chip rows, calendar with
 * year jump + month grid + colored day cells. Endpoints/fields unchanged.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import {
  DataTable, FormModal, PageHeader, Alert, StatusBadge, SectionCard, Tabs, Button, Checkbox, EmptyState, KPICard, KPIGrid, PreviewButton, useToast,
  type Column, type FieldDef } from '@/components/ui';
import { exportBlob, exportToPDF } from '@/lib/export-utils';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { codeField, AUTO_CODE_HELP } from '@/components/ui/codeField';
import { CalendarDays, Landmark, Building2, CalendarClock } from 'lucide-react';

// ─── Shared types ───────────────────────────────────────────────────────

type HolidayType = 'COMPANY' | 'FESTIVAL' | 'GOVERNMENT' | 'OTHER';

interface Holiday {
  id: number;
  date: string;
  name: string;
  holidayType: HolidayType;
  description: string | null;
  companyId: number;
  isActive: boolean;
  deletedAt: string | null;
  company: { id: number; name: string } | null;
}

interface Department {
  id: number;
  code: string;
  name: string;
}

interface DepartmentWeeklyOff {
  id: number;
  departmentId: number;
  weekOffDay: number;
  isFrozen: boolean;
  department: { id: number; code: string; name: string };
}

interface LeaveType {
  id: number;
  code: string;
  name: string;
  color: string;
  description: string | null;
  isActive: boolean;
}

interface YearlyLeaveEntry {
  id: number;
  date: string;
  name: string;
  description: string | null;
  leaveTypeMaster: { id: number; code: string; name: string; color: string };
}

// ─── Constants ──────────────────────────────────────────────────────────

const DAYS_OF_WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const FULL_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** Render order Mon→Sun (the API stores 0=Sunday … 6=Saturday). */
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const HOLIDAY_TYPE_OPTIONS: { label: string; value: HolidayType }[] = [
  { label: 'Company', value: 'COMPANY' },
  { label: 'Festival', value: 'FESTIVAL' },
  { label: 'Government', value: 'GOVERNMENT' },
  { label: 'Other', value: 'OTHER' },
];

const HOLIDAY_TYPE_TONE: Record<HolidayType, 'accent' | 'warning' | 'danger' | 'neutral'> = {
  COMPANY: 'accent',
  FESTIVAL: 'warning',
  GOVERNMENT: 'danger',
  OTHER: 'neutral',
};

// ─── Tab 1: Declared Holidays ───────────────────────────────────────────

/** A row in the merged Declared Holidays view — either a real Holiday record
 * (editable here) or a read-only entry pulled in from the Yearly Leave
 * Calendar tab (managed there; the Yearly Leave Calendar is the source of
 * truth for those dates, so this view mirrors rather than duplicates them). */
interface DeclaredHolidayRow {
  id: number;
  key: string;
  date: string;
  name: string;
  typeLabel: string;
  typeTone: 'accent' | 'warning' | 'danger' | 'neutral';
  typeColor?: string;
  company: string;
  description: string | null;
  isActive: boolean;
  source: 'holiday' | 'yearly';
  holiday?: Holiday;
}

function DeclaredHolidaysTab({ onGoToYearlyCalendar }: { onGoToYearlyCalendar: () => void }) {
  const toast = useToast();
  const [records, setRecords] = useState<Holiday[]>([]);
  const [yearlyEntries, setYearlyEntries] = useState<YearlyLeaveEntry[]>([]);
  const [year, setYear] = usePersistedState('year', new Date().getUTCFullYear());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = usePersistedState('search', '');

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Fetched in full (not the usual small page size) — this view merges
      // in Yearly Leave Calendar entries too, so pagination has to happen
      // client-side across both sources, and the PDF export needs the whole
      // list, not just the visible page.
      const [holidayRes, yearlyRes] = await Promise.all([
        fetch('/api/masters/holidays?limit=1000'),
        fetch(`/api/masters/yearly-leave-calendar?year=${year}`),
      ]);
      if (!holidayRes.ok) throw new Error('Failed to load declared holidays');
      if (!yearlyRes.ok) throw new Error('Failed to load the yearly leave calendar');
      const holidayResp = await holidayRes.json();
      const yearlyResp = await yearlyRes.json();
      setRecords(holidayResp.data);
      setYearlyEntries(yearlyResp.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [year]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const mergedRows: DeclaredHolidayRow[] = useMemo(() => {
    const holidayRows: DeclaredHolidayRow[] = records.map((h) => ({
      id: h.id,
      key: `h-${h.id}`,
      date: h.date,
      name: h.name,
      typeLabel: HOLIDAY_TYPE_OPTIONS.find((o) => o.value === h.holidayType)?.label ?? h.holidayType,
      typeTone: HOLIDAY_TYPE_TONE[h.holidayType] ?? 'neutral',
      company: h.company?.name ?? '—',
      description: h.description,
      isActive: h.isActive,
      source: 'holiday',
      holiday: h,
    }));
    const yearlyRows: DeclaredHolidayRow[] = yearlyEntries.map((e) => ({
      id: e.id,
      key: `y-${e.id}`,
      date: e.date,
      name: e.name,
      typeLabel: e.leaveTypeMaster.name,
      typeTone: 'neutral',
      typeColor: e.leaveTypeMaster.color,
      company: '—',
      description: e.description,
      isActive: true,
      source: 'yearly',
    }));
    const q = search.trim().toLowerCase();
    const all = [...holidayRows, ...yearlyRows]
      .filter((r) => !q || r.name.toLowerCase().includes(q) || r.typeLabel.toLowerCase().includes(q))
      .sort((a, b) => a.date.localeCompare(b.date));
    return all;
  }, [records, yearlyEntries, search]);

  // Real categories only — HOLIDAY_TYPE_OPTIONS is COMPANY/FESTIVAL/GOVERNMENT/
  // OTHER, not the National/Restricted split some HRMS tools use, so the
  // summary counts what the data actually distinguishes.
  const summary = useMemo(() => {
    const companyHolidays = records.filter((h) => h.isActive);
    const government = companyHolidays.filter((h) => h.holidayType === 'GOVERNMENT').length;
    const today = new Date().toISOString().slice(0, 10);
    const upcoming = mergedRows.filter((r) => r.date.slice(0, 10) >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
    const daysAway = upcoming
      ? Math.round((new Date(upcoming.date).getTime() - new Date(today).getTime()) / 86400000)
      : null;
    return {
      total: mergedRows.length,
      government,
      company: companyHolidays.length - government,
      upcoming,
      daysAway,
    };
  }, [records, mergedRows]);

  // One spec for both the PDF download and its in-app preview.
  const holidayPdfOptions = () => ({
    filename: `Declared-Holidays-${year}`,
    title: `Declared Holidays — ${year}`,
    columns: ['Date', 'Day', 'Name'],
    data: mergedRows.map((r) => {
      const d = new Date(r.date);
      return {
        Date: d.toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: '2-digit' }),
        Day: d.toLocaleDateString('en-IN', { weekday: 'long' }),
        Name: r.name,
      };
    }),
  });

  const handleDownloadPdf = () => {
    if (mergedRows.length === 0) {
      toast.error('Nothing to download — no holidays declared for this filter.');
      return;
    }
    exportToPDF(holidayPdfOptions());
  };

  const columns: Column<DeclaredHolidayRow>[] = [
    {
      key: 'date',
      label: 'Date',
      sortable: true,
      render: (row) => {
        const d = new Date(row.date);
        return (
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 flex-col items-center justify-center rounded-md leading-none" style={{ backgroundColor: 'var(--bg-subtle)' }}>
              <span className="text-[9px] font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>{d.toLocaleDateString(undefined, { month: 'short' })}</span>
              <span className="text-sm font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.getUTCDate()}</span>
            </div>
            <div className="leading-tight">
              <div className="text-xs tabular-nums">{d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: '2-digit' })}</div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{d.toLocaleDateString(undefined, { weekday: 'long' })}</div>
            </div>
          </div>
        );
      },
    },
    { key: 'name', label: 'Name', className: 'font-medium' },
    {
      key: 'typeLabel',
      label: 'Type',
      render: (row) =>
        row.typeColor ? (
          <StatusBadge color={row.typeColor}>{row.typeLabel}</StatusBadge>
        ) : (
          <StatusBadge tone={row.typeTone} dot>{row.typeLabel}</StatusBadge>
        ),
    },
    {
      key: 'source',
      label: 'Source',
      render: (row) => (
        <StatusBadge tone={row.source === 'yearly' ? 'accent' : 'neutral'}>
          {row.source === 'yearly' ? 'Yearly Leave Calendar' : 'Company Holiday'}
        </StatusBadge>
      ),
    },
    { key: 'description', label: 'Description', render: (row) => <span style={{ color: row.description ? undefined : 'var(--text-muted)' }}>{row.description ?? '—'}</span> },
    {
      key: 'isActive',
      label: 'Status',
      render: (row) =>
        row.source === 'yearly' ? (
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>—</span>
        ) : (
          <StatusBadge tone={row.isActive ? 'success' : 'danger'} dot>{row.isActive ? 'Active' : 'Inactive'}</StatusBadge>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      <KPIGrid columns={4}>
        <KPICard label="Total Holidays" value={summary.total} tone="info" icon={<CalendarDays />} subtitle={`For ${year}, across sources`} />
        <KPICard label="Government Holidays" value={summary.government} tone="danger" icon={<Landmark />} subtitle="Statutory closures" />
        <KPICard label="Company Holidays" value={summary.company} tone="accent" icon={<Building2 />} subtitle="Festival + company-declared" />
        <KPICard
          label="Upcoming Holiday"
          value={summary.upcoming ? summary.upcoming.name : '—'}
          tone="success"
          icon={<CalendarClock />}
          subtitle={
            summary.upcoming
              ? `${new Date(summary.upcoming.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} · in ${summary.daysAway} day${summary.daysAway === 1 ? '' : 's'}`
              : 'None scheduled'
          }
        />
      </KPIGrid>

      <SectionCard
      title="Declared Holidays"
      description="A read-only view of every holiday. Declare a new holiday on the Yearly Leave Calendar tab — it appears here automatically and drives attendance status, OT eligibility and comp-off."
      count={loading ? undefined : mergedRows.length}
      actions={
        <div className="flex items-center gap-2">
          <select
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="rounded-lg border px-2 py-1.5 text-xs focus:outline-none focus:ring-2"
            style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
          >
            {Array.from({ length: 5 }, (_, i) => new Date().getUTCFullYear() - 2 + i).map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
          <PreviewButton
            disabled={mergedRows.length === 0}
            source={() => exportBlob({ ...holidayPdfOptions(), format: 'pdf' }).then((f) => f.blob)}
            title={`Declared Holidays — ${year}`}
            fileName={`Declared-Holidays-${year}.pdf`}
          />
          <Button size="sm" onClick={handleDownloadPdf}>Download PDF</Button>
        </div>
      }
      flush
    >
      {error ? (
        <Alert tone="danger" className="m-4">
          <div className="flex items-center justify-between gap-3">
            <span>{error}</span>
            <Button size="xs" onClick={fetchData}>Retry</Button>
          </div>
        </Alert>
      ) : (
        <DataTable
          variant="card"
          columns={columns}
          data={mergedRows}
          rowKey={(row) => row.key}
          loading={loading}
          searchValue={search}
          searchPlaceholder="Search holidays…"
          onSearchChange={setSearch}
          renderRowActions={(row) =>
            row.source === 'holiday' ? (
              <span className="whitespace-nowrap text-xs" style={{ color: 'var(--text-muted)' }}>View only</span>
            ) : (
              <button
                onClick={onGoToYearlyCalendar}
                title="Managed on the Yearly Leave Calendar tab"
                className="whitespace-nowrap text-xs font-medium hover:underline"
                style={{ color: 'var(--primary)' }}
              >
                Edit in calendar →
              </button>
            )
          }
          emptyMessage="No holidays declared yet."
        />
      )}
      </SectionCard>
    </div>
  );
}

// ─── Tab 2: Department Weekly Off ───────────────────────────────────────

function DepartmentWeeklyOffTab() {
  const toast = useToast();
  const [departments, setDepartments] = useState<Department[]>([]);
  const [configs, setConfigs] = useState<DepartmentWeeklyOff[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [onlyWithOff, setOnlyWithOff] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [deptRes, configRes] = await Promise.all([
        fetch('/api/masters/departments?limit=100'),
        fetch('/api/masters/department-weekly-off'),
      ]);
      if (!deptRes.ok) throw new Error('Failed to load departments');
      if (!configRes.ok) throw new Error('Failed to load weekly-off configuration');
      const deptJson = await deptRes.json();
      const configJson = await configRes.json();
      setDepartments(deptJson.data ?? []);
      setConfigs(configJson.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const toggleDay = async (deptId: number, day: number) => {
    setBusyKey(`${deptId}-${day}`);
    try {
      const res = await fetch('/api/masters/department-weekly-off', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ departmentId: deptId, weekOffDay: day, isFrozen: true }),
      });
      if (!res.ok) {
        const err = await res.json();
        toast.error(err.error ?? 'Failed to toggle');
        return;
      }
      await fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed');
    } finally {
      setBusyKey(null);
    }
  };

  const removeDay = async (id: number, deptId: number, day: number) => {
    setBusyKey(`${deptId}-${day}`);
    try {
      const res = await fetch('/api/masters/department-weekly-off', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) {
        const err = await res.json();
        toast.error(err.error ?? 'Failed to remove');
        return;
      }
      await fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed');
    } finally {
      setBusyKey(null);
    }
  };

  const configByDept = useMemo(() => {
    const m = new Map<number, DepartmentWeeklyOff[]>();
    for (const c of configs) {
      if (!m.has(c.departmentId)) m.set(c.departmentId, []);
      m.get(c.departmentId)!.push(c);
    }
    return m;
  }, [configs]);

  const filteredDepts = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = q ? departments.filter((d) => `${d.code} ${d.name}`.toLowerCase().includes(q)) : departments;
    if (onlyWithOff) list = list.filter((d) => configByDept.has(d.id));
    return list;
  }, [departments, search, onlyWithOff, configByDept]);

  const configuredCount = configByDept.size;

  return (
    <div className="space-y-4">
      <KPIGrid columns={3}>
        <KPICard label="Departments" value={departments.length} tone="info" icon={<Building2 />} />
        <KPICard label="With Weekly Off Set" value={configuredCount} tone="success" icon={<CalendarDays />} />
        <KPICard
          label="No Weekly Off"
          value={Math.max(0, departments.length - configuredCount)}
          subtitle="nothing picked → every day is working"
          tone={departments.length - configuredCount > 0 ? 'warning' : 'success'}
          icon={<CalendarClock />}
        />
      </KPIGrid>

      <SectionCard
        title="Department Weekly Off"
        description="Click a day to make it the weekly off for that department; click again to remove it. Only the days you pick are off: a department with no day picked has no weekly off. Employees who work on their weekly off get OT and can claim comp-off."
        count={loading ? undefined : filteredDepts.length}
        flush
        actions={
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
              <Checkbox
                checked={onlyWithOff}
                onChange={setOnlyWithOff}
              />
              With weekly off only
            </label>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter departments…"
              className="w-48 rounded-lg border px-3 py-1.5 text-xs focus:outline-none focus:ring-2"
              style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
            />
          </div>
        }
      >
        {error ? (
          <Alert tone="danger" className="m-4">
            <div className="flex items-center justify-between gap-3">
              <span>{error}</span>
              <Button size="xs" onClick={fetchData}>Retry</Button>
            </div>
          </Alert>
        ) : (
        <>
        {/* Column headers */}
        <div className="hidden items-center gap-3 border-b px-4 py-2 lg:flex" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-hover)' }}>
          <div className="w-64 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Department</div>
          <div className="grid flex-1 grid-cols-7 gap-1.5">
            {DAY_ORDER.map((d) => (
              <div key={d} className="text-center text-[11px] font-semibold uppercase tracking-wide" style={{ color: d === 0 || d === 6 ? 'var(--text-muted)' : 'var(--text-muted)' }}>{DAYS_OF_WEEK[d]}</div>
            ))}
          </div>
          <div className="w-48 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Effective weekly off</div>
        </div>

        {loading ? (
          <div className="px-4 py-10 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</div>
        ) : filteredDepts.length === 0 ? (
          <EmptyState title="No departments" description={search ? 'No department matches your filter.' : 'Create departments in the Department master first.'} />
        ) : (
          <ul className="divide-y" style={{ borderColor: 'var(--border-main)' }}>
            {filteredDepts.map((dept) => {
              const deptConfigs = configByDept.get(dept.id) ?? [];
              const daysSet = new Set(deptConfigs.map((c) => c.weekOffDay));
              return (
                <li key={dept.id} className="flex flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center" style={{ borderColor: 'var(--border-main)' }}>
                  <div className="lg:w-64 min-w-0 leading-tight">
                    <div className="truncate text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{dept.name}</div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{dept.code}</div>
                  </div>

                  <div className="grid flex-1 grid-cols-7 gap-1.5">
                    {DAY_ORDER.map((day) => {
                      const cfg = deptConfigs.find((c) => c.weekOffDay === day);
                      const active = !!cfg;
                      const busy = busyKey === `${dept.id}-${day}`;
                      return (
                        <button
                          key={day}
                          type="button"
                          disabled={busy}
                          onClick={() => (active ? removeDay(cfg!.id, dept.id, day) : toggleDay(dept.id, day))}
                          className="flex h-9 flex-col items-center justify-center rounded-md border text-[11px] font-semibold transition hover:brightness-95 disabled:opacity-50"
                          style={{
                            backgroundColor: active ? 'var(--color-warning)' : 'var(--bg-card)',
                            color: active ? '#1f1400' : 'var(--text-primary)',
                            borderColor: active ? 'var(--color-warning)' : 'var(--border-main)',
                          }}
                          title={active ? `Weekly off — click to remove ${FULL_DAYS[day]}` : `Click to set ${FULL_DAYS[day]} as weekly off`}
                          aria-pressed={active}
                        >
                          <span className="lg:hidden">{DAYS_OF_WEEK[day]}</span>
                          <span className="hidden lg:inline">{active ? '✓' : DAYS_OF_WEEK[day].charAt(0)}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="lg:w-48">
                    {daysSet.size > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {DAY_ORDER.filter((d) => daysSet.has(d)).map((d) => (
                          <StatusBadge key={d} tone="warning" dot>{FULL_DAYS[d]}</StatusBadge>
                        ))}
                      </div>
                    ) : (
                      <StatusBadge tone="neutral" title="No day picked — this department works every day of the week">No weekly off</StatusBadge>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        </>
        )}
      </SectionCard>
    </div>
  );
}

// ─── Tab 3: Yearly Leave Calendar ────────────────────────────────────────

function YearlyLeaveCalendarTab() {
  const toast = useToast();
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [entries, setEntries] = useState<YearlyLeaveEntry[]>([]);
  // Holidays declared on the Declared Holidays tab — shown on this calendar too, read-only.
  const [declared, setDeclared] = useState<Holiday[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [year, setYear] = useState(new Date().getUTCFullYear());
  const [month, setMonth] = useState(new Date().getUTCMonth());
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [ltModalOpen, setLtModalOpen] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ltRes, calRes, declaredRes] = await Promise.all([
        fetch('/api/masters/leave-types'),
        fetch(`/api/masters/yearly-leave-calendar?year=${year}`),
        fetch('/api/masters/holidays?limit=1000'),
      ]);
      if (!ltRes.ok) throw new Error('Failed to load leave types');
      if (!calRes.ok) throw new Error('Failed to load the yearly leave calendar');
      const ltJson = await ltRes.json();
      const calJson = await calRes.json();
      setLeaveTypes(ltJson.data ?? []);
      setEntries(calJson.data ?? []);
      // Declared holidays are secondary here — if that call fails the calendar still works.
      setDeclared(declaredRes.ok ? ((await declaredRes.json()).data ?? []) : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [year]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Declared holidays for dates that have no Yearly Leave entry of their own
  // (when both exist for a date, the colour-coded yearly entry wins).
  const declaredMap = useMemo(() => {
    const m = new Map<string, Holiday>();
    declared.filter((h) => h.isActive && h.date.slice(0, 4) === String(year)).forEach((h) => m.set(h.date.slice(0, 10), h));
    entries.forEach((e) => m.delete(e.date.slice(0, 10)));
    return m;
  }, [declared, entries, year]);

  const entryMap = useMemo(() => {
    const m = new Map<string, YearlyLeaveEntry>();
    entries.forEach((e) => m.set(e.date.slice(0, 10), e));
    return m;
  }, [entries]);

  const countByType = useMemo(() => {
    const m = new Map<number, number>();
    entries.forEach((e) => m.set(e.leaveTypeMaster.id, (m.get(e.leaveTypeMaster.id) ?? 0) + 1));
    return m;
  }, [entries]);

  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const firstDayOfMonth = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const calendarDays: (number | null)[] = [
    ...Array(firstDayOfMonth).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (calendarDays.length % 7 !== 0) calendarDays.push(null);
  const todayStr = new Date().toISOString().slice(0, 10);

  const monthEntries = useMemo(
    () => entries.filter((e) => { const d = new Date(e.date); return d.getUTCFullYear() === year && d.getUTCMonth() === month; }),
    [entries, year, month],
  );

  const monthDeclared = useMemo(
    () => Array.from(declaredMap.values()).filter((h) => new Date(h.date).getUTCMonth() === month).sort((a, b) => a.date.localeCompare(b.date)),
    [declaredMap, month],
  );

  const handleDateClick = (day: number | null) => {
    if (day === null) return;
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const declaredHoliday = declaredMap.get(dateStr);
    if (declaredHoliday) {
      toast.info(`${declaredHoliday.name} is a declared holiday — edit it on the Declared Holidays tab.`);
      return;
    }
    setSelectedDate(dateStr);
  };

  const handleSaveEntry = async (values: Record<string, string | number | boolean>) => {
    if (!selectedDate) return;
    const res = await fetch('/api/masters/yearly-leave-calendar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: selectedDate, leaveTypeMasterId: values.leaveTypeMasterId, name: values.name }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Failed to save');
    }
    toast.success(`Saved leave entry for ${new Date(selectedDate).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`);
    setSelectedDate(null);
    fetchData();
  };

  const handleDeleteEntry = async (id: number) => {
    try {
      const res = await fetch('/api/masters/yearly-leave-calendar', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) {
        const err = await res.json();
        toast.error(err.error ?? 'Failed to delete');
        return;
      }
      toast.success('Leave entry deleted');
      setSelectedDate(null);
      fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed');
    }
  };

  const handleCreateLeaveType = async (values: Record<string, string | number | boolean>) => {
    const res = await fetch('/api/masters/leave-types', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...values, code: String(values.code ?? '').trim().toUpperCase(), description: values.description || null }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Failed to create leave type');
    }
    toast.success(`Leave type "${values.name}" created`);
    setLtModalOpen(false);
    fetchData();
  };

  const goPrevMonth = () => { if (month === 0) { setMonth(11); setYear(year - 1); } else setMonth(month - 1); };
  const goNextMonth = () => { if (month === 11) { setMonth(0); setYear(year + 1); } else setMonth(month + 1); };
  const navBtn = 'inline-flex h-8 w-8 items-center justify-center rounded-md border text-sm transition hover:brightness-95';
  const selectedEntry = selectedDate ? entryMap.get(selectedDate) : undefined;

  const leaveEntryFields: FieldDef[] = [
    { name: 'leaveTypeMasterId', label: 'Leave Type', type: 'select', required: true, options: leaveTypes.map((lt) => ({ label: `${lt.name} (${lt.code})`, value: lt.id })) },
    { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'e.g. Independence Day' },
  ];

  const leaveTypeFields: FieldDef[] = [
    // A typed code (NH, CL …) is kept; a blank one is assigned by the server (LV001…).
    codeField({ helpText: `e.g. NH. ${AUTO_CODE_HELP}` }),
    { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'National Holiday' },
    { name: 'color', label: 'Colour', type: 'color', span: 'full' },
    { name: 'description', label: 'Description', type: 'text', placeholder: 'Optional' },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_320px]">
        {/* Calendar */}
        <SectionCard flush>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>
            <div className="flex items-center gap-2">
              <button onClick={() => setYear(year - 1)} className={navBtn} style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }} aria-label="Previous year">«</button>
              <button onClick={goPrevMonth} className={navBtn} style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }} aria-label="Previous month">‹</button>
              <span className="min-w-[170px] text-center text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{MONTH_NAMES[month]} {year}</span>
              <button onClick={goNextMonth} className={navBtn} style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }} aria-label="Next month">›</button>
              <button onClick={() => setYear(year + 1)} className={navBtn} style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }} aria-label="Next year">»</button>
              <Button size="sm" onClick={() => { const n = new Date(); setYear(n.getUTCFullYear()); setMonth(n.getUTCMonth()); }}>Today</Button>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge tone="accent">{entries.length} leave days in {year}</StatusBadge>
              <Button variant="primary" size="sm" onClick={() => setLtModalOpen(true)}>+ Leave Type</Button>
            </div>
          </div>

          {error ? (
            <Alert tone="danger" className="m-4">
              <div className="flex items-center justify-between gap-3">
                <span>{error}</span>
                <Button size="xs" onClick={fetchData}>Retry</Button>
              </div>
            </Alert>
          ) : loading ? (
            <div className="px-4 py-10 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Loading calendar…</div>
          ) : (
            <div className="p-3">
              <div className="grid grid-cols-7 gap-1.5">
                {DAYS_OF_WEEK.map((d, i) => (
                  <div key={d} className="py-1 text-center text-[11px] font-semibold uppercase tracking-wide" style={{ color: i === 0 || i === 6 ? 'var(--color-danger)' : 'var(--text-muted)' }}>{d}</div>
                ))}
                {calendarDays.map((day, idx) => {
                  if (day === null) return <div key={`e${idx}`} className="h-20 rounded-lg" style={{ backgroundColor: 'var(--bg-subtle)', opacity: 0.5 }} />;
                  const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                  const entry = entryMap.get(dateStr);
                  const declaredHoliday = declaredMap.get(dateStr);
                  const isToday = dateStr === todayStr;
                  const dow = idx % 7;
                  const isWeekend = dow === 0 || dow === 6;
                  const color = entry?.leaveTypeMaster.color;
                  return (
                    <button
                      key={dateStr}
                      type="button"
                      onClick={() => handleDateClick(day)}
                      title={entry ? `${entry.name} · ${entry.leaveTypeMaster.name}` : declaredHoliday ? `${declaredHoliday.name} · Declared holiday` : 'Click to mark as yearly leave'}
                      className="group relative flex h-20 flex-col rounded-lg border p-1.5 text-left transition hover:shadow-md"
                      style={{
                        backgroundColor: color ? `${color}1f` : declaredHoliday ? 'var(--primary-light)' : isWeekend ? 'var(--bg-subtle)' : 'var(--bg-card)',
                        borderColor: isToday ? 'var(--primary)' : color ? `${color}66` : declaredHoliday ? 'var(--primary)' : 'var(--border-main)',
                        boxShadow: isToday ? '0 0 0 1px var(--primary) inset' : undefined,
                      }}
                    >
                      <span
                        className="inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums"
                        style={{
                          backgroundColor: isToday ? 'var(--primary)' : 'transparent',
                          color: isToday ? '#fff' : isWeekend && !color ? 'var(--color-danger)' : 'var(--text-primary)',
                        }}
                      >
                        {day}
                      </span>
                      {entry && (
                        <span className="mt-auto flex items-center gap-1 overflow-hidden rounded-md px-1.5 py-0.5 text-[11px] font-semibold leading-tight" style={{ backgroundColor: color, color: '#fff' }}>
                          <span className="truncate">{entry.name}</span>
                        </span>
                      )}
                      {!entry && declaredHoliday && (
                        <span className="mt-auto flex items-center gap-1 overflow-hidden rounded-md px-1.5 py-0.5 text-[11px] font-semibold leading-tight" style={{ backgroundColor: 'var(--primary)', color: '#fff' }}>
                          <span className="truncate">{declaredHoliday.name}</span>
                        </span>
                      )}
                      {!entry && !declaredHoliday && (
                        <span className="mt-auto hidden text-[10px] group-hover:block" style={{ color: 'var(--text-muted)' }}>+ add</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </SectionCard>

        {/* Side panel: legend + month list */}
        <div className="space-y-4">
          <SectionCard title="Leave Types" description="Each type has its own colour on the calendar." count={leaveTypes.length}>
            {leaveTypes.length === 0 ? (
              <EmptyState compact title="No leave types yet" description="Create one to start marking dates." action={<Button size="sm" variant="primary" onClick={() => setLtModalOpen(true)}>+ Leave Type</Button>} />
            ) : (
              <ul className="space-y-2">
                {leaveTypes.map((lt) => (
                  <li key={lt.id} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="h-3.5 w-3.5 shrink-0 rounded-sm" style={{ backgroundColor: lt.color }} />
                      <div className="min-w-0 leading-tight">
                        <div className="truncate text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{lt.name}</div>
                        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{lt.code}{lt.description ? ` · ${lt.description}` : ''}</div>
                      </div>
                    </div>
                    <StatusBadge color={lt.color}>{countByType.get(lt.id) ?? 0} days</StatusBadge>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          <SectionCard title={`${MONTH_NAMES[month]} ${year}`} description="Leave entries in the selected month." count={monthEntries.length + monthDeclared.length} flush>
            {monthEntries.length === 0 && monthDeclared.length === 0 ? (
              <EmptyState compact title="No leave this month" description="Click a date on the calendar to add one." />
            ) : (
              <ul className="divide-y" style={{ borderColor: 'var(--border-main)' }}>
                {monthEntries.map((e) => {
                  const d = new Date(e.date);
                  return (
                    <li key={e.id} className="flex items-center justify-between gap-2 px-4 py-2.5" style={{ borderColor: 'var(--border-main)' }}>
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex h-9 w-9 shrink-0 flex-col items-center justify-center rounded-md text-white leading-none" style={{ backgroundColor: e.leaveTypeMaster.color }}>
                          <span className="text-[9px] font-semibold uppercase opacity-90">{d.toLocaleDateString(undefined, { weekday: 'short' })}</span>
                          <span className="text-sm font-bold tabular-nums">{d.getUTCDate()}</span>
                        </div>
                        <div className="min-w-0 leading-tight">
                          <div className="truncate text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{e.name}</div>
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{e.leaveTypeMaster.name}</div>
                        </div>
                      </div>
                      <Button variant="ghost" size="xs" onClick={() => handleDeleteEntry(e.id)} style={{ color: 'var(--color-danger)' }}>Delete</Button>
                    </li>
                  );
                })}
                {monthDeclared.map((h) => {
                  const d = new Date(h.date);
                  return (
                    <li key={`d-${h.id}`} className="flex items-center justify-between gap-2 px-4 py-2.5" style={{ borderColor: 'var(--border-main)' }}>
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex h-9 w-9 shrink-0 flex-col items-center justify-center rounded-md text-white leading-none" style={{ backgroundColor: 'var(--primary)' }}>
                          <span className="text-[9px] font-semibold uppercase opacity-90">{d.toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })}</span>
                          <span className="text-sm font-bold tabular-nums">{d.getUTCDate()}</span>
                        </div>
                        <div className="min-w-0 leading-tight">
                          <div className="truncate text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{h.name}</div>
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Declared holiday · edit on Declared Holidays</div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </SectionCard>
        </div>
      </div>

      {/* Date entry modal */}
      <FormModal
        title={
          selectedDate
            ? `${selectedEntry ? 'Edit' : 'Mark'} Leave Day — ${new Date(selectedDate).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`
            : 'Mark Leave Day'
        }
        fields={leaveEntryFields}
        initialValues={{
          leaveTypeMasterId: selectedEntry?.leaveTypeMaster.id ?? leaveTypes[0]?.id,
          name: selectedEntry?.name ?? '',
        }}
        isOpen={selectedDate !== null}
        onClose={() => setSelectedDate(null)}
        onSubmit={handleSaveEntry}
        submitLabel={selectedEntry ? 'Update' : 'Save'}
        layout="two-column"
      >
        {leaveTypes.length === 0 && <Alert tone="warning">Create a leave type first using “+ Leave Type”.</Alert>}
        {selectedEntry && (
          <button
            type="button"
            onClick={() => handleDeleteEntry(selectedEntry.id)}
            className="text-xs font-medium hover:underline"
            style={{ color: 'var(--color-danger)' }}
          >
            Remove this leave day
          </button>
        )}
      </FormModal>

      {/* Leave type create modal */}
      <FormModal
        title="New Leave Type"
        fields={leaveTypeFields}
        initialValues={{ color: '#3b82f6' }}
        isOpen={ltModalOpen}
        onClose={() => setLtModalOpen(false)}
        onSubmit={handleCreateLeaveType}
        submitLabel="Create"
        layout="two-column"
      />
    </div>
  );
}

// ─── Main page with tabs ────────────────────────────────────────────────

type HolidayTab = 'holidays' | 'weeklyOff' | 'leaveCalendar';

/** What each tab is for and how it relates to the others — shown under the
 * tab strip so it's clear up front why the same date can show up in two
 * places, instead of only discovering that while editing. */
const TAB_DESCRIPTION: Record<HolidayTab, string> = {
  holidays: 'Read-only list of holidays that apply to every employee. Holidays are declared on the Yearly Leave Calendar tab and show up here automatically.',
  weeklyOff: "Each department's day(s) off, set independently of the holiday calendar. Only the days picked are off; a department with no day picked has no weekly off.",
  leaveCalendar: 'Where holidays are declared: colour-coded calendar for dates that need a specific leave type (festival, government, etc.). Anything added here appears on Declared Holidays.',
};

export default function HolidaysPage() {
  const [tab, setTab] = usePersistedState<HolidayTab>('tab', 'holidays');

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Workforce" />
      <PageHeader
        eyebrow="Masters · Time & Attendance"
        title="Holiday Master"
        description="Declared holidays, department-wise weekly offs and the colour-coded yearly leave calendar — all of which drive attendance status, OT eligibility and comp-off."
      />

      <Tabs<HolidayTab>
        tabs={[
          { key: 'holidays', label: 'Declared Holidays' },
          { key: 'weeklyOff', label: 'Department Weekly Off' },
          { key: 'leaveCalendar', label: 'Yearly Leave Calendar' },
        ]}
        active={tab}
        onChange={setTab}
      />
      <p className="-mt-2 text-sm" style={{ color: 'var(--text-muted)' }}>{TAB_DESCRIPTION[tab]}</p>

      {tab === 'holidays' && <DeclaredHolidaysTab onGoToYearlyCalendar={() => setTab('leaveCalendar')} />}
      {tab === 'weeklyOff' && <DepartmentWeeklyOffTab />}
      {tab === 'leaveCalendar' && <YearlyLeaveCalendarTab />}
    </div>
  );
}
