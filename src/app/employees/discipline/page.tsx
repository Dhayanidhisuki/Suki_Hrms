/**
 * Employees > Disciplinary > Discipline Register (2026-12-08) — incidents HR
 * logs against an employee (GET/POST /api/employees/discipline, PATCH/DELETE
 * /api/employees/discipline/[id]). Open and closed incidents count in the
 * appraisal's Attendance & Conduct part by severity; withdrawn ones never do.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button, DataTable, FormModal, InfoTip, PageHeader, RowIconButton, SectionCard, Spinner,
  StatusBadge, StatusFilterTabs, useConfirm, useToast, type BadgeTone, type Column, type FieldDef,
} from '@/components/ui';
import { fetchEmployeeRefs, type EmployeeRef } from '@/lib/employee-form-fields';
import { formatDate } from '@/lib/format-date';
import { EMP_ID_LABEL, empId } from '@/lib/employeeId';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { ACTIONS, INCIDENT_TYPES, SEVERITY_OPTIONS } from '@/lib/discipline/incident';

interface Incident {
  id: number;
  employeeId: number;
  incidentDate: string;
  incidentType: string;
  severity: 'MINOR' | 'MAJOR' | 'SEVERE';
  description: string;
  actionTaken: string;
  letterId: number | null;
  status: 'OPEN' | 'CLOSED' | 'WITHDRAWN';
  closingNote: string | null;
  employee: { id: number; firstName: string; lastName: string | null; employeeCode: string; oldEmployeeCode: string | null } | null;
  letter: { id: number; referenceNo: string | null; letterType: string } | null;
}

interface Letter { id: number; employeeId: number | null; referenceNo: string | null; letterType: string; issuedDate?: string | null; createdAt: string }

const label = (list: readonly { value: string; label: string }[], v: string) => list.find((x) => x.value === v)?.label ?? v;
const SEVERITY_TONE: Record<string, BadgeTone> = { MINOR: 'info', MAJOR: 'warning', SEVERE: 'danger' };
const STATUS_TONES = { OPEN: 'warning', CLOSED: 'success', WITHDRAWN: 'neutral' } as const;
const getStatus = (r: Incident) => r.status;
const todayStr = () => new Date().toISOString().slice(0, 10);

export default function DisciplineRegisterPage() {
  const toast = useToast();
  const { confirm, prompt } = useConfirm();
  const [rows, setRows] = useState<Incident[]>([]);
  const [employees, setEmployees] = useState<EmployeeRef[]>([]);
  const [letters, setLetters] = useState<Letter[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Incident | null>(null);
  const [adding, setAdding] = useState(false);

  const tabs = useStatusTabs(rows, getStatus, { statuses: ['OPEN', 'CLOSED', 'WITHDRAWN'], tones: STATUS_TONES });
  const dir = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<Incident>[]>(() => {
    const org = (r: Incident) => dir.byId.get(r.employeeId);
    const defs: FilterDef<Incident>[] = [
      { key: 'month', label: 'Months', get: (r) => monthKey(r.incidentDate), format: formatMonthKey, sort: 'desc' },
      { key: 'type', label: 'Types', get: (r) => r.incidentType, format: (v) => label(INCIDENT_TYPES, v) },
      { key: 'severity', label: 'Severity', get: (r) => r.severity, format: (v) => label(SEVERITY_OPTIONS, v) },
    ];
    if (dir.byId.size > 0) {
      defs.push(
        { key: 'department', label: 'Departments', get: (r) => org(r)?.department },
        { key: 'designation', label: 'Designations', get: (r) => org(r)?.designation },
      );
    }
    return defs;
  }, [dir]);
  const f = useTableFilters(tabs.filtered, filterDefs);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/employees/discipline');
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Could not load the discipline register');
      setRows(j.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not load the discipline register');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
    fetchEmployeeRefs().then(setEmployees);
    Promise.all(['WARNING_LETTER', 'SHOW_CAUSE'].map((t) => fetch(`/api/letters?letterType=${t}`).then((r) => (r.ok ? r.json() : { data: [] })).catch(() => ({ data: [] }))))
      .then((all) => setLetters(all.flatMap((a: { data?: Letter[] }) => a.data ?? [])));
  }, [load]);

  const empName = useCallback((id: number | null) => {
    const e = employees.find((x) => x.id === id);
    return e ? `${e.firstName} ${e.lastName} (${empId(e)})` : '';
  }, [employees]);

  const fields = useMemo<FieldDef[]>(() => {
    const out: FieldDef[] = [];
    if (!editing) {
      out.push({
        name: 'employeeId', label: 'Employee', type: 'select', required: true,
        options: employees.map((e) => ({ label: `${e.firstName} ${e.lastName} (${empId(e)})`, value: e.id })),
      });
    }
    out.push(
      { name: 'incidentDate', label: 'Incident date', type: 'date', required: true },
      { name: 'incidentType', label: 'Type', type: 'select', required: true, options: INCIDENT_TYPES.map((t) => ({ label: t.label, value: t.value })) },
      {
        name: 'severity', label: 'Severity', type: 'select', required: true,
        options: SEVERITY_OPTIONS.map((t) => ({ label: t.label, value: t.value })),
        helpText: 'Decides how many points the appraisal\'s Attendance & Conduct part loses (set per cycle).',
      },
      { name: 'actionTaken', label: 'Action taken', type: 'select', options: ACTIONS.map((t) => ({ label: t.label, value: t.value })) },
      {
        name: 'letterId', label: 'Linked letter', type: 'select',
        options: [{ label: '— None —', value: '' }, ...letters
          .filter((l) => !editing || l.employeeId === editing.employeeId)
          .map((l) => ({ label: `${l.letterType === 'SHOW_CAUSE' ? 'Show cause' : 'Warning'} · ${l.referenceNo ?? `#${l.id}`}${l.employeeId && !editing ? ` · ${empName(l.employeeId)}` : ''}`, value: l.id }))],
        helpText: 'Optional — a warning letter or show cause notice issued for this incident.',
      },
      { name: 'description', label: 'What happened', type: 'textarea', required: true, maxLength: 1000 },
    );
    return out;
  }, [editing, employees, letters, empName]);

  async function save(values: Record<string, string | number | boolean>) {
    const body: Record<string, unknown> = {
      incidentDate: values.incidentDate, incidentType: values.incidentType, severity: values.severity,
      actionTaken: values.actionTaken || 'NONE', description: values.description,
      letterId: values.letterId ? Number(values.letterId) : null,
    };
    if (!editing) body.employeeId = Number(values.employeeId);
    const res = await fetch(editing ? `/api/employees/discipline/${editing.id}` : '/api/employees/discipline', {
      method: editing ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error ?? 'Could not save the incident');
    toast.success(editing ? 'Incident updated.' : 'Incident recorded.');
    void load();
  }

  const setStatus = useCallback(async (r: Incident, status: 'CLOSED' | 'WITHDRAWN' | 'OPEN') => {
    let closingNote: string | null = r.closingNote;
    if (status !== 'OPEN') {
      closingNote = await prompt({
        title: status === 'CLOSED' ? 'Close incident' : 'Withdraw incident',
        message: status === 'CLOSED'
          ? 'Closed incidents still count in the appraisal. Say how it was resolved.'
          : 'Withdrawn incidents no longer count in the appraisal. Say why it is withdrawn.',
        required: true, multiline: true, confirmLabel: status === 'CLOSED' ? 'Close' : 'Withdraw',
      });
      if (closingNote == null) return;
    }
    const res = await fetch(`/api/employees/discipline/${r.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status, closingNote }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(j.error ?? 'Could not update the incident'); return; }
    toast.success(status === 'OPEN' ? 'Incident reopened.' : status === 'CLOSED' ? 'Incident closed.' : 'Incident withdrawn.');
    void load();
  }, [prompt, toast, load]);

  const remove = useCallback(async (r: Incident) => {
    const ok = await confirm({ title: 'Delete incident', message: 'Delete this incident? Use Withdraw instead to keep a record of it.', confirmLabel: 'Delete', tone: 'danger' });
    if (!ok) return;
    const res = await fetch(`/api/employees/discipline/${r.id}`, { method: 'DELETE' });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(j.error ?? 'Could not delete the incident'); return; }
    toast.success('Incident deleted.');
    void load();
  }, [confirm, toast, load]);

  const columns = useMemo<Column<Incident>[]>(() => [
    { key: 'incidentDate', label: 'Date', render: (r) => formatDate(r.incidentDate) },
    { key: 'employee', label: 'Employee', render: (r) => (r.employee ? `${r.employee.firstName} ${r.employee.lastName ?? ''}`.trim() : '—') },
    { key: 'code', label: EMP_ID_LABEL, render: (r) => <span className="font-mono text-xs">{r.employee ? empId(r.employee) : '—'}</span> },
    { key: 'type', label: 'Type', render: (r) => label(INCIDENT_TYPES, r.incidentType) },
    { key: 'severity', label: 'Severity', render: (r) => <StatusBadge tone={SEVERITY_TONE[r.severity] ?? 'neutral'}>{label(SEVERITY_OPTIONS, r.severity)}</StatusBadge> },
    { key: 'description', label: 'What happened', render: (r) => <span className="line-clamp-2 max-w-xs" title={r.description}>{r.description}</span> },
    { key: 'action', label: 'Action', render: (r) => label(ACTIONS, r.actionTaken) + (r.letter ? ` · ${r.letter.referenceNo ?? `#${r.letter.id}`}` : '') },
    { key: 'status', label: 'Status', render: (r) => <span title={r.closingNote ?? undefined}><StatusBadge tone={STATUS_TONES[r.status]}>{r.status}</StatusBadge></span> },
    {
      key: 'actions', label: '', render: (r) => (
        <div className="flex items-center justify-end gap-1">
          {r.status === 'OPEN' && <Button size="sm" variant="secondary" onClick={(e) => { e.stopPropagation(); void setStatus(r, 'CLOSED'); }}>Close</Button>}
          {r.status !== 'WITHDRAWN' && <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); void setStatus(r, 'WITHDRAWN'); }}>Withdraw</Button>}
          {r.status !== 'OPEN' && <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); void setStatus(r, 'OPEN'); }}>Reopen</Button>}
          <RowIconButton kind="edit" onClick={(e) => { e.stopPropagation(); setEditing(r); }} />
          <RowIconButton kind="delete" onClick={(e) => { e.stopPropagation(); void remove(r); }} />
        </div>
      ),
    },
  ], [setStatus, remove]);

  const open = rows.filter((r) => r.status === 'OPEN').length;
  const severe = rows.filter((r) => r.status !== 'WITHDRAWN' && r.severity === 'SEVERE').length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Employees · Disciplinary"
        title="Discipline Register"
        description="Incidents logged against employees — type, severity, action taken and the letter issued. They count in the appraisal's Attendance & Conduct score."
      />

      <SectionCard
        title={<span className="inline-flex items-center gap-1.5">Incidents <InfoTip text="Open and closed incidents reduce the Attendance & Conduct part of the appraisal for the cycle they fall in (points per severity are set on the cycle). Withdrawn incidents never count." /></span>}
        actions={
          <div className="flex items-center gap-2">
            {rows.length > 0 && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{open} open · {severe} severe</span>}
            <Button variant="primary" size="sm" onClick={() => setAdding(true)}>+ Record Incident</Button>
          </div>
        }
      >
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <>
            <StatusFilterTabs tabs={tabs} />
            <div className="mb-3 flex flex-wrap items-center gap-2">{f.controls}</div>
            <DataTable
              columns={columns}
              data={f.filtered}
              onRowClick={(r) => setEditing(r)}
              emptyMessage={tabs.value ? `No ${tabs.value.toLowerCase()} incidents.` : 'No incidents recorded yet.'}
            />
          </>
        )}
      </SectionCard>

      <FormModal
        isOpen={adding || editing != null}
        onClose={() => { setAdding(false); setEditing(null); }}
        title={editing ? `Edit incident — ${editing.employee ? `${editing.employee.firstName} ${editing.employee.lastName ?? ''}`.trim() : ''}` : 'Record Incident'}
        fields={fields}
        layout="two-column"
        initialValues={editing
          ? {
              incidentDate: editing.incidentDate.slice(0, 10), incidentType: editing.incidentType, severity: editing.severity,
              actionTaken: editing.actionTaken, letterId: editing.letterId ?? '', description: editing.description,
            }
          : { incidentDate: todayStr(), actionTaken: 'NONE', severity: 'MINOR' }}
        onSubmit={async (values) => {
          await save(values);
          setAdding(false);
          setEditing(null);
        }}
        submitLabel={editing ? 'Save' : 'Record Incident'}
      />
    </div>
  );
}
