/**
 * Shared screen for Employees > Lifecycle > {Transfer, Promotion,
 * Designation Change} — raises a generic WorkflowRequest (requestTypeCode)
 * that routes subject-manager → HR and applies through changeJob() on final
 * approval (see lib/platform/workflow/handlers/employee-lifecycle).
 *
 * One parametrized component — the three pages differ only in which job
 * fields the request is allowed to change.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Alert,
  Button,
  DataTable,
  FormModal,
  PageHeader,
  SectionCard,
  Spinner,
  StatusBadge,
  StatusFilterTabs,
  statusTone,
  useToast,
  type BadgeTone,
  type Column,
  type FieldDef,
} from '@/components/ui';
import { fetchAllMaster, fetchEmployeeRefs, toOptions, toReportingManagerOptions, type EmployeeRef, type OptionList } from '@/lib/employee-form-fields';
import { formatDate } from '@/lib/format-date';
import { empId } from '@/lib/employeeId';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';

export type LifecycleType = 'transfer' | 'promotion' | 'designation-change';

interface LifecycleRequest {
  id: number;
  requestNo: string;
  title: string;
  subjectEmpId: number | null;
  requesterEmpId: number;
  currentStatus: string;
  submittedAt: string | null;
  createdAt: string;
  payload?: Record<string, unknown> | null;
}

const TYPE_CONFIG: Record<LifecycleType, {
  requestTypeCode: string;
  /** Job fields the request may change — kept in sync with the handler. */
  attributeKeys: string[];
  description: string;
}> = {
  transfer: {
    requestTypeCode: 'EMP_TRANSFER',
    attributeKeys: ['departmentId', 'subDepartmentId', 'unitId', 'locationId', 'costCentreId', 'shiftMasterId', 'reportingManagerId', 'secondReportingManagerId'],
    description: 'Move an employee to a different department, unit, location or reporting line — applied to job history once approved.',
  },
  promotion: {
    requestTypeCode: 'EMP_PROMOTION',
    attributeKeys: ['designationId', 'gradeId', 'levelId'],
    description: 'Raise a promotion — new designation/grade/level takes effect on approval. Salary changes go through Lifecycle > Increment.',
  },
  'designation-change': {
    requestTypeCode: 'EMP_DESIGNATION_CHANGE',
    attributeKeys: ['designationId', 'gradeId', 'levelId'],
    description: 'Change an employee\'s designation/grade/level without a promotion event — applied to job history once approved.',
  },
};

interface Masters {
  departments: OptionList;
  subDepartments: OptionList;
  designations: OptionList;
  grades: OptionList;
  levels: OptionList;
  units: OptionList;
  locations: OptionList;
  costCentres: OptionList;
  shiftMasters: OptionList;
  reportingManagers: EmployeeRef[];
}

function wfTone(s: string): BadgeTone {
  // engine statuses are multi-word ('Pending Approval') — reduce to the
  // single-word vocabulary statusTone() understands.
  const s2 = s.toLowerCase().replace(/ /g, '_');
  if (s2 === 'pending_approval') return statusTone('pending_manager');
  if (s2 === 'validation_failed') return 'danger';
  if (s2 === 'returned') return 'warning';
  return statusTone(s2.replace(/_approval$/, ''));
}

// Workflow engine statuses (WF_STATUS in lib/platform/workflow/types) in lifecycle order.
const WF_STATUSES = ['Draft', 'Submitted', 'Validation Failed', 'Pending Approval', 'Returned', 'Approved', 'Rejected', 'Cancelled', 'Reopened'];
const WF_TONES = { Reopened: 'warning', Returned: 'warning', 'Validation Failed': 'danger', Draft: 'neutral', Submitted: 'default' } as const;
const getRequestStatus = (r: { currentStatus: string }) => r.currentStatus;
// Month of the change: its effective date, else when the request was raised.
const requestMonth = (r: LifecycleRequest) =>
  monthKey(String((r.payload as Record<string, unknown> | null)?.effectiveFrom ?? '')) || monthKey(r.createdAt);

