'use client';

/**
 * Headcount by Department — clicking a department bar opens its member list.
 *
 * The overview payload only carries counts, so the member list is fetched
 * once, lazily, from /api/employees on first click and grouped client-side
 * by the same field the API buckets by (jobInfos[0].department.name).
 */

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { OverlayModal } from '@/components/ui/OverlayModal';
import { ReportDonutChart, useAccent } from '@/components/ui/ReportCharts';
import { Panel, PanelEmpty } from './Panel';
import type { OverviewData } from './types';
import { empId } from '@/lib/employeeId';

const nf = new Intl.NumberFormat('en-IN');

/** Donut slice order — accent leads, then the shared report palette. */
function sliceColors(accent: string): string[] {
  return [accent, '#10b981', '#f59e0b', '#f43f5e', '#a78bfa', '#38bdf8', '#94a3b8'];
}

const MAX_SLICES = 7;

interface EmployeeListRow {
  id: number;
  employeeCode: string | null;
  oldEmployeeCode?: string | null;
  firstName: string;
  lastName: string | null;
  status?: string;
  jobInfos?: Array<{
    department?: { name: string } | null;
    designation?: { name: string } | null;
    unit?: { name: string } | null;
  }>;
}

function deptOf(e: EmployeeListRow): string {
  return e.jobInfos?.[0]?.department?.name ?? 'Unassigned';
}

function nameOf(e: EmployeeListRow): string {
  return [e.firstName, e.lastName].filter(Boolean).join(' ');
}

export function DepartmentHeadcountPanel({
  headcount,
  orgMatch,
}: {
  headcount: OverviewData['headcount'];
  /** Global Unit / Department / Shift / Employee filter on Admin Overview, by employee code. */
  orgMatch?: (employeeCode: string) => boolean;
}) {
  const [dept, setDept] = useState<string | null>(null);
  const [employees, setEmployees] = useState<EmployeeListRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const fetchStarted = useRef(false);

  /** Members load on first click — headcount itself needs no extra call. */
  const loadMembers = () => {
    if (fetchStarted.current) return;
    fetchStarted.current = true;
    // Active only and uncapped enough for the whole company, so the list matches the headcount count.
    fetch('/api/employees?limit=2000&status=active')
      .then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `Request failed (${res.status})`);
        }
        return res.json();
      })
      .then((json) => setEmployees(json.data ?? []))
      .catch((e) => {
        setLoadError(e instanceof Error ? e.message : 'Could not load employees');
        fetchStarted.current = false;
      });
  };

  const members = useMemo(() => {
    if (!dept || !employees) return [];
    return employees
      .filter((e) => deptOf(e) === dept && (!orgMatch || (!!e.employeeCode && orgMatch(e.employeeCode))))
      .sort((a, b) =>
        (a.employeeCode ?? '').localeCompare(b.employeeCode ?? '') || nameOf(a).localeCompare(nameOf(b))
      );
  }, [dept, employees, orgMatch]);

  const accent = useAccent();
  const colors = useMemo(() => sliceColors(accent), [accent]);

  /** Departments sorted desc, top slices kept — the tail collapses into
      "Other" so the ring stays readable when many departments exist. */
  const slices = useMemo(() => {
    const sorted = [...headcount.byDepartment].sort((a, b) => b.count - a.count);
    const top = sorted.slice(0, MAX_SLICES);
    const rest = sorted.slice(MAX_SLICES);
    const list = rest.length > 0
      ? [...top, { department: 'Other', count: rest.reduce((s, d) => s + d.count, 0) }]
      : top;
    return list.map((d, i) => ({ ...d, color: colors[i % colors.length] }));
  }, [headcount.byDepartment, colors]);

  const openDept = (name: string) => {
    if (!name || name === 'Other') return;
    loadMembers();
    setDept(name);
  };

  return (
    <Panel
      title="Headcount by Department"
      caption={`Active employees · ${nf.format(headcount.total)} total · click a department`}
    >
      {headcount.byDepartment.length === 0 ? (
        <PanelEmpty message="No active employees with a department assigned." />
      ) : (
        <div className="flex items-center gap-4" style={{ height: 232 }}>
          <div className="min-w-0 flex-1 chart-clickable" style={{ height: 232 }}>
            <ReportDonutChart
              data={slices.map((s) => ({ name: s.department, value: s.count, color: s.color }))}
              centerLabel={nf.format(headcount.total)}
              centerSubtext="employees"
              showBadges={false}
              showLegend={false}
            />
          </div>
          <div className="w-[46%] shrink-0 space-y-2 overflow-y-auto" style={{ maxHeight: 232 }}>
            {slices.map((s) => (
              <button
                key={s.department}
                type="button"
                onClick={() => openDept(s.department)}
                className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-[var(--bg-hover)]"
                title={`Open ${s.department}`}
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
                <span className="min-w-0 flex-1 truncate text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                  {s.department}
                </span>
                <span className="text-[12px] font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                  {nf.format(s.count)}
                </span>
                <span className="w-9 text-right text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  {headcount.total > 0 ? Math.round((s.count / headcount.total) * 100) : 0}%
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <OverlayModal
        open={dept != null}
        onClose={() => setDept(null)}
        title={dept ?? 'Department'}
        subtitle={`${nf.format(members.length)} member${members.length === 1 ? '' : 's'}`}
        size="xl"
      >
        {!employees && !loadError ? (
          <p className="pb-6 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
            Loading members…
          </p>
        ) : loadError ? (
          <p className="pb-6 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
            Could not load members: {loadError}
          </p>
        ) : members.length === 0 ? (
          <p className="pb-6 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
            No employees found in {dept}.
          </p>
        ) : (
          <div className="max-h-[60vh] overflow-auto rounded-xl border" style={{ borderColor: 'var(--border-main)' }}>
            <table className="w-full text-[12.5px]">
              <thead className="sticky top-0" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                <tr className="text-left text-[11px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  <th className="px-3 py-2.5 font-semibold">Emp ID</th>
                  <th className="px-3 py-2.5 font-semibold">Employee</th>
                  <th className="px-3 py-2.5 font-semibold">Designation</th>
                  <th className="px-3 py-2.5 font-semibold">Unit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-main)]">
                {members.map((e) => (
                  <tr key={e.id} className="transition-colors hover:bg-[var(--bg-hover)]">
                    <td className="whitespace-nowrap px-3 py-2.5 font-medium" style={{ color: 'var(--text-primary)' }}>
                      {empId(e) || '—'}
                    </td>
                    <td className="px-3 py-2.5 font-medium">
                      <Link href={`/employees/${e.id}`} className="hover:underline" style={{ color: 'var(--primary)' }}>
                        {nameOf(e)}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5" style={{ color: 'var(--text-secondary)' }}>
                      {e.jobInfos?.[0]?.designation?.name ?? '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5" style={{ color: 'var(--text-secondary)' }}>
                      {e.jobInfos?.[0]?.unit?.name ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </OverlayModal>
    </Panel>
  );
}
