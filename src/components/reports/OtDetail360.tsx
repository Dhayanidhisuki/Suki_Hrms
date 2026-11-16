/**
 * OT 360 view — one employee's overtime in full (OT start / end, OT Raw, OT Pay,
 * approval status, who edited, decline reason), or a roll-up across a team / the
 * whole company that drills into one person. Fed by /api/reports/attendance/overtime,
 * which already scopes the rows to the viewer: HR / admin get every employee, a
 * team lead gets themselves plus their direct reports, an employee gets only
 * themselves.
 *
 * Status colours: Approved green, Hold orange, Declined red.
 */

'use client';

import { useMemo, useState } from 'react';
import { DataTable, KPICard, KPIGrid, SectionCard, type Column } from '@/components/ui';
import { empId } from '@/lib/employeeId';
import { usePersistedState } from '@/hooks/usePersistedState';

export interface OtDay {
  id: number;
  date: string;
  dayOfWeek: string;
  shiftCode: string;
  inTime: string; // HH:MM:SS or '—'
  outTime: string;
  otMinutesCalculated: number;
  otMinutesApproved: number | null;
  otApprovalStatus: string;
  payableOtMinutes: number;
  payableStatus: string;
  edited?: boolean;
  approvedByRole?: string | null;
  otPayComputed?: number;
  otStart?: string | null;
  rejectionReason?: string | null;
  dayType: string;
}

export interface OtPerson {
  id: number;
  employeeCode: string;
  oldEmployeeCode?: string | null;
  employeeName: string;
  department: string;
  overtimeAllowed: boolean;
  dailyBreakdown: OtDay[];
}

export interface OtViewer {
  scope: 'all' | 'team' | 'self';
  ownEmployeeId: number | null;
}

type StatusKey = 'APPROVED' | 'HOLD' | 'DECLINED' | 'COMP_OFF' | 'NOT_QUEUED';

const KEY_OF: Record<string, StatusKey> = {
  payable_cash: 'APPROVED',
  pending: 'HOLD',
  rejected: 'DECLINED',
  comp_off: 'COMP_OFF',
  not_queued: 'NOT_QUEUED',
};
const LABEL: Record<StatusKey, string> = {
  APPROVED: 'Approved',
  HOLD: 'Hold',
  DECLINED: 'Declined',
  COMP_OFF: 'Comp-off',
  NOT_QUEUED: 'Not submitted',
};
const COLOR: Record<StatusKey, string> = {
  APPROVED: '#16a34a',
  HOLD: '#ea580c',
  DECLINED: '#dc2626',
  COMP_OFF: '#2563eb',
  NOT_QUEUED: 'var(--text-muted)',
};
const FILTER_OPTIONS = [
  { value: 'ALL', label: 'All statuses' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'HOLD', label: 'Hold' },
  { value: 'DECLINED', label: 'Declined' },
  { value: 'COMP_OFF', label: 'Comp-off' },
  { value: 'NOT_QUEUED', label: 'Not submitted' },
];

const keyOf = (d: OtDay): StatusKey => KEY_OF[d.payableStatus] ?? 'NOT_QUEUED';

function fmtMin(m: number): string {
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h > 0 ? `${h}h ${String(r).padStart(2, '0')}m` : `${r}m`;
}

