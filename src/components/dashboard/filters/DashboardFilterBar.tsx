'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import { Building2, CalendarDays, Check, ChevronDown, Clock, Info, Network, User, X } from 'lucide-react';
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
import DateInput from '@/components/ui/DateInput';
import { empId } from '@/lib/employeeId';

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

/** Ring around a slicer that is narrowed from its default. */
const ACTIVE_RING = '0 0 0 2px color-mix(in srgb, var(--primary) 38%, transparent)';

export function Slot({ icon: Icon, label, active = false, onClear, children }: {
  icon: typeof Building2;
  label: string;
  /** Narrowed from the default — tinted label, ring and a clear (✕) button. */
  active?: boolean;
  onClear?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="flex h-4 items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider" style={{ color: active ? 'var(--primary)' : 'var(--text-muted)' }}>
        <span className="flex items-center gap-1">
          <Icon size={12} aria-hidden="true" />
          {label}
        </span>
        {active && onClear && (
          <button
            type="button"
            onClick={onClear}
            aria-label={`Clear ${label} filter`}
            title={`Clear ${label}`}
            className="grid h-4 w-4 cursor-pointer place-items-center rounded-full transition hover:bg-[var(--primary-light)]"
          >
            <X size={11} strokeWidth={2.5} />
          </button>
        )}
      </span>
      <div className="rounded-[10px] transition-shadow" style={{ boxShadow: active ? ACTIVE_RING : undefined }}>
        {children}
      </div>
    </div>
  );
}

// Fixed month names: the browser's en-GB short month is "Sept" for September, which is one letter wider than every other month.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDay = (iso: string, withYear: boolean) =>
  `${iso.slice(8, 10)} ${MONTHS[Number(iso.slice(5, 7)) - 1]}${withYear ? ` ${iso.slice(0, 4)}` : ''}`;

/** "01 Oct – 26 Oct", with years only when the range leaves the current year. */
function rangeLabel(from: string, to: string) {
  const thisYear = String(new Date().getFullYear());
  const withYear = from.slice(0, 4) !== thisYear || to.slice(0, 4) !== thisYear;
  return from === to ? fmtDay(from, withYear) : `${fmtDay(from, withYear)} – ${fmtDay(to, withYear)}`;
}

/**
 * One control for the whole date filter: the trigger reads "This month ·
 * 01 Oct – 26 Oct", and opens quick picks beside a From / To pair for a
 * custom range. Every change applies at once, as the old inputs did.
 */
export function DateRangePicker({ from, to, presetKey, presets, onChange, maxDate }: {
  from: string;
  to: string;
  presetKey: string;
  presets: ReturnType<typeof datePresets>;
  onChange: (from: string, to: string) => void;
  /** Latest pickable day for "To"; today by default, null for no limit. */
  maxDate?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const today = isoDate(new Date());
  const presetLabel = presets.find((p) => p.key === presetKey)?.label ?? 'Custom range';

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={`${presetLabel} · ${rangeLabel(from, to)}`}
        className="form-control flex h-9 w-full cursor-pointer items-center gap-2 text-left"
      >
        <CalendarDays size={15} className="shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-sm">
          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{presetLabel}</span>
          <span style={{ color: 'var(--text-muted)' }}> · {rangeLabel(from, to)}</span>
        </span>
        <ChevronDown size={14} className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Choose date range"
          className="absolute left-0 top-[calc(100%+6px)] z-30 flex w-[30rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border shadow-xl"
          style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
        >
          <div className="w-40 shrink-0 border-r py-2" style={{ borderColor: 'var(--border-main)' }}>
            {presets.map((p) => {
              const on = p.key === presetKey;
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => {
                    onChange(p.from, p.to);
                    setOpen(false);
                  }}
                  className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left text-xs font-medium transition hover:bg-[var(--bg-hover)]"
                  style={{ color: on ? 'var(--primary)' : 'var(--text-primary)', backgroundColor: on ? 'var(--primary-light)' : undefined }}
                >
                  {p.label}
                  {on && <Check size={13} aria-hidden="true" />}
                </button>
              );
            })}
          </div>
          <div className="min-w-0 flex-1 space-y-3 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: presetKey === 'custom' ? 'var(--primary)' : 'var(--text-muted)' }}>
              Custom range
            </p>
            <label className="block space-y-1">
              <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>From</span>
              <DateInput
                className="form-control h-9 w-full"
                value={from}
                max={to}
                required
                highlightRange={[from, to]}
                onChange={(e) => { if (e.target.value) onChange(e.target.value, to); }}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>To</span>
              <DateInput
                className="form-control h-9 w-full"
                value={to}
                min={from}
                required
                highlightRange={[from, to]}
                max={maxDate === undefined ? today : maxDate ?? undefined}
                onChange={(e) => { if (e.target.value) onChange(from, e.target.value); }}
              />
            </label>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Changes apply as you pick.</p>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The global slicer row shared by every Dashboard page: Date (one range
 * control with quick picks), Unit, Department, Shift and Employee, then Reset
 * and the page's own actions (Export) at the row's end. Unit / Department /
 * Employee options come from the employee directory, so they list only what
 * the viewer is allowed to see. Picking a unit narrows the Department list,
 * and a unit, department or shift narrows the Employee list; a department or
 * employee already picked that no longer fits is cleared. A slicer moved off its default is ringed and
 * gets its own ✕.
 */
