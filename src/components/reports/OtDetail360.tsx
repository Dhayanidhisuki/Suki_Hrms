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
import { KPICard, KPIGrid, SectionCard } from '@/components/ui';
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

const TH = 'px-3 py-2.5 text-xs font-semibold';

/** One employee's OT days: start, end, OT Raw, OT Pay, coloured status, note. Shared by the OT 360 view and the HR per-employee table. */
export function OtDayTable({ person, days }: { person: OtPerson; days: OtDay[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left" style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}>
            <th className={TH}>Date</th>
            <th className={TH}>OT Start</th>
            <th className={TH}>OT End</th>
            <th className={`${TH} text-right`}>OT Raw (min)</th>
            <th className={`${TH} text-right`}>OT Pay (min)</th>
            <th className={TH}>Status</th>
            <th className={TH}>Note</th>
          </tr>
        </thead>
        <tbody>
          {days.map((d) => {
            const k = keyOf(d);
            const pay = payOf(d);
            return (
              <tr key={d.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--border-main)' }}>
                <td className="px-3 py-2.5">
                  <span className="tabular-nums">{dateLabel(d.date)}</span>{' '}
                  <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{d.dayOfWeek}</span>
                </td>
                <td className="px-3 py-2.5 tabular-nums">{clock(d.otStart)}</td>
                <td className="px-3 py-2.5 tabular-nums">{clock(d.outTime)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{d.otMinutesCalculated}</td>
                <td className="px-3 py-2.5 text-right tabular-nums" title={k === 'HOLD' ? 'Expected — not yet approved' : undefined} style={k === 'HOLD' ? { color: 'var(--text-muted)' } : undefined}>
                  {pay === null ? '—' : pay}
                </td>
                <td className="px-3 py-2.5 font-semibold" style={{ color: COLOR[k] }}>{statusText(d, person.overtimeAllowed)}</td>
                <td className="px-3 py-2.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                  {k === 'DECLINED' ? d.rejectionReason ?? 'No reason recorded' : d.dayType === 'holiday' ? 'Holiday' : d.dayType === 'weeklyOff' ? 'Weekly off' : ''}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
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
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left" style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}>
                    <th className={TH}>Employee</th>
                    <th className={`${TH} text-right`}>OT days</th>
                    <th className={`${TH} text-right`}>OT Raw</th>
                    <th className={`${TH} text-right`}>Approved OT Pay</th>
                    <th className={`${TH} text-right`}>Approved</th>
                    <th className={`${TH} text-right`}>Hold</th>
                    <th className={`${TH} text-right`}>Declined</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.map((s) => (
                    <tr
                      key={s.person.id}
                      className="cursor-pointer border-b last:border-b-0 hover:bg-[var(--bg-hover)]"
                      style={{ borderColor: 'var(--border-main)' }}
                      onClick={() => {
                        setView('TEAM');
                        setMember(s.person.id);
                      }}
                      title="Open this employee's OT 360"
                    >
                      <td className="px-3 py-2.5">
                        <span className="font-medium" style={{ color: 'var(--primary)' }}>{s.person.employeeName}</span>
                        <span className="ml-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>{empId(s.person)}{s.person.id === own?.id ? ' · me' : ''}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{s.days}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{fmtMin(s.raw)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{s.pay > 0 ? fmtMin(s.pay) : '—'}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-semibold" style={{ color: s.approved ? COLOR.APPROVED : 'var(--text-muted)' }}>{s.approved}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-semibold" style={{ color: s.hold ? COLOR.HOLD : 'var(--text-muted)' }}>{s.hold}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-semibold" style={{ color: s.declined ? COLOR.DECLINED : 'var(--text-muted)' }}>{s.declined}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}
    </div>
  );
}
