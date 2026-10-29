/**
 * Manager Dashboard — team overview for the logged-in manager.
 * Shows KPIs, today's attendance breakdown, pending approvals, and
 * a team list with today's status.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { KPIGrid, KPICard, StatusFilterTabs } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import Link from 'next/link';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';

interface DashboardData {
  teamSize: number;
  presentToday: number;
  absentToday: number;
  onLeaveToday: number;
  missingPunchToday: number;
  lopToday?: number;
  notMarkedToday?: number;
  directReportCount?: number;
  teamListTotal?: number;
  pendingApprovals: {
    mispunch: number;
    ot: number;
    leave: number;
    permission: number;
    salaryRevision: number;
  };
  teamList: Array<{
    id: number;
    employeeCode: string;
    oldEmployeeCode: string | null;
    firstName: string;
    lastName: string;
    statusToday: string;
  }>;
}

const statusColors: Record<string, string> = {
  Present: '#16a34a',
  OnDuty: '#16a34a',
  Absent: '#dc2626',
  Leave: '#2563eb',
  MissingPunch: '#d97706',
  LOP: '#dc2626',
  'Not Marked': '#9ca3af',
};

// Today's attendance status per team member; anything else the API returns still gets its own tab.
const TEAM_STATUSES = ['Present', 'Absent', 'LOP', 'Leave', 'MissingPunch', 'Not Marked'];
const TEAM_LABELS = { missingpunch: 'Missing Punch', onduty: 'On Duty', halfday: 'Half Day', weeklyoff: 'Weekly Off' };
const TEAM_TONES = { lop: 'danger', leave: 'default', missingpunch: 'warning', 'not marked': 'neutral', onduty: 'success' } as const;
const getTeamStatus = (e: DashboardData['teamList'][number]) => e.statusToday;

type TeamMember = DashboardData['teamList'][number];

export default function ManagerDashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const teamList = useMemo(() => data?.teamList ?? [], [data]);
  const teamTabs = useStatusTabs(teamList, getTeamStatus, { statuses: TEAM_STATUSES, labels: TEAM_LABELS, tones: TEAM_TONES });

  // Team rows carry only an id: org placement comes from the employee directory, so these dropdowns appear only
  // for a manager who is allowed to list employees. They cover the team rows loaded (see "showing N of M").
  const directory = useEmployeeDirectory();
  const teamFilterDefs = useMemo<FilterDef<TeamMember>[]>(
    () =>
      directory.byId.size > 0
        ? [
            { key: 'department', label: 'Departments', get: (e) => directory.byId.get(e.id)?.department },
            { key: 'designation', label: 'Designations', get: (e) => directory.byId.get(e.id)?.designation },
            { key: 'employeeType', label: 'Employee Types', get: (e) => directory.byId.get(e.id)?.employeeType },
          ]
        : [],
    [directory],
  );
  const teamFilters = useTableFilters(teamTabs.filtered, teamFilterDefs);

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    const res = await fetch('/api/manager/dashboard');
    if (res.ok) {
      setData(await res.json());
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  if (loading) return <div style={{ padding: 24 }}>Loading manager dashboard…</div>;
  if (!data) return <div style={{ padding: 24 }}>Failed to load. Are you linked to an employee record?</div>;

  const totalPending =
    data.pendingApprovals.mispunch +
    data.pendingApprovals.ot +
    data.pendingApprovals.leave +
    data.pendingApprovals.permission +
    data.pendingApprovals.salaryRevision;

  return (
    <div style={{ padding: 24 }}>
      <h1 style={{ fontSize: 24, fontWeight: 600, marginBottom: 16 }}>Manager Dashboard — My Team</h1>

      <KPIGrid>
        <KPICard
          label="Team Size"
          value={data.teamSize}
          subtitle={data.directReportCount != null ? `${data.directReportCount} direct · ${data.teamSize - data.directReportCount} indirect` : undefined}
          tone="info"
        />
        <KPICard label="Present Today" value={data.presentToday} tone="success" />
        <KPICard
          label="Absent Today"
          value={data.absentToday}
          subtitle={(data.lopToday ?? 0) > 0 ? `incl. ${data.lopToday} LOP` : undefined}
          tone="danger"
        />
        <KPICard label="On Leave Today" value={data.onLeaveToday} tone="info" />
        <KPICard label="Missing Punch" value={data.missingPunchToday} tone="warning" />
        <KPICard label="Not Marked Today" value={data.notMarkedToday ?? 0} subtitle="No attendance row yet" tone="accent" />
        <KPICard label="Pending Approvals" value={totalPending} subtitle="Direct reports, awaiting you" tone="warning" />
      </KPIGrid>

      {/* Pending Approvals Section */}
      <h2 style={{ fontSize: 18, fontWeight: 600, marginTop: 24, marginBottom: 12 }}>Pending Approvals</h2>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <ApprovalLink href="/approvals/workforce/mispunch" label="Mispunch" count={data.pendingApprovals.mispunch} />
        <ApprovalLink href="/approvals/workforce/overtime" label="Overtime" count={data.pendingApprovals.ot} />
        <ApprovalLink href="/approvals/workforce/leave" label="Leave" count={data.pendingApprovals.leave} />
        <ApprovalLink href="/ess/permission" label="Permission" count={data.pendingApprovals.permission} />
        <ApprovalLink href="/payroll/processing/revision" label="Salary Revision" count={data.pendingApprovals.salaryRevision} />
      </div>

      {/* Team List */}
      <h2 style={{ fontSize: 18, fontWeight: 600, marginTop: 24, marginBottom: 12 }}>
        Team — Today's Status
        {data.teamListTotal != null && data.teamListTotal > data.teamList.length && (
          <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--text-muted)', marginLeft: 8 }}>
            showing {data.teamList.length} of {data.teamListTotal}
          </span>
        )}
      </h2>
      {data.teamList.length === 0 ? (
        <div style={{ color: '#888', padding: 16 }}>No team members found.</div>
      ) : (
        <>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <StatusFilterTabs tabs={teamTabs} />
          {teamFilters.controls}
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ borderBottom: '2px solid #ddd', textAlign: 'left' }}>
              <th style={{ padding: '8px 12px' }}>{EMP_ID_LABEL}</th>
              <th style={{ padding: '8px 12px' }}>Name</th>
              <th style={{ padding: '8px 12px' }}>Status Today</th>
            </tr>
          </thead>
          <tbody>
            {teamFilters.filtered.length === 0 && (
              <tr>
                <td colSpan={3} style={{ padding: 16, color: '#888' }}>{teamFilters.activeCount > 0 ? 'No team members match these filters.' : <>No team members with status {teamTabs.items.find((i) => i.value === teamTabs.value)?.label ?? teamTabs.value} today.</>}</td>
              </tr>
            )}
            {teamFilters.filtered.map((emp) => (
              <tr key={emp.id} style={{ borderBottom: '1px solid #eee' }}>
                <td style={{ padding: '8px 12px' }}>{empId(emp)}</td>
                <td style={{ padding: '8px 12px' }}>
                  {emp.firstName} {emp.lastName}
                </td>
                <td style={{ padding: '8px 12px' }}>
                  <span
                    style={{
                      color: statusColors[emp.statusToday] ?? '#666',
                      fontWeight: 500,
                    }}
                  >
                    {emp.statusToday}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </>
      )}
    </div>
  );
}

function ApprovalLink({ href, label, count }: { href: string; label: string; count: number }) {
  return (
    <Link
      href={href}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        padding: '12px 20px',
        border: '1px solid #ddd',
        borderRadius: 6,
        textDecoration: 'none',
        color: count > 0 ? '#d97706' : '#666',
        background: count > 0 ? '#fffbeb' : '#fff',
        minWidth: 120,
      }}
    >
      <span style={{ fontSize: 24, fontWeight: 700 }}>{count}</span>
      <span style={{ fontSize: 12 }}>{label}</span>
    </Link>
  );
}