function time12(totalMinutes: number): string {
  const hour = Math.floor(totalMinutes / 60) % 24;
  return `${hour % 12 === 0 ? 12 : hour % 12}:${String(totalMinutes % 60).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
}

/** "HH:MM:SS" / "HH:MM" / "HH.MM" → "7:46 PM"; '—' when there is none. */
function clock(t: string | null | undefined): string {
  const m = /^(\d{1,2})[:.](\d{2})/.exec(t ?? '');
  return m ? time12(Number(m[1]) * 60 + Number(m[2])) : '—';
}

/** OT Pay for a day: approved minutes once approved, the expected figure while on hold, otherwise nothing. */
function payOf(d: OtDay): number | null {
  const k = keyOf(d);
  if (k === 'APPROVED') return d.payableOtMinutes;
  if (k === 'HOLD') return d.otPayComputed ?? 0;
  return null;
}

function statusText(d: OtDay, eligible: boolean): string {
  const k = keyOf(d);
  if (k === 'APPROVED' && d.edited) return `Approved (edited by ${d.approvedByRole ?? 'approver'})`;
  if (k === 'NOT_QUEUED' && !eligible) return 'Not eligible for OT';
  if (k === 'HOLD') return d.otApprovalStatus === 'pending_hr' ? 'Hold · with HR' : 'Hold · with Reporting Manager';
  return LABEL[k];
}

const dateLabel = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' });

/**
 * One employee's OT days: start, end, OT Raw, OT Pay, coloured status, note.
 * Shared by the OT 360 view and the HR per-employee table. A DataTable, so on
 * the Reports pages its columns can be moved and hidden like any report table.
 */
export function OtDayTable({ person, days }: { person: OtPerson; days: OtDay[] }) {
  const eligible = person.overtimeAllowed;
  const columns = useMemo<Column<OtDay>[]>(() => [
    {
      key: 'date',
      label: 'Date',
      render: (d) => (
        <span className="whitespace-nowrap">
          <span className="tabular-nums">{dateLabel(d.date)}</span>{' '}
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{d.dayOfWeek}</span>
        </span>
      ),
    },
    { key: 'otStart', label: 'OT Start', render: (d) => <span className="tabular-nums">{clock(d.otStart)}</span> },
    { key: 'outTime', label: 'OT End', render: (d) => <span className="tabular-nums">{clock(d.outTime)}</span> },
    { key: 'otMinutesCalculated', label: 'OT Raw (min)', numeric: true },
    {
      key: 'otPay',
      label: 'OT Pay (min)',
      numeric: true,
      numericValue: (d) => payOf(d) ?? 0,
      render: (d) => {
        const pay = payOf(d);
        const hold = keyOf(d) === 'HOLD';
        return (
          <span title={hold ? 'Expected — not yet approved' : undefined} style={hold ? { color: 'var(--text-muted)' } : undefined}>
            {pay === null ? '—' : pay}
          </span>
        );
      },
    },
    {
      key: 'status',
      label: 'Status',
      render: (d) => <span className="font-semibold" style={{ color: COLOR[keyOf(d)] }}>{statusText(d, eligible)}</span>,
    },
    {
      key: 'note',
      label: 'Note',
      render: (d) => {
        const k = keyOf(d);
        const note = k === 'DECLINED' ? d.rejectionReason ?? 'No reason recorded' : d.dayType === 'holiday' ? 'Holiday' : d.dayType === 'weeklyOff' ? 'Weekly off' : '';
        return <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{note}</span>;
      },
    },
  ], [eligible]);
  return <DataTable columns={columns} data={days} rowKey={(d) => d.id} />;
}

export default function OtDetail360({ rows, viewer, periodLabel }: { rows: OtPerson[]; viewer: OtViewer; periodLabel: string }) {
  const own = rows.find((r) => r.id === viewer.ownEmployeeId) ?? null;
  const team = rows.filter((r) => r.id !== own?.id);
  const hasTeam = viewer.scope === 'team' && team.length > 0;
  // Team lead: pick "Me" or "My team", then (for the team) all members or one member.
  const [view, setView] = useState<'ME' | 'TEAM'>(hasTeam ? 'TEAM' : 'ME');
  const [member, setMember] = useState<'ALL' | number>('ALL');
  const [statusFilter, setStatusFilter] = usePersistedState('statusFilter', 'ALL');

  const matches = (d: OtDay) => statusFilter === 'ALL' || keyOf(d) === statusFilter;

  /** Roll-up per person over the days that match the status filter. */
  const summary = useMemo(
    () =>
      (hasTeam ? team : rows)
        .map((r) => {
          const days = r.dailyBreakdown.filter(matches);
          const count = (k: StatusKey) => days.filter((d) => keyOf(d) === k).length;
          return {
            person: r,
            days: days.length,
            raw: days.reduce((s, d) => s + d.otMinutesCalculated, 0),
            pay: days.filter((d) => keyOf(d) === 'APPROVED').reduce((s, d) => s + d.payableOtMinutes, 0),
            approved: count('APPROVED'),
            hold: count('HOLD'),
            declined: count('DECLINED'),
          };
        })
        .filter((s) => s.days > 0)
        .sort((a, b) => b.raw - a.raw),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, statusFilter, hasTeam]
  );

  type SummaryRow = (typeof summary)[number];
  const ownId = own?.id;
  const countColumn = (key: 'approved' | 'hold' | 'declined', label: string, color: string): Column<SummaryRow> => ({
    key,
    label,
    numeric: true,
    numericValue: (s) => s[key],
    render: (s) => <span className="font-semibold" style={{ color: s[key] ? color : 'var(--text-muted)' }}>{s[key]}</span>,
  });
  const summaryColumns: Column<SummaryRow>[] = [
    {
      key: 'employee',
      label: 'Employee',
      render: (s) => (
        <span title="Open this employee's OT 360">
          <span className="font-medium" style={{ color: 'var(--primary)' }}>{s.person.employeeName}</span>
          <span className="ml-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>{empId(s.person)}{s.person.id === ownId ? ' · me' : ''}</span>
        </span>
      ),
    },
    { key: 'days', label: 'OT days', numeric: true },
    { key: 'raw', label: 'OT Raw', numeric: true, numericValue: (s) => s.raw, render: (s) => fmtMin(s.raw) },
    { key: 'pay', label: 'Approved OT Pay', numeric: true, numericValue: (s) => s.pay, render: (s) => (s.pay > 0 ? fmtMin(s.pay) : '—') },
    countColumn('approved', 'Approved', COLOR.APPROVED),
    countColumn('hold', 'Hold', COLOR.HOLD),
    countColumn('declined', 'Declined', COLOR.DECLINED),
  ];

  // Which employee is open: me, one team member, or none (team roll-up).
  const selected =
    view === 'ME' || !hasTeam ? own : member === 'ALL' ? null : team.find((r) => r.id === member) ?? null;
  const days = selected ? selected.dailyBreakdown.filter(matches) : [];
  const totals = selected
    ? {
        days: selected.dailyBreakdown.length,
        raw: selected.dailyBreakdown.reduce((s, d) => s + d.otMinutesCalculated, 0),
        pay: selected.dailyBreakdown.filter((d) => keyOf(d) === 'APPROVED').reduce((s, d) => s + d.payableOtMinutes, 0),
        hold: selected.dailyBreakdown.filter((d) => keyOf(d) === 'HOLD').length,
        declined: selected.dailyBreakdown.filter((d) => keyOf(d) === 'DECLINED').length,
      }
    : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {hasTeam && (
          <>
            <label className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
              View
              <select
                value={view}
                onChange={(e) => {
                  setView(e.target.value as 'ME' | 'TEAM');
                  setMember('ALL');
                }}
                aria-label="View my OT or my team's OT"
                className="form-control h-9 text-sm w-36"
              >
                <option value="ME">Me</option>
                <option value="TEAM">My team</option>
              </select>
            </label>
            {view === 'TEAM' && (
              <label className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                Team member
                <select
                  value={member === 'ALL' ? 'ALL' : String(member)}
                  onChange={(e) => setMember(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))}
                  aria-label="Team member"
                  className="form-control h-9 text-sm w-56"
                >
                  <option value="ALL">All team members</option>
                  {team.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.employeeName} · {empId(r)}{r.overtimeAllowed ? '' : ' · not eligible for OT'}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        <label className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
          Status
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by approval status"
            className="form-control h-9 text-sm w-40"
          >
            {FILTER_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </label>
        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{periodLabel}</span>
      </div>

      {selected && totals ? (
        <>
          <KPIGrid columns={4}>
            <KPICard label="OT days" value={String(totals.days)} subtitle={`${empId(selected)} · ${selected.employeeName}`} />
            <KPICard label="OT Raw" value={fmtMin(totals.raw)} subtitle={`${totals.raw} min worked`} />
            <KPICard label="Approved OT Pay" value={fmtMin(totals.pay)} subtitle="Goes to payroll" tone="success" />
            <KPICard label="On hold / declined" value={`${totals.hold} / ${totals.declined}`} subtitle="Hold · Declined days" tone="warning" />
          </KPIGrid>

          <SectionCard title={`${selected.employeeName} — OT day by day`} flush>
            {days.length === 0 ? (
              <p className="p-5 text-sm" style={{ color: 'var(--text-muted)' }}>
                {selected.overtimeAllowed
                  ? `No overtime matches this status in ${periodLabel}.`
                  : 'Not eligible for OT — overtime is not calculated for this employee.'}
              </p>
            ) : (
              <OtDayTable person={selected} days={days} />
            )}
          </SectionCard>
        </>
      ) : (
        <SectionCard title={hasTeam ? 'OT — my team' : 'OT by employee'} flush>
          {summary.length === 0 ? (
            <p className="p-5 text-sm" style={{ color: 'var(--text-muted)' }}>No overtime in {periodLabel}{statusFilter !== 'ALL' ? ' for this status' : ''}.</p>
          ) : (
            <DataTable
              columns={summaryColumns}
              data={summary}
              rowKey={(s) => s.person.id}
              // A row click opens this person's OT 360 here, not their profile.
              employeeLinks={false}
              onRowClick={(s) => {
                setView('TEAM');
                setMember(s.person.id);
              }}
            />
          )}
        </SectionCard>
      )}
    </div>
  );
}
