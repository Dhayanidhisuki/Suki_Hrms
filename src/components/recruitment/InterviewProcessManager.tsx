/**
 * Interview Process Master — custom list with child level management.
 * BRD §13 — central 6-step stepper config (dept+designation → process).
 *
 * Shown as a section of Recruitment Setup (Interview tab), `embedded`: no page
 * header or group tabs. It keeps its own save (the PUT replaces the whole
 * level list), which the generic Recruitment Setup list can't do safely.
 * Moved here from src/app/masters/interview-process/page.tsx (now a redirect).
 */

'use client';

import { useEmployeeTypes } from '@/components/recruitment/useEmployeeTypes';
import { useCallback, useEffect, useState } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { Button, ConfirmDialog, DataTable, FormModal, PageHeader, StatusPillTabs, useToast, type Column, type FieldDef, type FieldValue, type RepeaterRow } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { CodePill } from '@/components/ui/TableCells';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { codeField } from '@/components/ui/codeField';

interface OrgOption { id: number; name: string; code: string; }
interface InterviewTypeOpt { id: number; typeCode: string; typeName: string; }
interface InterviewLevelOpt { id: number; levelCode: string; levelName: string; }

interface ProcessLevel {
  id?: number;
  interviewLevelId: number;
  interviewTypeId: number;
  sequence: number;
  mandatory: boolean;
  weightage: number;
  passScore?: number | null;
  salaryNegotiationAllowed?: boolean;
  interviewLevel?: InterviewLevelOpt;
  interviewType?: InterviewTypeOpt;
}

interface ProcessRow {
  id: number;
  processCode: string | null;
  processName: string;
  departmentId: number;
  designationId: number;
  employmentType: string | null;
  status: string;
  isActive: boolean;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  department?: OrgOption;
  designation?: OrgOption;
  levels?: ProcessLevel[];
}

