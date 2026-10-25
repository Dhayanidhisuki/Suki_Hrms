'use client';

import { useEffect, useMemo, useState } from 'react';
import { Building2, CalendarDays, Clock, Info, Network, RotateCcw, User } from 'lucide-react';
import { SearchableSelect } from '@/components/ui';
import type { FieldOption } from '@/components/ui';
import {
  activeOrgFilters,
  datePresets,
  isoDate,
  useOrgMatcher,
  type DashboardFilters,
  type GlobalFilterKey,
} from './useDashboardFilters';

interface ShiftOption {
  id: number;
  name: string;
  code?: string;
}

let shiftCache: ShiftOption[] | null = null;

/** Shift masters for the Shift slicer. Empty when the caller can't read masters. */
function useShiftOptions(): ShiftOption[] {
  const [shifts, setShifts] = useState<ShiftOption[]>(shiftCache ?? []);
  useEffect(() => {
    if (shiftCache) return;
    let cancelled = false;
    fetch('/api/masters/shift-masters?limit=500')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((json: { data?: ShiftOption[] }) => {
        shiftCache = (json.data ?? []).map((s) => ({ id: s.id, name: s.name, code: s.code }));
        if (!cancelled) setShifts(shiftCache);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  return shifts;
}

const FILTER_LABEL: Record<GlobalFilterKey, string> = {
  date: 'Date',
  unit: 'Unit',
  department: 'Department',
  shift: 'Shift',
  employee: 'Employee',
};

function Slot({ icon: Icon, label, children, width = 'w-44' }: { icon: typeof Building2; label: string; children: React.ReactNode; width?: string }) {
  return (
    <label className={`flex min-w-0 flex-col gap-1 ${width}`}>
      <span className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
        <Icon size={12} aria-hidden="true" />
        {label}
      </span>
      {children}
    </label>
  );
}

/**
 * The global slicer row shared by every Dashboard page: Date (a From–To
 * range with quick picks), Unit, Department, Shift and Employee. Unit / Department /
 * Employee options come from the employee directory, so they list only what
 * the viewer is allowed to see. Picking a unit, department or shift narrows
 * the Employee list to match.
 */
export function DashboardFilterBar({
  filters,
  setFilter,
  setRange,
  reset,
}: {
  filters: DashboardFilters;
  setFilter: (key: 'from' | 'to' | 'unit' | 'department' | 'shift' | 'employee', value: string) => void;
  setRange: (from: string, to: string) => void;
  reset: () => void;
}) {
  const { dir, matchOrg } = useOrgMatcher({ ...filters, employee: '' });
  const shifts = useShiftOptions();

  const { units, departments, employees } = useMemo(() => {
    // id → name, from the placements the viewer can see.
    const u = new Map<number, string>();
    const d = new Map<number, string>();
    for (const e of dir.byId.values()) {
      if (e.unitId != null) u.set(e.unitId, e.unit);
      if (e.departmentId != null) d.set(e.departmentId, e.department);
    }
    const emps: FieldOption[] = [...dir.byId.values()]
      .filter((e) => matchOrg(e))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((e) => ({ value: String(e.id), label: `${e.name} · ${e.employeeCode}` }));
    const sorted = (m: Map<number, string>) =>
      [...m.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => ({ value: String(id), label: name }));
    return { units: sorted(u), departments: sorted(d), employees: emps };
  }, [dir, matchOrg]);

  const shiftOptions = useMemo<FieldOption[]>(() => {
    if (shifts.length) return shifts.map((s) => ({ value: String(s.id), label: s.code ? `${s.name} (${s.code})` : s.name }));
    // No masters access: fall back to the shift ids actually assigned.
    const ids = new Set<number>();
    for (const e of dir.byId.values()) if (e.shiftId != null) ids.add(e.shiftId);
    return [...ids].sort((a, b) => a - b).map((id) => ({ value: String(id), label: `Shift #${id}` }));
  }, [shifts, dir]);

  const presets = datePresets();
  const preset = presets.find((p) => p.from === filters.from && p.to === filters.to)?.key ?? 'custom';
  const presetOptions: FieldOption[] = [...presets.map((p) => ({ value: p.key, label: p.label })), { value: 'custom', label: 'Custom range' }];
  const anySet = activeOrgFilters(filters).length > 0 || preset !== 'month';
  const today = isoDate(new Date());

  return (
    <div
      className="sticky top-0 z-20 rounded-2xl border p-3 shadow-sm"
      style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
      role="search"
      aria-label="Dashboard filters"
    >
      <div className="flex flex-wrap items-end gap-3">
        <Slot icon={CalendarDays} label={FILTER_LABEL.date} width="w-[26rem] max-w-full">
          <div className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2">
            <SearchableSelect
              value={preset}
              options={presetOptions}
              onChange={(v) => {
                const p = presets.find((x) => x.key === v);
                if (p) setRange(p.from, p.to);
              }}
              placeholder="Range"
            />
            <input
              type="date"
              aria-label="From date"
              className="form-control h-9 min-w-0"
              value={filters.from}
              max={filters.to}
              onChange={(e) => { if (e.target.value) setRange(e.target.value, filters.to); }}
            />
            <input
              type="date"
              aria-label="To date"
              className="form-control h-9 min-w-0"
              value={filters.to}
              min={filters.from}
              max={today}
              onChange={(e) => { if (e.target.value) setRange(filters.from, e.target.value); }}
            />
          </div>
        </Slot>
        <Slot icon={Building2} label={FILTER_LABEL.unit}>
          <SearchableSelect value={filters.unit} options={units} onChange={(v) => setFilter('unit', String(v))} placeholder="All units" />
        </Slot>
        <Slot icon={Network} label={FILTER_LABEL.department}>
          <SearchableSelect value={filters.department} options={departments} onChange={(v) => setFilter('department', String(v))} placeholder="All departments" />
        </Slot>
        <Slot icon={Clock} label={FILTER_LABEL.shift}>
          <SearchableSelect value={filters.shift} options={shiftOptions} onChange={(v) => setFilter('shift', String(v))} placeholder="All shifts" />
        </Slot>
        <Slot icon={User} label={FILTER_LABEL.employee} width="w-56">
          <SearchableSelect value={filters.employee} options={employees} onChange={(v) => setFilter('employee', String(v))} placeholder="All employees" typeToSearch />
        </Slot>
        {anySet && (
          <button
            type="button"
            onClick={reset}
            className="flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition hover:bg-[var(--bg-hover)]"
            style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
          >
            <RotateCcw size={13} aria-hidden="true" />
            Reset
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * One line under a section's title saying which active global filters the
 * section can't follow (its data comes from an endpoint that only reports
 * company- or department-level figures). Renders nothing when every active
 * filter applies, so an unfiltered view stays clean.
 */
export function FilterScopeNote({
  filters,
  applies,
  partial,
  monthly = false,
}: {
  filters: DashboardFilters;
  /** The global filters this section honours everywhere. */
  applies: GlobalFilterKey[];
  /** Filters honoured by only part of the section, e.g. its per-employee table. */
  partial?: { keys: GlobalFilterKey[]; where: string };
  /** The section shows one month at a time (whole year falls back to a single month). */
  monthly?: boolean;
}) {
  const active = activeOrgFilters(filters);
  const partly = active.filter((k) => !applies.includes(k) && partial?.keys.includes(k));
  const ignored = active.filter((k) => !applies.includes(k) && !partial?.keys.includes(k));
  const notes: string[] = [];
  if (partly.length && partial) {
    notes.push(`${partly.map((k) => FILTER_LABEL[k]).join(', ')} filter${partly.length === 1 ? ' applies' : 's apply'} to ${partial.where} only; the totals above it are company-wide.`);
  }
  if (ignored.length) {
    notes.push(`${ignored.map((k) => FILTER_LABEL[k]).join(', ')} filter${ignored.length === 1 ? ' does' : 's do'} not apply here — this data is reported company-wide.`);
  }
  if (monthly && filters.month === null) {
    notes.push('This section works one month at a time, so it shows the month the range ends in.');
  }
  if (!notes.length) return null;
  return (
    <div
      className="flex items-start gap-2 rounded-xl border px-3 py-2 text-xs"
      style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
    >
      <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span>{notes.join(' ')}</span>
    </div>
  );
}
