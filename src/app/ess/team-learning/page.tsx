'use client';

/**
 * Team Learning (Phase 7): a reporting manager's view of their direct reports'
 * learning — skills below the job's level, courses in progress / overdue / done,
 * classroom training, open training needs, and the on-time course KPI. Click a
 * person for the full picture (same panel as the appraisal screens).
 */

import { useEffect, useMemo, useState } from 'react';
import { Alert, DataTable, EmptyState, InfoTip, KPICard, KPIGrid, PageHeader, SectionCard, Spinner, StatusBadge, type Column } from '@/components/ui';
import AppraisalLearningPanel from '@/components/learning/AppraisalLearningPanel';
import OnlineEvaluations from '@/components/learning/OnlineEvaluations';
import { useTableFilters } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { employeeOrgFilters } from '@/hooks/employeeOrgFilters';
import { empId } from '@/lib/employeeId';

interface Member {
  employee: { id: number; employeeCode: string; oldEmployeeCode: string | null; firstName: string; lastName: string };
  skillsTotal: number; skillsShort: number; shortSkills: string[];
  coursesInProgress: number; coursesOverdue: number; coursesDone: number; classroomDone: number;
  openNeeds: number; learningKpi: number | null;
}

const name = (m: Member) => `${m.employee.firstName} ${m.employee.lastName ?? ''}`.trim();

export default function TeamLearningPage() {
  const [members, setMembers] = useState<Member[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Member | null>(null);

  useEffect(() => {
    fetch('/api/learning-summary?team=1')
      .then(async (r) => { const b = await r.json().catch(() => ({})); if (!r.ok) throw new Error(b.error ?? 'Could not load your team'); return b; })
      .then((b) => setMembers(b.members ?? []))
      .catch((e: Error) => { setError(e.message); setMembers([]); });
  }, []);

  // Designation / Employee Type from the employee directory. An ESS manager may not be
  // able to list employees — then the directory is empty and no dropdowns show.
  // Rows are a rolling 12-month summary per person, so there is no period filter.
  const dir = useEmployeeDirectory();
  const filterDefs = useMemo(
    () => employeeOrgFilters<Member>(dir, (m) => dir.byId.get(m.employee.id), ['designation', 'employeeType']),
    [dir],
  );
  const f = useTableFilters(members ?? [], filterDefs);

  const totals = useMemo(() => {
    const list = f.filtered;
    return {
      people: list.length,
      short: list.filter((m) => m.skillsShort > 0).length,
      overdue: list.reduce((s, m) => s + m.coursesOverdue, 0),
      needs: list.reduce((s, m) => s + m.openNeeds, 0),
    };
  }, [f.filtered]);

  const columns: Column<Member>[] = [
    { key: 'name', label: 'Employee', sortable: true, sortValue: (m) => `${name(m)} ${empId(m.employee)}`, render: (m) => (
      <div><div className="font-medium">{name(m)}</div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>{empId(m.employee)}</div></div>
    ) },
    { key: 'skills', label: 'Skills below job level', sortable: true, sortValue: (m) => m.skillsShort, render: (m) => m.skillsTotal === 0 ? '—' : (
      <div>
        <StatusBadge tone={m.skillsShort ? 'warning' : 'success'}>{m.skillsShort ? `${m.skillsShort} of ${m.skillsTotal}` : 'All met'}</StatusBadge>
        {m.shortSkills.length > 0 && <div className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>{m.shortSkills.slice(0, 3).join(', ')}</div>}
      </div>
    ) },
    { key: 'courses', label: 'Courses', sortable: true, sortValue: (m) => m.coursesInProgress, render: (m) => (
      <span className="text-sm">{m.coursesInProgress} in progress{m.coursesOverdue ? <span style={{ color: 'var(--color-danger)' }}> · {m.coursesOverdue} overdue</span> : ''} · {m.coursesDone} done</span>
    ) },
    { key: 'classroom', label: 'Classroom (12 mo)', sortable: true, sortValue: (m) => m.classroomDone, render: (m) => m.classroomDone },
    { key: 'needs', label: 'Open needs', sortable: true, sortValue: (m) => m.openNeeds, render: (m) => m.openNeeds },
    { key: 'kpi', label: 'On-time courses', sortable: true, sortValue: (m) => m.learningKpi ?? -1, render: (m) => m.learningKpi == null ? '—' : (
      <StatusBadge tone={m.learningKpi >= 80 ? 'success' : m.learningKpi >= 50 ? 'warning' : 'danger'}>{m.learningKpi}%</StatusBadge>
    ) },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="My Dashboard"
        title="Team Learning"
        description="Your direct reports' skills against their job's levels, their courses and classroom training. Click a person for details. To rate a skill, open Skill Matrix if you have access, or ask HR."
      />
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}
      {members === null ? (
        <div className="flex justify-center py-10"><Spinner /></div>
      ) : members.length === 0 ? (
        <EmptyState title="No direct reports" description="This page lists people who report to you." />
      ) : (
        <>
          <KPIGrid>
            <KPICard label="Team members" value={totals.people} />
            <KPICard label="Below job level" value={totals.short} tone={totals.short ? 'warning' : 'success'} />
            <KPICard label="Overdue courses" value={totals.overdue} tone={totals.overdue ? 'danger' : 'success'} />
            <KPICard label="Open training needs" value={totals.needs} />
          </KPIGrid>
          {open && (
            <SectionCard
              title={<span>{name(open)} <span className="text-sm font-normal" style={{ color: 'var(--text-muted)' }}>{empId(open.employee)}</span></span>}
              description="Last 12 months"
              actions={<button type="button" className="text-sm font-medium" style={{ color: 'var(--primary)' }} onClick={() => setOpen(null)}>Close</button>}
            >
              <AppraisalLearningPanel employeeId={open.employee.id} />
            </SectionCard>
          )}
          <SectionCard
            title={<span>Team <InfoTip text="On-time courses = of the courses due in the last 12 months, the share finished by the due date. Skills below job level come from the Skill Matrix requirements for each person's department / designation." /></span>}
          >
            <DataTable columns={columns} data={f.filtered} filters={filterDefs.length ? f.controls : undefined} rowKey={(m) => m.employee.id} onRowClick={(m) => setOpen(m)} />
          </SectionCard>
          <OnlineEvaluations teamOnly />
        </>
      )}
    </div>
  );
}
