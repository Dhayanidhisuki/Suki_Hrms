'use client';

/**
 * Overtime panel — replaces the old "Attendance %" trend.
 *
 * OT hours per day / month / year for the picked range, built entirely
 * client-side from /api/reports/attendance/overtime?detail=1 (one request per
 * month in range, cached). Clicking a bar opens the people behind it: for a
 * day that's check-in / check-out / OT minutes per employee; for a month or
 * year it's each person's rolled-up totals.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { OverlayModal } from '@/components/ui/OverlayModal';
import { ReportDonutChart, useAccent } from '@/components/ui/ReportCharts';
import { Panel, PanelEmpty } from './Panel';
import { empId } from '@/lib/employeeId';
import DateInput from '@/components/ui/DateInput';

const nf = new Intl.NumberFormat('en-IN');
const ALL = 'All';

/** Donut slice order — accent leads, then the shared report palette. */
function sliceColors(accent: string): string[] {
  return [accent, '#10b981', '#f59e0b', '#f43f5e', '#a78bfa', '#38bdf8', '#94a3b8'];
}

const MAX_SLICES = 7;

interface OtDayRow {
  employeeCode: string;
  oldEmployeeCode?: string | null;
  employeeName: string;
  department: string;
  date: string; // YYYY-MM-DD
  dayOfWeek: string;
  shiftCode: string;
  status: string;
  inTime: string; // HH:MM:SS or '—'
  outTime: string;
  otMinutesCalculated: number;
  otMinutesApproved: number | null;
  payableOtMinutes: number;
  payableStatus: string;
  /** Approved minutes differ from the computed OT Pay — HR edited them at approval. */
  edited?: boolean;
  approvedByRole?: string | null;
  dayType: string;
}

interface Bucket {
  key: string;
  label: string;
  /** OT minutes (calculated) summed over the bucket. */
  minutes: number;
  /** Raw rows inside the bucket — used by the detail dialog. */
  rows: OtDayRow[];
}

function minLabel(m: number): string {
  const h = Math.floor(m / 60);
  const r = Math.round(m % 60);
  return h > 0 ? `${h}h ${String(r).padStart(2, '0')}m` : `${r}m`;
}

function hoursLabel(m: number): string {
  return `${(m / 60).toFixed(1)}h`;
}