interface ApiResponse {
  data: ProcessRow[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

const PROCESS_STATUSES = ['active', 'inactive'];
const PROCESS_TONES = { active: 'success', inactive: 'neutral' } as const;
const getProcessStatus = (r: ProcessRow) => (r.isActive ? 'active' : 'inactive');
// Server-paged list: the API filters (?status=), so the hook only supplies the tab state and must not filter the page itself.
const NO_SERVER_COUNTS: Record<string, number> = {};

interface Props {
  /** Inside Recruitment Setup: no page header / group tabs. */
  embedded?: boolean;
  /** Called after a save or delete (the setup page refreshes its summary). */
  onChanged?: () => void;
}

export default function InterviewProcessManager({ embedded = false, onChanged }: Props) {
  const employeeTypes = useEmployeeTypes();
  const toast = useToast();
  const [records, setRecords] = useState<ProcessRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = usePersistedState('search', '');
  const [page, setPage] = useState(1);
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  const [departments, setDepartments] = useState<OrgOption[]>([]);
  const [designations, setDesignations] = useState<OrgOption[]>([]);
  const [interviewTypes, setInterviewTypes] = useState<InterviewTypeOpt[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ProcessRow | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, FieldValue | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const tabs = useStatusTabs(records, getProcessStatus, {
    statuses: PROCESS_STATUSES,
    tones: PROCESS_TONES,
    includeUnknown: false,
    hideCounts: true,
    serverCounts: NO_SERVER_COUNTS,
  });
  const status = tabs.value;

  useEffect(() => {
    Promise.all([
      fetch('/api/org-options?table=Department').then((r) => r.json()),
      fetch('/api/org-options?table=Designation').then((r) => r.json()),
      fetch('/api/masters/interview-types?limit=100').then((r) => r.json()),
    ]).then(([depts, desigs, types]) => {
      setDepartments(Array.isArray(depts) ? depts : []);
      setDesignations(Array.isArray(desigs) ? desigs : []);
      setInterviewTypes(types?.data ?? []);
    });
  }, []);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(pager.limit), ...(search ? { search } : {}), ...(status ? { status } : {}) });
      const res = await fetch(`/api/masters/interview-processes?${params}`);
      const json: ApiResponse = await res.json();
      setRecords(json.data ?? []);
      setPagination(json.pagination ?? { page: 1, limit: pager.limit, total: 0, totalPages: 0 });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to fetch');
    } finally {
      setLoading(false);
    }
  }, [page, pager.limit, search, status, toast]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const openAdd = () => {
    setEditing(null);
    setInitialValues({ processCode: '', employmentType: '', levelCount: '', levels: [] as unknown as FieldValue });
    setFormOpen(true);
  };

  const openEdit = (row: ProcessRow) => {
    setEditing(row);
    setInitialValues({
      processCode: row.processCode ?? '',
      processName: row.processName,
      departmentId: row.departmentId,
      designationId: row.designationId,
      employmentType: row.employmentType ?? '',
      levelCount: (row.levels ?? []).length || '',
      levels: (row.levels ?? []).map((l, i) => ({
        ...(l.id !== undefined ? { id: l.id } : {}),
        interviewLevelId: l.interviewLevelId,
        levelLabel: `Level ${i + 1}`,
        interviewTypeId: l.interviewTypeId,
        sequence: l.sequence,
        mandatory: l.mandatory,
        weightage: l.weightage,
        passScore: l.passScore ?? 100 - l.weightage,
        salaryNegotiationAllowed: Boolean(l.salaryNegotiationAllowed),
      })) as unknown as FieldValue,
    });
    setFormOpen(true);
  };

  const submit = async (values: Record<string, string | number | boolean>) => {
    const rawLevels = (values.levels as unknown as RepeaterRow[]) ?? [];
    if (rawLevels.some((l) => !l.interviewTypeId)) {
      throw new Error('Choose an interview type for every level.');
    }
    const levels = rawLevels
      .map((l, i) => ({
        ...(l.id !== undefined ? { id: l.id } : {}),
        // An existing level keeps its record; a new one is just "Level n" (made on save).
        ...(l.interviewLevelId ? { interviewLevelId: Number(l.interviewLevelId) } : { levelNo: i + 1 }),
        interviewTypeId: Number(l.interviewTypeId),
        sequence: Number(l.sequence || 1),
        mandatory: Boolean(l.mandatory ?? true),
        weightage: Number(l.weightage || 0),
        salaryNegotiationAllowed: Boolean(l.salaryNegotiationAllowed),
      }));
    const totalWeightage = levels.reduce((s, l) => s + l.weightage, 0);
    if (levels.length && Math.round(totalWeightage) !== 100) {
      throw new Error(`Round weightages must add up to 100% (currently ${Math.round(totalWeightage)}%).`);
    }
    const payload = {
      ...(String(values.processCode ?? '').trim() ? { processCode: String(values.processCode).trim() } : {}),
      processName: String(values.processName).trim(),
      departmentId: Number(values.departmentId),
      designationId: Number(values.designationId),
      employmentType: values.employmentType || null,
      levels,
    };
    const url = editing ? `/api/masters/interview-processes/${editing.id}` : '/api/masters/interview-processes';
    const method = editing ? 'PUT' : 'POST';
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Save failed');
    }
    setFormOpen(false);
    fetchData();
    onChanged?.();
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/masters/interview-processes/${id}`, { method: 'DELETE' });
    if (!res.ok) { toast.error('Delete failed'); return; }
    fetchData();
    onChanged?.();
  };

  // Levels are numbered Level 1 … N: label, sequence and (for new rows) the level number follow the row's position.
  const numbered = (rows: RepeaterRow[]): RepeaterRow[] =>
    rows.map((r, i) => ({
      ...r,
      levelLabel: `Level ${i + 1}`,
      sequence: i + 1,
      passScore: r.weightage === '' || r.weightage === undefined ? '' : 100 - Number(r.weightage),
    }));

  const onFieldChange = (name: string, value: string | number | boolean, values: Record<string, string | number | boolean | undefined>) => {
    type Updates = Record<string, string | number | boolean | undefined>;
    if (name === 'levelCount') {
      // "Number of levels": show exactly that many level rows (keeping what is already filled in), weightage split equally.
      const n = Math.max(0, Math.min(10, Math.floor(Number(value) || 0)));
      if (n === 0) return { levels: [] } as unknown as Updates;
      const current = (values.levels as unknown as RepeaterRow[] | undefined) ?? [];
      const base = Math.floor(10000 / n) / 100;
      const last = Math.round((100 - base * (n - 1)) * 100) / 100;
      const rows = Array.from({ length: n }, (_, i) => ({
        ...(current[i] ?? { interviewTypeId: '', mandatory: true }),
        weightage: i === n - 1 ? last : base,
      }));
      return { levels: numbered(rows), ...(n !== Number(value) ? { levelCount: n } : {}) } as unknown as Updates;
    }
    if (name === 'levels') {
      // Add / Remove on the rows keeps the count box in step.
      const rows = numbered(value as unknown as RepeaterRow[]);
      return { levels: rows, levelCount: rows.length } as unknown as Updates;
    }
  };

  const allColumns: Column<ProcessRow>[] = [
    { key: 'processCode', label: 'Process ID', className: 'whitespace-nowrap', render: (row) => <CodePill value={row.processCode} /> },
    { key: 'processName', label: 'Process Name', className: 'font-medium' },
    { key: 'department', label: 'Department', render: (row) => row.department?.name ?? '—' },
    { key: 'designation', label: 'Designation', render: (row) => row.designation?.name ?? '—' },
    { key: 'employmentType', label: 'Emp Type', render: (row) => row.employmentType ?? '—' },
    { key: 'levels', label: 'Levels', render: (row) => row.levels?.length ?? 0 },
    // Plain text: the rich table turns it into a status badge (no more clipped "Acti…").
    { key: 'status', label: 'Status', className: 'whitespace-nowrap', render: (row) => (row.isActive ? 'Active' : 'Inactive') },
  ];

  // Inside Recruitment Setup the Process ID stays in the form only; the list is tight on width.
  const columns = embedded ? allColumns.filter((c) => c.key !== 'processCode') : allColumns;

  const fields: FieldDef[] = [
    // Locked on Edit. On Add it is swapped for the optional codeField — a typed Process ID is
    // kept, a blank one is generated by the server (PRC001 …).
    { name: 'processCode', label: 'Process ID', type: 'text', disabled: true, helpText: 'Generated automatically' },
    { name: 'processName', label: 'Process Name', type: 'text', required: true, placeholder: 'e.g. Senior Developer Hiring Process' },
    { name: 'departmentId', label: 'Department', type: 'select', required: true, options: departments.map((d) => ({ label: `${d.code} — ${d.name}`, value: d.id })) },
    { name: 'designationId', label: 'Designation', type: 'select', required: true, options: designations.map((d) => ({ label: `${d.code} — ${d.name}`, value: d.id })) },
    { name: 'employmentType', label: 'Employee Type', type: 'select', options: employeeTypes },
    { name: 'levelCount', label: 'Number of levels', type: 'number', required: true, min: 1, max: 10, helpText: 'Type how many levels this process has — that many appear below' },
    {
      name: 'levels',
      label: 'Interview Levels',
      type: 'repeater',
      span: 'full',
      helpText: "Each round's Weightage % must add up to 100% across all rounds. Tick Salary negotiation on the rounds where the interviewer may change the applicant's salary.",
      repeaterConfig: {
        addLabel: 'Add Level',
        columns: [
          { name: 'levelLabel', label: 'Level', type: 'text', disabled: true },
          { name: 'interviewTypeId', label: 'Type', type: 'select', required: true, options: interviewTypes.map((t) => ({ label: t.typeName, value: t.id })) },
          { name: 'sequence', label: 'Seq', type: 'number', hidden: true },
          { name: 'weightage', label: 'Weightage %', type: 'number', required: true },
          { name: 'passScore', label: 'Pass %', type: 'number', disabled: true, helpText: '100 − Weightage' },
          { name: 'salaryNegotiationAllowed', label: 'Salary negotiation', type: 'checkbox', defaultValue: false, helpText: 'Whoever takes this round may change the applicant’s draft salary' },
          { name: 'mandatory', label: 'Mandatory', type: 'checkbox', defaultValue: true, hidden: true },
          { name: 'interviewLevelId', label: 'Level record', type: 'number', hidden: true },
        ],
      },
    },
  ];

  return (
    <div className={embedded ? 'space-y-2' : 'space-y-4'}>
      {!embedded && (
        <>
          <MasterGroupTabs groupLabel="Interview Config" />
          <PageHeader
            title="Interview Process"
            description="The interview stages a department + designation combination goes through, in order — used to build each candidate's interview plan."
            actions={<Button variant="primary" onClick={openAdd}>+ Add Process</Button>}
          />
        </>
      )}

      <DataTable
        columns={columns}
        data={records}
        pagination={pagination}
        loading={loading}
        richCells
        filtersLead
        filters={
          <span className="flex flex-wrap items-center gap-2">
            <StatusPillTabs
              items={tabs.items}
              value={tabs.value}
              onChange={(v) => { tabs.setValue(v); setPage(1); }}
              idPrefix="interview-process-status"
            />
            {embedded && <Button variant="secondary" size="xs" onClick={openAdd}>Add process</Button>}
          </span>
        }
        searchValue={search}
        onSearchChange={(v) => { setSearch(v); setPage(1); }}
        onPageChange={setPage}
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}
        onEdit={openEdit}
        onDelete={(row) => setDeleteId(row.id)}
      />

      <FormModal
        title={editing ? 'Edit Process' : 'Add Process'}
        fields={editing ? fields : fields.map((f) => (f.name === 'processCode' ? codeField({ name: 'processCode', label: 'Process ID' }) : f))}
        initialValues={initialValues}
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        onSubmit={submit}
        onFieldChange={onFieldChange}
        submitLabel={editing ? 'Update' : 'Create'}
        layout="two-column"
        size="lg"
      />

      <ConfirmDialog
        title="Delete Process"
        message="Are you sure you want to soft-delete this interview process?"
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
