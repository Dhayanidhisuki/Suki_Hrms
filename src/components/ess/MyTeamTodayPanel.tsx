'use client';

/**
 * "My Team today" on a reporting manager's My Dashboard: the direct reports
 * with today's attendance (status, punch, late) and any approved leave, plus
 * a KPI strip. Read from /api/workforce/my-team, which resolves the manager
 * from the session — a manager only ever sees their own reports.
 */

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CalendarOff, Clock, UserCheck, UserX, Users } from 'lucide-react';
import { ModuleKpiRow } from '@/components/ui/ModuleKpiRow';
import { SectionCard, Spinner, StatusBadge, attendanceStatusTone } from '@/components/ui';

interface TeamMember {
  id: number;
  employeeCode: string | null;
  name: string;
  designation: string | null;
  department: string | null;
  leaveAvailable: number;
  leaveUsed: number;
  today?: { status: string | null; inTime: string | null; outTime: string | null; lateMinutes: number; leave: string | null };
}

const PRESENT = ['Present', 'HalfDay', 'OnDuty'];
// inTime/outTime hold the IST wall clock in a UTC column — read them as UTC
// so the browser doesn't add +5:30 a second time.
const time = (t: string | null | undefined) => (t ? new Date(t).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) : '—');

/**
 * `showEmpty`: render an explanatory empty state instead of nothing when the
 * manager has no active direct reports (used for the Reporting Manager role).
 */
export function MyTeamTodayPanel({ showEmpty = false }: { showEmpty?: boolean }) {
  const [members, setMembers] = useState<TeamMember[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/workforce/my-team?year=${new Date().getUTCFullYear()}`)
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error ?? 'Could not load your team');
        return j;
      })
      .then((j) => !cancelled && setMembers(j.data ?? []))
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : 'Could not load your team'));
    return () => {
      cancelled = true;
    };
  }, []);

  const kpi = useMemo(() => {
    const list = members ?? [];
    const present = list.filter((m) => m.today?.status && PRESENT.includes(m.today.status)).length;
    const onLeave = list.filter((m) => m.today?.leave || m.today?.status === 'Leave').length;
    const late = list.filter((m) => (m.today?.lateMinutes ?? 0) > 0).length;
    const unmarked = list.filter((m) => !m.today?.status && !m.today?.leave).length;
    return { total: list.length, present, onLeave, late, unmarked };
  }, [members]);

  if (error) return null; // not a manager / no linked record — the rest of the page still works
  if (!members) {
    return <div className="flex justify-center py-6"><Spinner /></div>;
  }
  if (members.length === 0) {
    if (!showEmpty) return null;
    return (
      <SectionCard title="My Team today" description="Your direct reports' attendance and leave for today">
        <p className="py-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
          No active employees report to you yet. When HR assigns team members to you, they appear here.
        </p>
      </SectionCard>
    );
  }

  return (
    <SectionCard
      title="My Team today"
      description={`${kpi.total} direct report${kpi.total === 1 ? '' : 's'} · attendance and leave for today`}
      actions={
        <Link href="/ess/team" className="text-xs font-semibold hover:underline" style={{ color: 'var(--primary)' }}>
          Team leave balances →
        </Link>
      }
    >
      <ModuleKpiRow
        className="mb-4"
        columns={5}
        items={[
          { id: 'team', label: 'Team Size', value: kpi.total, icon: Users, subtext: 'Direct reports' },
          { id: 'present', label: 'Present', value: kpi.present, icon: UserCheck, subtext: 'Marked present today' },
          { id: 'leave', label: 'On Leave', value: kpi.onLeave, icon: CalendarOff, subtext: 'Approved leave today' },
          { id: 'late', label: 'Late', value: kpi.late, icon: Clock, subtext: 'Arrived after shift start' },
          { id: 'unmarked', label: 'Not Marked', value: kpi.unmarked, icon: UserX, subtext: 'No attendance yet', badge: kpi.unmarked ? { label: 'Check', type: 'warning' } : undefined },
        ]}
      />
      <div className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--border-main)' }}>
        <table className="w-full text-sm">
          <thead style={{ backgroundColor: 'var(--bg-subtle)' }}>
            <tr>
              {['Employee', 'Designation', 'Today', 'In', 'Out', 'Late', 'Leave Left'].map((h, i) => (
                <th key={h} className={`px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider ${i >= 5 ? 'text-right' : 'text-left'}`} style={{ color: 'var(--text-muted)' }}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-main)]">
            {members.map((m) => {
              const status = m.today?.leave ? 'Leave' : m.today?.status;
              return (
                <tr key={m.id} className="transition-colors hover:bg-[var(--bg-hover)]">
                  <td className="px-3 py-2">
                    <Link href={`/ess/team/${m.id}`} className="font-medium hover:underline" style={{ color: 'var(--text-primary)' }}>
                      {m.name}
                    </Link>
                    {m.employeeCode && <span className="ml-2 font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>{m.employeeCode}</span>}
                  </td>
                  <td className="px-3 py-2 text-xs" style={{ color: 'var(--text-secondary)' }}>{m.designation ?? '—'}</td>
                  <td className="px-3 py-2">
                    {status ? (
                      <StatusBadge tone={attendanceStatusTone(status)}>{m.today?.leave ?? status}</StatusBadge>
                    ) : (
                      <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Not marked</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{time(m.today?.inTime)}</td>
                  <td className="px-3 py-2 text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{time(m.today?.outTime)}</td>
                  <td className="px-3 py-2 text-right text-xs tabular-nums" style={{ color: (m.today?.lateMinutes ?? 0) > 0 ? 'var(--color-warning)' : 'var(--text-secondary)' }}>
                    {(m.today?.lateMinutes ?? 0) > 0 ? `${m.today?.lateMinutes}m` : '—'}
                  </td>
                  <td className="px-3 py-2 text-right text-xs tabular-nums" style={{ color: 'var(--text-primary)' }}>{m.leaveAvailable}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}