export default function LifecycleRequestPage({ type, title }: { type: LifecycleType; title: string }) {
  const cfg = TYPE_CONFIG[type];
  const toast = useToast();
  const [employees, setEmployees] = useState<EmployeeRef[]>([]);
  const [masters, setMasters] = useState<Masters | null>(null);
  const [meEmpId, setMeEmpId] = useState<number | null>(null);
  const [rows, setRows] = useState<LifecycleRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const tabs = useStatusTabs(rows, getRequestStatus, { statuses: WF_STATUSES, tones: WF_TONES });
  const dir = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<LifecycleRequest>[]>(() => {
    const org = (r: LifecycleRequest) => (r.subjectEmpId != null ? dir.byId.get(r.subjectEmpId) : undefined);
    const defs: FilterDef<LifecycleRequest>[] = [
      { key: 'month', label: 'Months', get: requestMonth, format: formatMonthKey, sort: 'desc' },
    ];
    if (dir.byId.size > 0) {
      defs.push(
        { key: 'department', label: 'Departments', get: (r) => org(r)?.department },
        { key: 'designation', label: 'Designations', get: (r) => org(r)?.designation },
        { key: 'employeeType', label: 'Employee Types', get: (r) => org(r)?.employeeType },
      );
    }
    return defs;
  }, [dir]);
  const f = useTableFilters(tabs.filtered, filterDefs);

  const empName = useCallback(
    (id: number | null) => {
      const e = employees.find((x) => x.id === id);
      return e ? `${e.firstName} ${e.lastName}`.trim() : `#${id ?? '—'}`;
    },
    [employees]
  );

  const load = useCallback(async () => {
    setLoading(true);
    setDenied(false);
    try {
      const res = await fetch(`/api/platform/workflow/requests?requestTypeCode=${cfg.requestTypeCode}&limit=200`);
      if (res.status === 403) {
        // Show an inline explanation rather than a toast and a misleading
        // "No requests yet" table.
        setDenied(true);
        setRows([]);
        return;
      }
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to load requests');
      }
      const j = await res.json();
      setRows(j.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load requests');
    } finally {
      setLoading(false);
    }
  }, [cfg.requestTypeCode, toast]);

  useEffect(() => {
    void load();
    Promise.all([
      fetchEmployeeRefs(),
      fetchAllMaster('departments'),
      fetchAllMaster('sub-departments'),
      fetchAllMaster('designations'),
      fetchAllMaster('grades'),
      fetchAllMaster('levels'),
      fetchAllMaster('units'),
      fetchAllMaster('locations'),
      fetchAllMaster('cost-centres'),
      fetchAllMaster('shift-masters'),
      fetch('/api/auth/me').then((r) => r.json()).catch(() => null),
    ]).then(([emps, departments, subDepartments, designations, grades, levels, units, locations, costCentres, shiftMasters, me]) => {
      setEmployees(emps);
      setMasters({ departments, subDepartments, designations, grades, levels, units, locations, costCentres, shiftMasters, reportingManagers: emps });
      setMeEmpId(me?.employeeId ?? null);
    });
  }, [load]);

  const formFields = useMemo<FieldDef[]>(() => {
    if (!masters) return [];
    const fields: FieldDef[] = [
      {
        name: 'employeeId',
        label: 'Employee',
        type: 'select',
        required: true,
        options: employees.map((e) => ({ label: `${e.firstName} ${e.lastName} (${empId(e)})`, value: e.id })),
      },
      {
        name: 'effectiveFrom',
        label: 'Effective From',
        type: 'date',
        required: true,
        defaultValue: new Date().toISOString().slice(0, 10),
      },
    ];
    const defs: Record<string, FieldDef> = {
      departmentId: { name: 'departmentId', label: 'New Department', type: 'select', options: toOptions(masters.departments) },
      subDepartmentId: { name: 'subDepartmentId', label: 'New Sub-Department', type: 'select', options: toOptions(masters.subDepartments) },
      designationId: { name: 'designationId', label: 'New Designation', type: 'select', options: toOptions(masters.designations) },
      gradeId: { name: 'gradeId', label: 'New Grade', type: 'select', options: toOptions(masters.grades) },
      levelId: { name: 'levelId', label: 'New Level', type: 'select', options: toOptions(masters.levels) },
      unitId: { name: 'unitId', label: 'New Branch / Unit', type: 'select', options: toOptions(masters.units) },
      locationId: { name: 'locationId', label: 'New Location', type: 'select', options: toOptions(masters.locations) },
      costCentreId: { name: 'costCentreId', label: 'New Cost Centre', type: 'select', options: toOptions(masters.costCentres) },
      shiftMasterId: { name: 'shiftMasterId', label: 'New Shift', type: 'select', options: toOptions(masters.shiftMasters) },
      reportingManagerId: { name: 'reportingManagerId', label: 'New Reporting Manager', type: 'select', options: toReportingManagerOptions(masters.reportingManagers) },
      secondReportingManagerId: { name: 'secondReportingManagerId', label: 'New Second Reporting Manager', type: 'select', options: toReportingManagerOptions(masters.reportingManagers) },
    };
    for (const key of cfg.attributeKeys) fields.push(defs[key]);
    fields.push(
      { name: 'changeReference', label: 'Reference', type: 'text', placeholder: 'Order / letter no. (optional)', maxLength: 60 },
      { name: 'remarks', label: 'Remarks', type: 'textarea', placeholder: 'Reason for the change (optional)' },
    );
    return fields;
  }, [masters, employees, cfg.attributeKeys]);

  async function submit(values: Record<string, string | number | boolean>) {
    const employeeId = Number(values.employeeId);
    const payload: Record<string, unknown> = { effectiveFrom: values.effectiveFrom };
    for (const key of cfg.attributeKeys) {
      const v = values[key];
      if (v !== '' && v !== undefined && v !== null) payload[key] = Number(v);
    }
    if (values.changeReference) payload.changeReference = values.changeReference;
    if (values.remarks) payload.remarks = values.remarks;

    const create = await fetch('/api/platform/workflow/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestTypeCode: cfg.requestTypeCode,
        sourceEntityType: 'EMPLOYEE',
        sourceEntityId: employeeId,
        title: `${title} — ${empName(employeeId)}`,
        requesterEmpId: meEmpId ?? undefined,
        subjectEmpId: employeeId,
        payload,
      }),
    });
    if (!create.ok) {
      const j = await create.json().catch(() => ({}));
      throw new Error(j.error ?? 'Failed to create request');
    }
    const draft = await create.json();

    const sub = await fetch(`/api/platform/workflow/requests/${draft.id}/submit`, { method: 'POST' });
    if (!sub.ok) {
      const j = await sub.json().catch(() => ({}));
      throw new Error(j.error ?? `Draft created (${draft.requestNo}) but submit failed`);
    }
    toast.success(`${title} request ${draft.requestNo} submitted for approval.`);
    void load();
  }

  const columns: Column<LifecycleRequest>[] = useMemo(() => [
    { key: 'requestNo', label: 'Request No', render: (r) => <span className="font-mono text-xs">{r.requestNo}</span> },
    { key: 'employee', label: 'Employee', render: (r) => empName(r.subjectEmpId ?? null) },
    {
      key: 'effectiveFrom', label: 'Effective From',
      render: (r) => formatDate(String((r.payload as Record<string, unknown> | null)?.effectiveFrom ?? '')) || '—',
    },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge tone={wfTone(r.currentStatus)}>{r.currentStatus}</StatusBadge> },
    { key: 'submittedAt', label: 'Submitted', render: (r) => (r.submittedAt ? formatDate(r.submittedAt) : '—') },
    { key: 'createdAt', label: 'Raised', render: (r) => formatDate(r.createdAt) },
  ], [empName]);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Employees · Lifecycle" title={title} description={cfg.description} />

      <SectionCard
        title={`${title} Requests`}
        actions={
          <Button variant="primary" size="sm" disabled={denied} onClick={() => setModalOpen(true)}>
            + Raise {title}
          </Button>
        }
      >
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : denied ? (
          <Alert tone="warning">
            You don&apos;t have access to workflow requests, so {title.toLowerCase()} requests can&apos;t be shown or
            raised. Ask an administrator to grant your role the workflow permission (platform.workflow).
          </Alert>
        ) : (
          <>
            <StatusFilterTabs tabs={tabs} />
            <div className="mb-3 flex flex-wrap items-center gap-2">{f.controls}</div>
            <DataTable
              columns={columns}
              data={f.filtered}
              emptyMessage={tabs.value ? `No ${tabs.items.find((i) => i.value === tabs.value)?.label.toLowerCase()} ${title.toLowerCase()} requests.` : `No ${title.toLowerCase()} requests yet.`}
             
            />
          </>
        )}
      </SectionCard>

      <FormModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={`Raise ${title}`}
        fields={formFields}
        onSubmit={async (values) => {
          await submit(values);
          setModalOpen(false);
        }}
        submitLabel="Submit for Approval"
        size="lg"
      />
    </div>
  );
}
