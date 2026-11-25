/** Right side of Cost Centres & Projects: the selected one's details and employees. */

'use client';

import { Button, DataTable, EmptyState, RowAction, SectionCard, StatusBadge, type Column } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import { formatPercent } from '@/components/masters/ProjectAssignmentsPanel';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { inr } from '@/lib/payrollSummaryTypes';
import { activePercent, activeProjects, runLabel, type CostStructure, type Kind, type Selection, type StructureEmployee } from './types';

interface Props {
  data: CostStructure;
  selected: Selection | null;
  onEdit: (s: Selection) => void;
  onDelete: (s: Selection, name: string) => void;
  onAssign: (s: Selection) => void;
  onManage: (projectId: number) => void;
}

/** Plain values per column, so the table's own search and sort see them. */
interface MemberRow {
  id: number;
  empId: string;
  name: string;
  department: string;
  costCentre: string;
  projects: string;
  share: number;
  gross: number | null;
}

const belongs = (e: StructureEmployee, { kind, id }: Selection) => {
  if (kind === 'cc') return id === 0 ? e.costCentreId === null : e.costCentreId === id;
  if (id === 0) return activeProjects(e).length === 0;
  if (id < 0) return isBelowFull(e);
  return activeProjects(e).some((p) => p.projectId === id);
};

export const isBelowFull = (e: StructureEmployee) => {
  const p = activePercent(e);
  return p > 0 && p < 99.995;
};

const emptyTitle: Record<Kind, [string, string]> = { cc: ['No cost centre', 'No cost centre'], project: ['No project', 'Project below 100%'] };

export default function StructureDetail({ data, selected, onEdit, onDelete, onAssign, onManage }: Props) {
  const cc = selected?.kind === 'cc' ? data.costCentres.find((c) => c.id === selected.id) : undefined;
  const project = selected?.kind === 'project' ? data.projects.find((p) => p.id === selected.id) : undefined;
  const master = cc ?? project;

  if (!selected || (selected.id > 0 && !master)) {
    const none = data.costCentres.length + data.projects.length === 0;
    return (
      <SectionCard>
        <EmptyState
          title={none ? 'Start with a cost centre or a project' : 'Select a cost centre or project'}
          description={none ? 'Add one from the list, then assign employees to it.' : 'Its employees and details show here.'}
        />
      </SectionCard>
    );
  }

  const isCc = selected.kind === 'cc';
  const oneProject = !isCc && selected.id > 0;
  const ccNames = new Map(data.costCentres.map((c) => [c.id, c.name]));
  const projectNames = new Map(data.projects.map((p) => [p.id, p.name]));
  const lines = new Map((data.cost?.lines ?? []).map((l) => [l.employeeId, l]));
  const run = data.cost?.run ?? null;

  const rows: MemberRow[] = data.employees
    .filter((e) => belongs(e, selected))
    .map((e) => {
      const line = lines.get(e.id);
      const paidShare = oneProject && line ? line.shares.filter((s) => s.projectId === selected.id).reduce((sum, s) => sum + s.percentage, 0) : 100;
      return {
        id: e.id,
        empId: e.empId,
        name: e.name,
        department: e.department ?? '—',
        costCentre: e.costCentreId ? (ccNames.get(e.costCentreId) ?? '—') : 'No cost centre',
        projects: activeProjects(e).map((p) => `${projectNames.get(p.projectId) ?? '—'} ${formatPercent(p.percent)}`).join(', ') || 'No project',
        share: oneProject ? activeProjects(e).filter((p) => p.projectId === selected.id).reduce((sum, p) => sum + p.percent, 0) : activePercent(e),
        gross: line ? (line.gross * paidShare) / 100 : null,
      };
    });

  const columns: Column<MemberRow>[] = [
    { key: 'empId', label: EMP_ID_LABEL, sortable: true },
    { key: 'name', label: 'Name', sortable: true },
    { key: 'department', label: 'Department', sortable: true },
    isCc || selected.id < 0 ? { key: 'projects', label: 'Projects', sortable: true } : { key: 'costCentre', label: 'Cost Centre', sortable: true },
  ];
  if (!isCc && selected.id !== 0) {
    columns.push({ key: 'share', label: oneProject ? 'Share' : 'Total', numeric: true, numericValue: (r) => r.share, render: (r) => formatPercent(r.share) });
  }
  if (run) {
    columns.push({
      key: 'gross',
      label: `${runLabel(run)} Gross`,
      numeric: true,
      numericValue: (r) => r.gross ?? 0,
      render: (r) => (r.gross === null ? '—' : inr(r.gross)),
    });
  }

  const title = master?.name ?? emptyTitle[selected.kind][selected.id < 0 ? 1 : 0];
  const facts: [string, string | null][] = cc
    ? [
        ['Department', cc.departmentName],
        ['Budget owner', cc.ownerName],
        ['GL', [cc.glCode, cc.glName].filter(Boolean).join(' · ') || null],
        ['Description', cc.description],
      ]
    : project
      ? [['Client', project.clientName]]
      : [];
  const shownFacts = facts.filter(([, v]) => v);

  return (
    <SectionCard
      flush
      title={
        <>
          <span className="truncate">{title}</span>
          {master && <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>{master.code}</span>}
          {master && <StatusBadge tone={master.isActive ? 'success' : 'neutral'}>{master.isActive ? 'Active' : 'Inactive'}</StatusBadge>}
        </>
      }
      description={`${isCc ? 'Cost centre' : 'Project'} · ${rows.length} employee${rows.length === 1 ? '' : 's'}`}
      actions={
        <>
          {project && (
            <Button size="sm" onClick={() => onManage(project.id)}>{data.can.editMaster ? 'Manage assignments' : 'View assignments'}</Button>
          )}
          {data.can.editMaster && (!master || master.isActive) && (
            <Button size="sm" variant="primary" leftIcon={<Icon name="employee" size={14} />} onClick={() => onAssign(selected)}>Assign</Button>
          )}
          {data.can.editMaster && master && (
            <>
              <RowAction label="Edit" onClick={() => onEdit(selected)}><Icon name="edit" size={15} /></RowAction>
              <RowAction label="Delete" tone="danger" onClick={() => onDelete(selected, master.name)}><Icon name="delete" size={15} /></RowAction>
            </>
          )}
        </>
      }
    >
      {shownFacts.length > 0 && (
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-x-6 gap-y-3 border-b px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>
          {shownFacts.map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-xs" style={{ color: 'var(--text-muted)' }}>{k}</dt>
              <dd className="break-words text-sm" style={{ color: 'var(--text-primary)' }}>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="p-3">
        <DataTable
          key={`${selected.kind}:${selected.id}`}
          columns={columns}
          data={rows}
          emptyMessage="No employees here yet."
          searchPlaceholder="Search employees…"
          clientPaging
          clientPageSize={10}
        />
      </div>
    </SectionCard>
  );
}