export function DashboardFilterBar({
  filters,
  setFilter,
  setRange,
  reset,
  actions,
}: {
  filters: DashboardFilters;
  setFilter: (key: 'from' | 'to' | 'unit' | 'department' | 'shift' | 'employee', value: string, clear?: ('department' | 'employee')[]) => void;
  setRange: (from: string, to: string) => void;
  reset: () => void;
  /** Rendered at the end of the row, e.g. the page's Export button. */
  actions?: ReactNode;
}) {
  const { dir, matchOrg } = useOrgMatcher({ ...filters, employee: '' });
  const shifts = useShiftOptions();

  const { units, departments, employees } = useMemo(() => {
    // id → name, from the placements the viewer can see.
    const u = new Map<number, string>();
    const d = new Map<number, string>();
    for (const e of dir.byId.values()) {
      if (e.unitId != null) u.set(e.unitId, e.unit);
      if (e.departmentId != null && (!filters.unit || String(e.unitId ?? '') === filters.unit)) d.set(e.departmentId, e.department);
    }
    const emps: FieldOption[] = [...dir.byId.values()]
      .filter((e) => matchOrg(e))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((e) => ({ value: String(e.id), label: `${e.name} · ${empId(e)}${e.isActive ? '' : ' (Inactive)'}` }));
    const sorted = (m: Map<number, string>) =>
      [...m.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => ({ value: String(id), label: name }));
    return { units: sorted(u), departments: sorted(d), employees: emps };
  }, [dir, matchOrg, filters.unit]);

  /** Changes unit / department / shift, clearing a department or employee that no longer fits. */
  const pickOrg = (key: 'unit' | 'department' | 'shift', value: string) => {
    const next = { ...filters, [key]: value };
    const clear: ('department' | 'employee')[] = [];
    const inUnit = (e: { unitId: number | null }) => !next.unit || String(e.unitId ?? '') === next.unit;
    const inDepartment = (e: { departmentId: number | null }) => !next.department || String(e.departmentId ?? '') === next.department;
    const people = [...dir.byId.values()];
    if (key === 'unit' && next.department && people.length && !people.some((e) => inUnit(e) && inDepartment(e))) {
      clear.push('department');
      next.department = '';
    }
    const picked = next.employee ? dir.byId.get(Number(next.employee)) : undefined;
    if (picked && !(inUnit(picked) && inDepartment(picked) && (!next.shift || picked.shiftIds.some((id) => String(id) === next.shift)))) {
      clear.push('employee');
    }
    setFilter(key, value, clear);
  };

  const shiftOptions = useMemo<FieldOption[]>(() => {
    if (shifts.length) return shifts.map((s) => ({ value: String(s.id), label: s.code ? `${s.name} (${s.code})` : s.name }));
    // No masters access: fall back to the shift ids actually assigned.
    const ids = new Set<number>();
    for (const e of dir.byId.values()) for (const id of e.shiftIds) ids.add(id);
    return [...ids].sort((a, b) => a - b).map((id) => ({ value: String(id), label: `Shift #${id}` }));
  }, [shifts, dir]);

  // "All …" as a real option (value ''), so the default reads as a chosen
  // value in normal text instead of a grey placeholder that looks disabled.
  const withAll = (label: string, opts: FieldOption[]): FieldOption[] => [{ value: '', label }, ...opts];

  const presets = datePresets();
  const preset = presets.find((p) => p.from === filters.from && p.to === filters.to)?.key ?? 'custom';
  // Today is the default range; anything else counts as an active filter.
  const dateActive = preset !== 'today';
  const activeCount = activeOrgFilters(filters).length + (dateActive ? 1 : 0);
  const todayPreset = presets.find((p) => p.key === 'today')!;

  return (
    <div
      className="sticky top-0 z-20 rounded-2xl border p-4 shadow-sm"
      style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
      role="search"
      aria-label="Dashboard filters"
    >
      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-[minmax(22rem,1.7fr)_repeat(4,minmax(0,1fr))_auto]">
        <Slot icon={CalendarDays} label={FILTER_LABEL.date} active={dateActive} onClear={() => setRange(todayPreset.from, todayPreset.to)}>
          <DateRangePicker from={filters.from} to={filters.to} presetKey={preset} presets={presets} onChange={setRange} />
        </Slot>
        <Slot icon={Building2} label={FILTER_LABEL.unit} active={!!filters.unit} onClear={() => setFilter('unit', '')}>
          <SearchableSelect value={filters.unit} options={withAll('All units', units)} onChange={(v) => pickOrg('unit', String(v))} placeholder="All units" />
        </Slot>
        <Slot icon={Network} label={FILTER_LABEL.department} active={!!filters.department} onClear={() => setFilter('department', '')}>
          <SearchableSelect value={filters.department} options={withAll('All departments', departments)} onChange={(v) => pickOrg('department', String(v))} placeholder="All departments" />
        </Slot>
        <Slot icon={Clock} label={FILTER_LABEL.shift} active={!!filters.shift} onClear={() => setFilter('shift', '')}>
          <SearchableSelect value={filters.shift} options={withAll('All shifts', shiftOptions)} onChange={(v) => pickOrg('shift', String(v))} placeholder="All shifts" />
        </Slot>
        <Slot icon={User} label={FILTER_LABEL.employee} active={!!filters.employee} onClear={() => setFilter('employee', '')}>
          <SearchableSelect value={filters.employee} options={withAll('All employees', employees)} onChange={(v) => setFilter('employee', String(v))} placeholder="All employees" typeToSearch />
        </Slot>
        <div className="flex items-center justify-end gap-2 sm:col-span-2 lg:col-span-3 xl:col-span-1" data-export-skip>
          {activeCount > 0 && (
            <ResetFiltersButton onClick={reset} count={activeCount} title="Back to today, all units, departments, shifts and employees" />
          )}
          {actions}
        </div>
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
