/**
 * Interview Process Master — custom page with child level management.
 * BRD §13 — central 6-step stepper config (dept+designation → process).
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, ConfirmDialog, DataTable, FormModal, PageHeader, StatusPillTabs, useToast, type Column, type FieldDef, type FieldValue, type RepeaterRow } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';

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
  interviewLevel?: InterviewLevelOpt;
  interviewType?: InterviewTypeOpt;
}

interface ProcessRow {
  id: number;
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

export default function InterviewProcessPage() {
  const toast = useToast();
  const [records, setRecords] = useState<ProcessRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 0 });
  const [departments, setDepartments] = useState<OrgOption[]>([]);
  const [designations, setDesignations] = useState<OrgOption[]>([]);
  const [interviewTypes, setInterviewTypes] = useState<InterviewTypeOpt[]>([]);
  const [interviewLevels, setInterviewLevels] = useState<InterviewLevelOpt[]>([]);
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
      fetch('/api/masters/interview-levels?limit=100').then((r) => r.json()),
    ]).then(([depts, desigs, types, levs]) => {
      setDepartments(Array.isArray(depts) ? depts : []);
      setDesignations(Array.isArray(desigs) ? desigs : []);
      setInterviewTypes(types?.data ?? []);
      setInterviewLevels(levs?.data ?? []);
    });
  }, []);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '20', ...(search ? { search } : {}), ...(status ? { status } : {}) });
      const res = await fetch(`/api/masters/interview-processes?${params}`);
      const json: ApiResponse = await res.json();
      setRecords(json.data ?? []);
      setPagination(json.pagination ?? { page: 1, limit: 20, total: 0, totalPages: 0 });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to fetch');
    } finally {
      setLoading(false);
    }
  }, [page, search, status, toast]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const openAdd = () => {
    setEditing(null);
    setInitialValues({ employmentType: '', levels: [] as unknown as FieldValue });
    setFormOpen(true);
  };

  const openEdit = (row: ProcessRow) => {
    setEditing(row);
    setInitialValues({
      processName: row.processName,
      departmentId: row.departmentId,
      designationId: row.designationId,
      employmentType: row.employmentType ?? '',
      levels: (row.levels ?? []).map((l) => ({
        ...(l.id !== undefined ? { id: l.id } : {}),
        interviewLevelId: l.interviewLevelId,
        interviewTypeId: l.interviewTypeId,
        sequence: l.sequence,
        mandatory: l.mandatory,
        weightage: l.weightage,
        passScore: l.passScore ?? 100 - l.weightage,
      })) as unknown as FieldValue,
    });
    setFormOpen(true);
  };

  const submit = async (values: Record<string, string | number | boolean>) => {
    const rawLevels = (values.levels as unknown as RepeaterRow[]) ?? [];
    const levels = rawLevels
      .filter((l) => l.interviewLevelId && l.interviewTypeId)
      .map((l) => ({
        ...(l.id !== undefined ? { id: l.id } : {}),
        interviewLevelId: Number(l.interviewLevelId),
        interviewTypeId: Number(l.interviewTypeId),
        sequence: Number(l.sequence || 1),
        mandatory: Boolean(l.mandatory ?? true),
        weightage: Number(l.weightage || 0),
      }));
    const totalWeightage = levels.reduce((s, l) => s + l.weightage, 0);
    if (levels.length && Math.round(totalWeightage) !== 100) {
      throw new Error(`Round weightages must add up to 100% (currently ${Math.round(totalWeightage)}%).`);
    }
    const payload = {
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
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/masters/interview-processes/${id}`, { method: 'DELETE' });
    if (!res.ok) { toast.error('Delete failed'); return; }
    fetchData();
  };

  const onFieldChange = (name: string, value: string | number | boolean) => {
    if (name !== 'levels') return;
    const rows = (value as unknown as RepeaterRow[]).map((r) => ({
      ...r,
      passScore: r.weightage === '' || r.weightage === undefined ? '' : 100 - Number(r.weightage),
    }));
    return { levels: rows } as unknown as Record<string, string | number | boolean | undefined>;
  };

  const columns: Column<ProcessRow>[] = [
    { key: 'processName', label: 'Process Name', className: 'font-medium' },
    { key: 'department', label: 'Department', render: (row) => row.department?.name ?? '—' },
    { key: 'designation', label: 'Designation', render: (row) => row.designation?.name ?? '—' },
    { key: 'employmentType', label: 'Emp Type', render: (row) => row.employmentType ?? '—' },
    { key: 'levels', label: 'Levels', render: (row) => row.levels?.length ?? 0 },
    { key: 'status', label: 'Status', render: (row) => (
      <span
        className="px-2 py-0.5 text-xs font-medium rounded-full"
        style={{
          backgroundColor: row.isActive ? 'var(--color-success-bg)' : 'var(--color-danger-bg)',
          color: row.isActive ? 'var(--color-success-text)' : 'var(--color-danger-text)',
        }}
      >
        {row.status}
      </span>
    )},
  ];

  const fields: FieldDef[] = [
    { name: 'processName', label: 'Process Name', type: 'text', required: true, placeholder: 'e.g. Senior Developer Hiring Process' },
    { name: 'departmentId', label: 'Department', type: 'select', required: true, options: departments.map((d) => ({ label: `${d.code} — ${d.name}`, value: d.id })) },
    { name: 'designationId', label: 'Designation', type: 'select', required: true, options: designations.map((d) => ({ label: `${d.code} — ${d.name}`, value: d.id })) },
    { name: 'employmentType', label: 'Employment Type', type: 'text', placeholder: 'e.g. Full-time, Contract' },
    {
      name: 'levels',
      label: 'Interview Levels',
      type: 'repeater',
      span: 'full',
      helpText: "Each round's Weightage % must add up to 100% across all rounds.",
      repeaterConfig: {
        addLabel: 'Add Level',
        columns: [
          { name: 'interviewLevelId', label: 'Level', type: 'select', required: true, options: interviewLevels.map((l) => ({ label: l.levelName, value: l.id })) },
          { name: 'interviewTypeId', label: 'Type', type: 'select', required: true, options: interviewTypes.map((t) => ({ label: t.typeName, value: t.id })) },
          { name: 'sequence', label: 'Seq', type: 'number', defaultValue: 1 },
          { name: 'weightage', label: 'Weightage %', type: 'number', required: true },
          { name: 'passScore', label: 'Pass %', type: 'number', disabled: true, helpText: '100 − Weightage' },
          { name: 'mandatory', label: 'Mandatory', type: 'checkbox', defaultValue: true, hidden: true },
        ],
      },
    },
  ];

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Interview Config" />
      <PageHeader
        title="Interview Process"
        description="The interview stages a department + designation combination goes through, in order — used to build each candidate's interview plan."
        actions={<Button variant="primary" onClick={openAdd}>+ Add Process</Button>}
      />

      <DataTable
        columns={columns}
        data={records}
        pagination={pagination}
        loading={loading}
        filtersLead
        filters={
          <StatusPillTabs
            items={tabs.items}
            value={tabs.value}
            onChange={(v) => { tabs.setValue(v); setPage(1); }}
            idPrefix="interview-process-status"
          />
        }
        searchValue={search}
        onSearchChange={(v) => { setSearch(v); setPage(1); }}
        onPageChange={setPage}
        onEdit={openEdit}
        onDelete={(row) => setDeleteId(row.id)}
      />

      <FormModal
        title={editing ? 'Edit Process' : 'Add Process'}
        fields={fields}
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
