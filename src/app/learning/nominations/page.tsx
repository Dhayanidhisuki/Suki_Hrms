'use client';

import { useState, useEffect } from 'react';
import { saveError, Alert, Button, Checkbox, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, PageHeader, PreviewButton, StatusBadge, StatusPillTabs } from '@/components/ui';
import type { BadgeTone, Column, FieldDef } from '@/components/ui';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { exportCsv } from '@/lib/exportCsv';
import { exportXlsx, xlsxBlob } from '@/lib/exportXlsx';
import { printTable } from '@/lib/printTable';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { usePageSize } from '@/hooks/usePageSize';

interface Nomination {
  id: number;
  trainingScheduleId: number;
  employeeId: number;
  reason: string | null;
  priority: string;
  status: string;
  nominationDate: string;
  createdAt: string;
}

interface ApiResponse {
  data: Nomination[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

const fields: FieldDef[] = [
  { name: 'trainingScheduleId', label: 'Training Schedule ID', type: 'number', required: true, placeholder: 'e.g. 1' },
  { name: 'employeeId', label: 'Employee ID', type: 'number', required: true, placeholder: 'e.g. 101' },
  { name: 'reason', label: 'Reason', type: 'select', options: [
    { value: 'TNA', label: 'TNA' },
    { value: 'SKILL_GAP', label: 'Skill Gap' },
    { value: 'MANDATORY', label: 'Mandatory' },
    { value: 'MANAGER', label: 'Manager Recommendation' },
    { value: 'PLAN', label: 'Training Plan' },
    { value: 'PROMOTION', label: 'Promotion' },
    { value: 'NEW_JOINING', label: 'New Joining' },
  ] },
  { name: 'priority', label: 'Priority', type: 'select', options: [
    { value: 'LOW', label: 'Low' },
    { value: 'MEDIUM', label: 'Medium' },
    { value: 'HIGH', label: 'High' },
  ], defaultValue: 'MEDIUM' },
];

const STATUS_TONE: Record<string, BadgeTone> = {
  PENDING: 'warning',
  NOMINATED: 'warning',
  RETURNED: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
};

// Nomination lifecycle. The list is server-paged, so the pills carry no counts
// and the selected status goes to the API as `status`.
const NOMINATION_STATUSES = ['PENDING', 'NOMINATED', 'RETURNED', 'APPROVED', 'REJECTED', 'CANCELLED'];
const NOMINATION_TONES = { cancelled: 'neutral' } as const;
const getNominationStatus = (n: Nomination) => n.status;
// The API accepts `reason` and `programId` (via the nomination's schedule); both go server-side.
const REASON_OPTIONS = (fields.find((f) => f.name === 'reason')?.options ?? []).map((o) => ({ value: String(o.value), label: o.label }));

export default function NominationsPage() {
  const [records, setRecords] = useState<Nomination[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const tabs = useStatusTabs<Nomination>([], getNominationStatus, { statuses: NOMINATION_STATUSES, tones: NOMINATION_TONES, initial: 'PENDING', hideCounts: true });
  const statusFilter = tabs.value.toUpperCase();
  const [myTeam, setMyTeam] = useState(false);
  const [reasonFilter, setReasonFilter] = useState('');
  const [programFilter, setProgramFilter] = useState('');
  const [programs, setPrograms] = useState<{ value: string; label: string }[]>([]);
  const [page, setPage] = useState(1);
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  const [refresh, setRefresh] = useState(0);

  const [modalOpen, setModalOpen] = useState(false);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  useEffect(() => {
    fetch('/api/training-programs')
      .then((r) => (r.ok ? r.json() : []))
      .then((list: { id: number; name: string }[]) => setPrograms(Array.isArray(list) ? list.map((p) => ({ value: String(p.id), label: p.name })) : []))
      .catch(() => setPrograms([]));
  }, []);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ page: String(page), limit: String(pager.limit), ...(statusFilter ? { status: statusFilter } : {}), ...(myTeam ? { myTeam: '1' } : {}), ...(reasonFilter ? { reason: reasonFilter } : {}), ...(programFilter ? { programId: programFilter } : {}) });
        const res = await fetch(`/api/training-nominations?${params}`);
        if (!res.ok) throw new Error('Failed to fetch');
        const json: ApiResponse = await res.json();
        if (!mounted) return;
        setRecords(json.data);
        setPagination(json.pagination);
      } catch (err) {
        if (!mounted) return;
        setError(err instanceof Error ? err.message : 'Unknown error');
      } finally {
        if (!mounted) return;
        setLoading(false);
      }
    };
    void load();
    return () => { mounted = false; };
  }, [page, pager.limit, statusFilter, myTeam, reasonFilter, programFilter, refresh]);

  const handleAdd = () => {
    setInitialValues({ priority: 'MEDIUM', status: 'PENDING' });
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const payload = { ...values, reason: values.reason || null };
    const res = await fetch('/api/training-nominations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (!res.ok) {
      const err = await res.json();
      throw saveError(err, 'Save failed');
    }
    setRefresh((n) => n + 1);
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/training-nominations/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      setError(err.error ?? 'Cancel failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const handleApprove = async (id: number, action: 'APPROVE' | 'REJECT' | 'RETURN' | 'RESUBMIT') => {
    const res = await fetch(`/api/training-nominations/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
    if (!res.ok) {
      const err = await res.json();
      setError(err.error ?? 'Action failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const columns: Column<Nomination>[] = [
    { key: 'trainingScheduleId', label: 'Schedule', sortable: true },
    { key: 'employeeId', label: 'Employee', sortable: true },
    { key: 'reason', label: 'Reason', render: (row) => row.reason ?? '—' },
    { key: 'priority', label: 'Priority' },
    {
      key: 'status',
      label: 'Status',
      render: (row) => (
        <StatusBadge tone={STATUS_TONE[row.status] ?? 'neutral'}>{row.status}</StatusBadge>
      ),
    },
    {
      key: 'actions',
      label: 'Approve',
      render: (row) =>
        row.status === 'PENDING' || row.status === 'NOMINATED' ? (
          <div className="flex gap-1">
            <Button size="xs" variant="success" onClick={() => handleApprove(row.id, 'APPROVE')}>Approve</Button>
            <Button size="xs" variant="secondary" onClick={() => handleApprove(row.id, 'RETURN')}>Return</Button>
            <Button size="xs" variant="danger" onClick={() => handleApprove(row.id, 'REJECT')}>Reject</Button>
          </div>
        ) : row.status === 'RETURNED' ? (
          <Button size="xs" variant="primary" onClick={() => handleApprove(row.id, 'RESUBMIT')}>Resubmit</Button>
        ) : '—',
    },
  ];

  const pending = records.filter((r) => r.status === 'PENDING').length;
  const approved = records.filter((r) => r.status === 'APPROVED').length;

  const exportRows = () => records.map((r) => ({
    Id: r.id, Schedule: r.trainingScheduleId, Employee: r.employeeId, Reason: r.reason ?? '',
    Priority: r.priority, Status: r.status, Date: r.nominationDate?.slice(0, 10) ?? '',
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Learning"
        title="Training Nominations"
        description="Nominate employees for scheduled trainings and route each nomination through approval."
        actions={
          <>
            <PreviewButton
              source={async () => xlsxBlob(exportRows(), 'Nominations')} disabled={!records.length}
              title="Training Nominations"
              fileName="nominations.xlsx"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => exportCsv('nominations.csv', exportRows())}
            >
              Export CSV
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => exportXlsx('nominations.xlsx', exportRows(), 'Nominations')}
            >
              Export Excel
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => printTable('Training Nominations', [
              { label: 'ID', value: (r: { id: number }) => r.id },
              { label: 'Schedule', value: (r: { trainingScheduleId: number }) => r.trainingScheduleId },
              { label: 'Employee', value: (r: { employeeId: number }) => r.employeeId },
              { label: 'Reason', value: (r: { reason: string | null }) => r.reason },
              { label: 'Priority', value: (r: { priority: string }) => r.priority },
              { label: 'Status', value: (r: { status: string }) => r.status },
              { label: 'Date', value: (r: { nominationDate: string | null }) => r.nominationDate?.slice(0, 10) },
            ], records)}
              title="Print or save as PDF via the browser print dialog"
            >
              Print / PDF
            </Button>
            <Button variant="primary" size="sm" onClick={handleAdd}>
              + Nominate Employee
            </Button>
          </>
        }
      />

      <KPIGrid columns={3}>
        <KPICard label="Total Nominations" value={pagination.total} tone="info" />
        <KPICard label="Pending Approval" value={pending} tone="warning" />
        <KPICard label="Approved" value={approved} tone="success" />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <StatusPillTabs items={tabs.items} value={tabs.value} onChange={(v) => { tabs.setValue(v); setPage(1); }} className="mb-3" />
      <DataTable
        variant="card"
        columns={columns}
        data={records}
        pagination={pagination}
        loading={loading}
        onPageChange={setPage}
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}
        onDelete={(row) => setDeleteId(row.id)}
        emptyMessage={tabs.value ? `No ${tabs.items.find((i) => i.value === tabs.value)?.label.toLowerCase() ?? ''} nominations` : 'No nominations found'}
        filters={
          <>
            <div className="w-52">
              <SearchableSelect
                value={programFilter}
                options={[{ value: '', label: 'All Programs' }, ...programs]}
                onChange={(v) => { setProgramFilter(String(v)); setPage(1); }}
                placeholder="All Programs"
              />
            </div>
            <div className="w-44">
              <SearchableSelect
                value={reasonFilter}
                options={[{ value: '', label: 'All Reasons' }, ...REASON_OPTIONS]}
                onChange={(v) => { setReasonFilter(String(v)); setPage(1); }}
                placeholder="All Reasons"
              />
            </div>
            <Checkbox
              checked={myTeam}
              onChange={(c) => { setMyTeam(c); setPage(1); }}
              label="My Team"
            />
          </>
        }
      />

      <FormModal
        title="Nominate Employee"
        fields={fields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel="Create"
      />

      <ConfirmDialog
        title="Cancel Nomination"
        message="Are you sure you want to cancel this nomination?"
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
