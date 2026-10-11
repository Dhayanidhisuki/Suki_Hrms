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
import { ReportBarChart } from '@/components/ui/ReportCharts';
import { Panel, PanelEmpty } from './Panel';
import type { OverviewData } from './types';

const nf = new Intl.NumberFormat('en-IN');

interface EmployeeListRow {
  id: number;
  employeeCode: string | null;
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
}: {
  headcount: OverviewData['headcount'];
}) {
  const [dept, setDept] = useState<string | null>(null);
  const [employees, setEmployees] = useState<EmployeeListRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const fetchStarted = useRef(false);

  /** Members load on first click — headcount itself needs no extra call. */
  const loadMembers = () => {
    if (fetchStarted.current) return;
    fetchStarted.current = true;
    fetch('/api/employees?limit=500')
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
      .filter((e) => deptOf(e) === dept)
      .sort((a, b) =>
        (a.employeeCode ?? '').localeCompare(b.employeeCode ?? '') || nameOf(a).localeCompare(nameOf(b))
      );
  }, [dept, employees]);

  return (
    <Panel
      title="Headcount by Department"
      caption={`Active employees · ${nf.format(headcount.total)} total · click a bar`}
    >
      {headcount.byDepartment.length === 0 ? (
        <PanelEmpty message="No active employees with a department assigned." />
      ) : (
        <div style={{ height: Math.max(220, headcount.byDepartment.length * 34) }}>
          <ReportBarChart
            data={headcount.byDepartment}
            xKey="department"
            yKey="count"
            horizontal
            categoryWidth={132}
            seriesName="Employees"
            onBarClick={(row) => {
              const name = String((row as { department?: string }).department ?? '');
              if (!name) return;
              loadMembers();
              setDept(name);
            }}
          />
        </div>
      )}

      <OverlayModal
        open={dept != null}
        onClose={() => setDept(null)}
        title={dept ?? 'Department'}
        subtitle={`${nf.format(members.length)} member${members.length === 1 ? '' : 's'}`}
        size="md"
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
          <table className="w-full text-[12.5px]">
            <thead>
              <tr
                className="border-b text-left text-[11px] uppercase tracking-wide"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}
              >
                <th className="pb-2 font-semibold">Employee</th>
                <th className="pb-2 font-semibold">Designation</th>
                <th className="pb-2 font-semibold">Unit</th>
              </tr>
            </thead>
            <tbody>
              {members.map((e) => (
                <tr
                  key={e.id}
                  className="border-b last:border-b-0"
                  style={{ borderColor: 'var(--border-main)' }}
                >
                  <td className="py-2.5 pr-3 font-medium" style={{ color: 'var(--text-primary)' }}>
                    <Link href={`/employees/${e.id}`} className="hover:underline" style={{ color: 'var(--primary)' }}>
                      {e.employeeCode ? `${e.employeeCode} · ` : ''}
                      {nameOf(e)}
                    </Link>
                  </td>
                  <td className="py-2.5 pr-3" style={{ color: 'var(--text-secondary)' }}>
                    {e.jobInfos?.[0]?.designation?.name ?? '—'}
                  </td>
                  <td className="py-2.5" style={{ color: 'var(--text-secondary)' }}>
                    {e.jobInfos?.[0]?.unit?.name ?? '—'}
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