/** Every 'YYYY-MM' between two ISO dates (inclusive), capped at 14. */
function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from.slice(0, 7)}-01T00:00:00Z`);
  const end = new Date(`${to.slice(0, 7)}-01T00:00:00Z`);
  while (d <= end && out.length < 14) {
    out.push(d.toISOString().slice(0, 7));
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return out;
}

function empKey(r: OtDayRow): string {
  return `${empId(r)} · ${r.employeeName}`;
}

const PAYABLE_LABEL: Record<string, string> = {
  payable_cash: 'Approved',
  comp_off: 'Comp-off',
  pending: 'Hold',
  rejected: 'Declined',
  not_queued: 'Not queued',
  not_payable: '—',
};

// Approved green, Hold orange, Declined red — as text colour.
const STATUS_COLOR: Record<string, string> = {
  payable_cash: '#16a34a',
  pending: '#ea580c',
  rejected: '#dc2626',
  comp_off: '#2563eb',
};
const statusColor = (payableStatus: string) => STATUS_COLOR[payableStatus] ?? 'var(--text-muted)';

const STATUS_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: 'all', label: 'All statuses' },
  { value: 'payable_cash', label: 'Approved' },
  { value: 'pending', label: 'Hold' },
  { value: 'rejected', label: 'Declined' },
  { value: 'comp_off', label: 'Comp-off' },
  { value: 'not_queued', label: 'Not queued' },
];

/** "Approved", or "Approved (edited by HR Admin)" when HR changed the OT Pay at approval. */
function dayStatusLabel(r: OtDayRow): string {
  if (r.payableStatus === 'payable_cash' && r.edited) return `Approved (edited by ${r.approvedByRole ?? 'approver'})`;
  return PAYABLE_LABEL[r.payableStatus] ?? r.payableStatus;
}

export function OvertimePanel({
  asOf,
  range,
  orgMatch,
}: {
  asOf: string;
  /** Global Date on Admin Overview — resets the From/To pickers when it changes. */
  range?: { from: string; to: string };
  /** Global Unit / Department / Shift / Employee filter, by employee code. */
  orgMatch?: (employeeCode: string) => boolean;
}) {
  const todayIso = asOf.slice(0, 10);
  const [from, setFrom] = useState(range?.from ?? `${todayIso.slice(0, 7)}-01`);
  const [to, setTo] = useState(range?.to ?? todayIso);
  // A new global Date resets the range (state adjusted during render, not in an effect).
  const rangeKey = range ? `${range.from}|${range.to}` : null;
  const [appliedRange, setAppliedRange] = useState(rangeKey);
  if (range && rangeKey !== appliedRange) {
    setAppliedRange(rangeKey);
    setFrom(range.from);
    setTo(range.to);
  }
  const [employee, setEmployee] = useState(ALL);
  const [statusFilter, setStatusFilter] = useState('all');
  // Detail dialog: one line per employee, or one line per day (date, OT raw, payable, status).
  const [detailView, setDetailView] = useState<'employee' | 'day'>('employee');
  const [rowsByMonth, setRowsByMonth] = useState<Record<string, OtDayRow[]>>({});
  const [loadingMonths, setLoadingMonths] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Bucket | null>(null);
  const fetchedMonths = useRef(new Set<string>());

  // Fetch ?detail=1 for every month the range touches. Months are immutable
  // enough to cache for the session (today's can only grow, and re-selecting
  // it refetches anyway since the range moves).
  useEffect(() => {
    if (!from || !to || from > to) return;
    const months = monthsBetween(from, to);
    const missing = months.filter((m) => !fetchedMonths.current.has(m));
    if (missing.length === 0) return;
    let cancelled = false;
    setLoadingMonths(true);
    setFetchError(null);
    Promise.all(
      missing.map(async (m) => {
        const [y, mo] = m.split('-').map(Number);
        const res = await fetch(
          `/api/reports/attendance/overtime?year=${y}&month=${mo}&detail=1`
        );
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `Request failed (${res.status})`);
        }
        const json = await res.json();
        return [m, (json.rows ?? []) as OtDayRow[]] as const;
      })
    )
      .then((results) => {
        if (cancelled) return;
        for (const [m] of results) fetchedMonths.current.add(m);
        setRowsByMonth((prev) => {
          const next = { ...prev };
          for (const [m, rows] of results) next[m] = rows;
          return next;
        });
      })
      .catch((e) => {
        if (!cancelled) setFetchError(e instanceof Error ? e.message : 'Could not load OT data');
      })
      .finally(() => {
        if (!cancelled) setLoadingMonths(false);
      });
    return () => {
      cancelled = true;
    };
  }, [from, to]);

  const allRows = useMemo(
    () => monthsBetween(from, to).flatMap((m) => rowsByMonth[m] ?? []),
    [rowsByMonth, from, to]
  );

  const employees = useMemo(
    () => Array.from(new Set(allRows.filter((r) => !orgMatch || orgMatch(r.employeeCode)).map(empKey))).sort(),
    [allRows, orgMatch]
  );

  const scoped = useMemo(
    () =>
      allRows.filter(
        (r) =>
          r.date >= from &&
          r.date <= to &&
          (employee === ALL || empKey(r) === employee) &&
          (!orgMatch || orgMatch(r.employeeCode)) &&
          (statusFilter === 'all' || r.payableStatus === statusFilter)
      ),
    [allRows, from, to, employee, statusFilter, orgMatch]
  );

  /** OT share by department — the donut slices. */
  const buckets = useMemo<Bucket[]>(() => {
    const map = new Map<string, Bucket>();
    for (const r of scoped) {
      const key = r.department || 'Unassigned';
      let b = map.get(key);
      if (!b) {
        b = { key, label: key, minutes: 0, rows: [] };
        map.set(key, b);
      }
      b.minutes += r.otMinutesCalculated;
      b.rows.push(r);
    }
    const sorted = Array.from(map.values()).sort((a, b) => b.minutes - a.minutes);
    const rest = sorted.slice(MAX_SLICES);
    const list = rest.length > 0
      ? [
          ...sorted.slice(0, MAX_SLICES),
          {
            key: '__other__',
            label: 'Other',
            minutes: rest.reduce((s, b) => s + b.minutes, 0),
            rows: rest.flatMap((b) => b.rows),
          },
        ]
      : sorted;
    return list;
  }, [scoped]);

  const accent = useAccent();
  const colors = useMemo(() => sliceColors(accent), [accent]);
  const slices = useMemo(
    () => buckets.map((b, i) => ({ ...b, color: colors[i % colors.length] })),
    [buckets, colors]
  );
  const totalMinutes = buckets.reduce((s, b) => s + b.minutes, 0);

  const totals = useMemo(
    () => ({
      minutes: scoped.reduce((s, r) => s + r.otMinutesCalculated, 0),
      people: new Set(scoped.map(empKey)).size,
    }),
    [scoped]
  );

  /** Per-employee rollup inside the clicked bucket (month/year dialogs). */
  const detailRows = useMemo(() => {
    if (!selected) return [];
    const map = new Map<
      string,
      {
        name: string; days: number; calc: number; approved: number; payable: number;
        approvedDays: number; pending: number; rejected: number; compOff: number; editedBy: Set<string>;
      }
    >();
    for (const r of selected.rows) {
      const key = empKey(r);
      let x = map.get(key);
      if (!x) {
        x = { name: key, days: 0, calc: 0, approved: 0, payable: 0, approvedDays: 0, pending: 0, rejected: 0, compOff: 0, editedBy: new Set<string>() };
        map.set(key, x);
      }
      x.days += 1;
      x.calc += r.otMinutesCalculated;
      x.approved += r.otMinutesApproved ?? 0;
      x.payable += r.payableOtMinutes;
      if (r.payableStatus === 'payable_cash') {
        x.approvedDays += 1;
        if (r.edited) x.editedBy.add(r.approvedByRole ?? 'approver');
      } else if (r.payableStatus === 'pending') x.pending += 1;
      else if (r.payableStatus === 'rejected') x.rejected += 1;
      else if (r.payableStatus === 'comp_off') x.compOff += 1;
    }
    return Array.from(map.values())
      .map((x) => {
        const edited = x.editedBy.size > 0 ? ` (edited by ${[...x.editedBy].join(', ')})` : '';
        let status: string;
        let statusTone: string;
        if (x.approvedDays === x.days) { status = `Approved${edited}`; statusTone = 'payable_cash'; }
        else if (x.approvedDays > 0) { status = `Approved ${x.approvedDays}/${x.days}${edited}`; statusTone = 'pending'; }
        else if (x.pending > 0) { status = 'Hold'; statusTone = 'pending'; }
        else if (x.rejected > 0) { status = 'Declined'; statusTone = 'rejected'; }
        else if (x.compOff > 0) { status = 'Comp-off'; statusTone = 'comp_off'; }
        else { status = 'Not queued'; statusTone = 'not_queued'; }
        return { ...x, status, statusTone };
      })
      .sort((a, b) => b.calc - a.calc);
  }, [selected]);

  const rangeInvalid = from > to;

  return (
    <Panel
      title="Overtime"
      caption={
        rangeInvalid
          ? 'From date is after To date'
          : `OT share by department · ${hoursLabel(totals.minutes)} · ${totals.people} employee${totals.people === 1 ? '' : 's'}`
      }
    >
      {/* Filters: employee + from/to range. */}
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <select
          value={employee}
          onChange={(e) => setEmployee(e.target.value)}
          aria-label="Filter OT by employee"
          className="h-8 max-w-[200px] cursor-pointer rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 text-[11px] font-semibold text-[var(--text-secondary)] outline-none focus:border-[var(--primary)]"
        >
          <option value={ALL}>All Employees</option>
          {employees.map((e) => (
            <option key={e} value={e}>{e}</option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter OT by approval status"
          className="h-8 cursor-pointer rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 text-[11px] font-semibold text-[var(--text-secondary)] outline-none focus:border-[var(--primary)]"
          style={statusFilter === 'all' ? undefined : { color: statusColor(statusFilter) }}
        >
          {STATUS_FILTER_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
        <DateInput
          value={from}
          max={to}
          onChange={(e) => e.target.value && setFrom(e.target.value)}
          aria-label="OT from date"
          className="h-8 cursor-pointer rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 text-[11px] font-semibold text-[var(--text-secondary)] outline-none focus:border-[var(--primary)]"
        />
        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>to</span>
        <DateInput
          value={to}
          min={from}
          max={todayIso}
          onChange={(e) => e.target.value && setTo(e.target.value)}
          aria-label="OT to date"
          className="h-8 cursor-pointer rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 text-[11px] font-semibold text-[var(--text-secondary)] outline-none focus:border-[var(--primary)]"
        />
        {loadingMonths && (
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Loading…</span>
        )}
      </div>

      {rangeInvalid ? (
        <PanelEmpty message="Pick a valid date range — From must be on or before To." />
      ) : fetchError && slices.length === 0 ? (
        <PanelEmpty message={`Could not load overtime: ${fetchError}`} />
      ) : loadingMonths && slices.length === 0 ? (
        <div
          className="flex items-center justify-center text-[12.5px] text-[var(--text-muted)]"
          style={{ height: 232 }}
        >
          Loading overtime…
        </div>
      ) : totalMinutes === 0 && !loadingMonths ? (
        <PanelEmpty message="No overtime recorded in this range." />
      ) : (
        <div className="flex items-center gap-4" style={{ height: 232 }}>
          <div className="min-w-0 flex-1 chart-clickable" style={{ height: 232 }}>
            <ReportDonutChart
              data={slices.map((s) => ({ name: s.label, value: s.minutes, color: s.color }))}
              centerLabel={hoursLabel(totalMinutes)}
              centerSubtext="OT hours"
              showBadges={false}
              showLegend={false}
            />
          </div>
          <div className="w-[46%] shrink-0 space-y-1.5 overflow-y-auto" style={{ maxHeight: 232 }}>
            {slices.map((s) => (
              <button
                key={s.key}
                type="button"
                onClick={() => setSelected(s)}
                className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-[var(--bg-hover)]"
                title={`Open ${s.label} overtime`}
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
                <span className="min-w-0 flex-1 truncate text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                  {s.label}
                </span>
                <span className="text-[12px] font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                  {hoursLabel(s.minutes)}
                </span>
                <span className="w-9 text-right text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  {totalMinutes > 0 ? Math.round((s.minutes / totalMinutes) * 100) : 0}%
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <OverlayModal
        open={selected != null}
        onClose={() => setSelected(null)}
        title={selected ? `${selected.label} overtime` : 'Overtime'}
        subtitle={`${from === to ? 'Per-day detail' : 'Per-employee rollup'} · ${employee === ALL ? 'all employees' : employee}`}
        size="lg"
      >
        {selected && selected.rows.length > 0 && from !== to && (
          <div className="mb-3 inline-flex rounded-lg border p-0.5 text-[11px] font-semibold" style={{ borderColor: 'var(--border-main)' }} role="tablist" aria-label="Overtime detail view">
            {(['employee', 'day'] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={detailView === v}
                onClick={() => setDetailView(v)}
                className="rounded-md px-3 py-1 transition-colors"
                style={detailView === v ? { backgroundColor: 'var(--primary)', color: '#fff' } : { color: 'var(--text-muted)' }}
              >
                {v === 'employee' ? 'By employee' : 'By day'}
              </button>
            ))}
          </div>
        )}
        {!selected ? null : selected.rows.length === 0 ? (
          <p className="pb-6 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
            No OT rows in this period.
          </p>
        ) : from === to || detailView === 'day' ? (
          <table className="w-full text-[12.5px]">
            <thead>
              <tr
                className="border-b text-left text-[11px] uppercase tracking-wide"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}
              >
                {from !== to && <th className="pb-2 pr-3 font-semibold">Date</th>}
                <th className="pb-2 font-semibold">Employee</th>
                <th className="pb-2 text-right font-semibold">Check-in</th>
                <th className="pb-2 text-right font-semibold">Check-out</th>
                <th className="pb-2 text-right font-semibold">OT worked</th>
                <th className="pb-2 text-right font-semibold">Payable</th>
                <th className="pb-2 text-right font-semibold">Status</th>
              </tr>
            </thead>
            <tbody>
              {[...selected.rows]
                .sort((a, b) => (from === to ? b.otMinutesCalculated - a.otMinutesCalculated : a.date.localeCompare(b.date) || b.otMinutesCalculated - a.otMinutesCalculated))
                .map((r, i) => (
                  <tr key={`${r.employeeCode}-${r.date}-${i}`} className="border-b last:border-b-0" style={{ borderColor: 'var(--border-main)' }}>
                    {from !== to && (
                      <td className="py-2.5 pr-3 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        {new Date(`${r.date}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', day: '2-digit', month: 'short' })}
                      </td>
                    )}
                    <td className="py-2.5 pr-3 font-medium" style={{ color: 'var(--text-primary)' }}>
                      {empKey(r)}
                    </td>
                    <td className="py-2.5 text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                      {r.inTime.slice(0, 5)}
                    </td>
                    <td className="py-2.5 text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                      {r.outTime.slice(0, 5)}
                    </td>
                    <td className="py-2.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>
                      {minLabel(r.otMinutesCalculated)}
                    </td>
                    <td className="py-2.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>
                      {r.payableOtMinutes > 0 ? minLabel(r.payableOtMinutes) : '—'}
                    </td>
                    <td className="py-2.5 text-right font-semibold" style={{ color: statusColor(r.payableStatus) }}>
                      {dayStatusLabel(r)}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-[12.5px]">
            <thead>
              <tr
                className="border-b text-left text-[11px] uppercase tracking-wide"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}
              >
                <th className="pb-2 font-semibold">Employee</th>
                <th className="pb-2 text-right font-semibold">OT days</th>
                <th className="pb-2 text-right font-semibold">OT worked</th>
                <th className="pb-2 text-right font-semibold">Status</th>
                <th className="pb-2 text-right font-semibold">Payable</th>
              </tr>
            </thead>
            <tbody>
              {detailRows.map((r) => (
                <tr key={r.name} className="border-b last:border-b-0" style={{ borderColor: 'var(--border-main)' }}>
                  <td className="py-2.5 pr-3 font-medium" style={{ color: 'var(--text-primary)' }}>
                    {r.name}
                  </td>
                  <td className="py-2.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>
                    {nf.format(r.days)}
                  </td>
                  <td className="py-2.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>
                    {minLabel(r.calc)}
                  </td>
                  <td className="py-2.5 text-right font-semibold" style={{ color: statusColor(r.statusTone) }}>
                    {r.status}
                  </td>
                  <td className="py-2.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>
                    {r.payable > 0 ? minLabel(r.payable) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </OverlayModal>
    </Panel>
  );
}
