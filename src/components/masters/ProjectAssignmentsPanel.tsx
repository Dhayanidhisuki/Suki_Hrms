/**
 * Masters → Projects → "Assign": the employees assigned to one project, with
 * contribution %, effective from/to and batch name. Add / edit / remove go
 * through /api/masters/projects/[id]/assignments; the same rows show on the
 * employee profile's Projects tab (which uses the employee-side twin route).
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  ConfirmDialog,
  DataTable,
  FormModal,
  OverlayModal,
  SearchSelect,
  StatusBadge,
  useToast,
  type BadgeTone,
  type Column,
  type FieldDef,
  type SearchSelectItem,
} from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import { empId } from '@/lib/employeeId';

export interface AssignableProject {
  id: number;
  code: string;
  name: string;
  clientName: string | null;
}

export interface ProjectAssignmentRow {
  id: number;
  projectId: number;
  projectCode: string;
  projectName: string;
  clientName: string | null;
  employeeId: number;
  employeeCode: string;
  oldEmployeeCode?: string | null;
  employeeName: string;
  contributionPercent: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  batchName: string | null;
  remarks: string | null;
  status: 'upcoming' | 'active' | 'ended';
}

interface EmployeeHit {
  id: number;
  employeeCode: string;
  oldEmployeeCode?: string | null;
  firstName: string;
  lastName: string;
}

export const ASSIGNMENT_STATUS_TONE: Record<ProjectAssignmentRow['status'], BadgeTone> = {
  active: 'success',
  upcoming: 'info',
  ended: 'neutral',
};

export const ASSIGNMENT_STATUS_LABEL: Record<ProjectAssignmentRow['status'], string> = {
  active: 'Active',
  upcoming: 'Upcoming',
  ended: 'Ended',
};

/** The four fields both entry points share (the picker for the other side is added by each caller). */
export const ASSIGNMENT_DETAIL_FIELDS: FieldDef[] = [
  { name: 'contributionPercent', label: 'Contribution %', type: 'number', required: true, min: 0.01, max: 100, step: '0.01', placeholder: 'e.g. 50', helpText: "Share of the employee's time on this project" },
  { name: 'batchName', label: 'Batch Name', type: 'text', maxLength: 100, placeholder: 'Optional' },
  { name: 'effectiveFrom', label: 'Effective From', type: 'date', required: true },
  { name: 'effectiveTo', label: 'Effective To', type: 'date', helpText: 'Leave blank for an open-ended assignment' },
  { name: 'remarks', label: 'Remarks', type: 'textarea', maxLength: 500, placeholder: 'Optional' },
];

export const formatPercent = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2)}%`;

interface Props {
  project: AssignableProject | null;
  onClose: () => void;
  /** Fired after any add / edit / remove so the parent table can refresh its counts. */
  onChanged?: () => void;
  /** False for a view-only role: list shows, Add/Edit/Delete don't. */
  canEdit?: boolean;
}

export default function ProjectAssignmentsPanel({ project, onClose, onChanged, canEdit = true }: Props) {
  const toast = useToast();
  const [rows, setRows] = useState<ProjectAssignmentRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ProjectAssignmentRow | null>(null);
  const [deleteRow, setDeleteRow] = useState<ProjectAssignmentRow | null>(null);

  // Employee picker (Add only) — server search, the list is thousands long.
  const [empQuery, setEmpQuery] = useState('');
  const [empItems, setEmpItems] = useState<SearchSelectItem[]>([]);
  const [empLoading, setEmpLoading] = useState(false);
  const [selectedEmp, setSelectedEmp] = useState<EmployeeHit | null>(null);

  const basePath = project ? `/api/masters/projects/${project.id}/assignments` : null;

  const fetchRows = useCallback(async () => {
    if (!basePath) return;
    setLoading(true);
    setRows([]);
    try {
      const res = await fetch(basePath);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Failed to load assignments');
      setRows(json.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load assignments');
    } finally {
      setLoading(false);
    }
  }, [basePath, toast]);

  useEffect(() => {
    if (!project) return;
    // Deferred so the effect body itself doesn't set state (react-hooks/set-state-in-effect).
    queueMicrotask(() => void fetchRows());
  }, [project, fetchRows]);

  useEffect(() => {
    if (!formOpen || editing) return;
    const t = setTimeout(() => {
      const q = empQuery.trim();
      setEmpLoading(true);
      const url = q ? `/api/employees?search=${encodeURIComponent(q)}&limit=15` : '/api/employees?limit=15';
      fetch(url)
        .then(async (r) => {
          const json = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(json.error ?? 'Failed to search employees');
          return json;
        })
        .then((json) =>
          setEmpItems(
            ((json.data ?? []) as EmployeeHit[]).map((e) => ({
              id: String(e.id),
              primary: empId(e),
              secondary: `${e.firstName} ${e.lastName}`.trim(),
            }))
          )
        )
        .catch(() => setEmpItems([]))
        .finally(() => setEmpLoading(false));
    }, 250);
    return () => clearTimeout(t);
  }, [empQuery, formOpen, editing]);

  const openAdd = () => {
    setEditing(null);
    setSelectedEmp(null);
    setEmpQuery('');
    setFormOpen(true);
  };

  const openEdit = (row: ProjectAssignmentRow) => {
    setEditing(row);
    setFormOpen(true);
  };

  const initialValues = useMemo(
    () =>
      editing
        ? {
            contributionPercent: editing.contributionPercent,
            batchName: editing.batchName ?? '',
            effectiveFrom: editing.effectiveFrom,
            effectiveTo: editing.effectiveTo ?? '',
            remarks: editing.remarks ?? '',
          }
        : { effectiveFrom: new Date().toISOString().slice(0, 10) },
    [editing]
  );

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    if (!basePath) return;
    const employeeId = editing ? editing.employeeId : selectedEmp?.id;
    if (!employeeId) throw new Error('Choose an employee to assign');
    const res = await fetch(editing ? `${basePath}/${editing.id}` : basePath, {
      method: editing ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...values, employeeId }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error ?? 'Save failed');
    }
    toast.success(editing ? 'Assignment updated.' : 'Employee assigned.');
    await fetchRows();
    onChanged?.();
  };

  const handleDelete = async () => {
    if (!basePath || !deleteRow) return;
    const res = await fetch(`${basePath}/${deleteRow.id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      toast.error(err.error ?? 'Remove failed');
      return;
    }
    toast.success('Assignment removed.');
    setDeleteRow(null);
    await fetchRows();
    onChanged?.();
  };

  const activeCount = rows.filter((r) => r.status === 'active').length;
  const activeTotal = rows.filter((r) => r.status === 'active').reduce((s, r) => s + r.contributionPercent, 0);

  const columns: Column<ProjectAssignmentRow>[] = [
    {
      key: 'employee',
      label: 'Employee',
      render: (r) => (
        <div className="min-w-0">
          <p className="font-medium" style={{ color: 'var(--text-primary)' }}>{r.employeeName}</p>
          <p className="font-mono text-xs" style={{ color: 'var(--text-muted)' }}>{empId(r)}</p>
        </div>
      ),
    },
    { key: 'batchName', label: 'Batch', render: (r) => r.batchName ?? '—' },
    { key: 'contributionPercent', label: 'Contribution', numeric: true, render: (r) => formatPercent(r.contributionPercent) },
    { key: 'effectiveFrom', label: 'From' },
    { key: 'effectiveTo', label: 'To', render: (r) => r.effectiveTo ?? '—' },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <StatusBadge tone={ASSIGNMENT_STATUS_TONE[r.status]} dot size="xs">
          {ASSIGNMENT_STATUS_LABEL[r.status]}
        </StatusBadge>
      ),
    },
  ];

  if (!project) return null;

  // The Assign form and the Remove confirmation are siblings of the overlay, not
  // children: inside its animated, clipped card they would be trapped under it.
  // layer="nested" lifts them above the overlay (z-60).
  return (
    <>
    <OverlayModal
      open
      size="xl"
      title={`${project.code} — ${project.name}`}
      subtitle={project.clientName ? `Client: ${project.clientName}` : 'Assigned employees'}
      // Esc belongs to the nested form / confirmation while one is open.
      onClose={formOpen || deleteRow !== null ? () => {} : onClose}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            {rows.length === 0
              ? 'No employees assigned yet.'
              : `${rows.length} assignment${rows.length === 1 ? '' : 's'} · ${activeCount} active today · ${formatPercent(activeTotal)} total active contribution`}
          </p>
          {canEdit && (
            <Button variant="primary" size="sm" leftIcon={<Icon name="employee" />} onClick={openAdd}>
              Assign employee
            </Button>
          )}
        </div>

        <DataTable
          columns={columns}
          data={rows}
          loading={loading}
          variant="card"
          emptyMessage="No employees assigned to this project yet."
          onEdit={canEdit ? openEdit : undefined}
          onDelete={canEdit ? (row) => setDeleteRow(row) : undefined}
        />
      </div>
    </OverlayModal>

      <FormModal
        layer="nested"
        title={editing ? `Edit assignment — ${editing.employeeName}` : `Assign employee to ${project.code}`}
        fields={ASSIGNMENT_DETAIL_FIELDS}
        initialValues={initialValues}
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editing ? 'Update' : 'Assign'}
        layout="two-column"
        dirty={!editing && selectedEmp !== null}
      >
        {editing ? (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Employee: <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{editing.employeeName}</span>{' '}
            <span className="font-mono text-xs">({empId(editing)})</span>
          </p>
        ) : (
          <SearchSelect
            label="Employee *"
            placeholder="Search by code or name…"
            query={empQuery}
            onQueryChange={setEmpQuery}
            items={empItems}
            loading={empLoading}
            selected={selectedEmp ? { primary: selectedEmp.employeeCode, secondary: `${selectedEmp.firstName} ${selectedEmp.lastName}`.trim() } : null}
            onSelect={(item) => {
              const [firstName = '', ...rest] = (item.secondary ?? '').split(' ');
              setSelectedEmp({ id: Number(item.id), employeeCode: item.primary, firstName, lastName: rest.join(' ') });
            }}
            onClear={() => setSelectedEmp(null)}
            emptyText="No matching employees"
          />
        )}
      </FormModal>

      <ConfirmDialog
        layer="nested"
        title={deleteRow ? `Remove ${deleteRow.employeeName} from ${project.code}?` : 'Remove assignment'}
        message="The assignment is removed from both the project and the employee's profile. This cannot be undone."
        confirmLabel="Remove"
        isOpen={deleteRow !== null}
        onConfirm={handleDelete}
        onClose={() => setDeleteRow(null)}
      />
    </>
  );
}
