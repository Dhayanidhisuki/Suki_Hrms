'use client';

/**
 * Individual Development Plans (BRD §48/§53) — employee career-development
 * goals tied to competency/skill gaps, target levels, recommended programs
 * and mentors.
 */

import { useState, useEffect, useMemo } from 'react';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, PageHeader, PreviewButton, StatusBadge, StatusFilterTabs } from '@/components/ui';
import type { BadgeTone, Column, FieldDef } from '@/components/ui';
import { exportCsv } from '@/lib/exportCsv';
import { exportXlsx, xlsxBlob } from '@/lib/exportXlsx';
import { printTable } from '@/lib/printTable';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { employeeOrgFilters } from '@/hooks/employeeOrgFilters';

interface Idp {
  id: number;
  employeeId: number;
  title: string;
  goal: string | null;
  targetDate: string | null;
  status: string;
  approvedByUserId: number | null;
  mentorEmployeeId: number | null;
}

const fields: FieldDef[] = [
  { name: 'employeeId', label: 'Employee ID', type: 'number', required: true },
  { name: 'title', label: 'Development Goal Title', type: 'text', required: true },
  { name: 'goal', label: 'Goal / Outcome', type: 'textarea' },
  { name: 'competencyId', label: 'Competency ID', type: 'number' },
  { name: 'skillId', label: 'Skill ID', type: 'number' },
  { name: 'targetLevelId', label: 'Target Level ID', type: 'number' },
  { name: 'trainingProgramId', label: 'Recommended Program ID', type: 'number' },
  { name: 'mentorEmployeeId', label: 'Mentor Employee ID', type: 'number' },
  { name: 'startDate', label: 'Start Date', type: 'date' },
  { name: 'targetDate', label: 'Target Date', type: 'date' },
];

const STATUS_TONE: Record<string, BadgeTone> = {
  ACTIVE: 'info',
  COMPLETED: 'success',
  ON_HOLD: 'warning',
  CANCELLED: 'neutral',
};

const IDP_STATUSES = ['ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED'];
const IDP_TONES = { active: 'default', cancelled: 'neutral' } as const;
const getIdpStatus = (r: Idp) => r.status;

export default function IdpPage() {
  const [rows, setRows] = useState<Idp[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Idp | null>(null);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [refresh, setRefresh] = useState(0);

  const tabs = useStatusTabs(rows, getIdpStatus, { statuses: IDP_STATUSES, tones: IDP_TONES, initial: 'ACTIVE' });
  const dir = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<Idp>[]>(() => employeeOrgFilters<Idp>(dir, (r) => dir.byId.get(r.employeeId)), [dir]);
  const f = useTableFilters(tabs.filtered, filterDefs);

  useEffect(() => {
    let mounted = true;
    fetch('/api/idp')
      .then(async (r) => {
        if (!r.ok) throw new Error('Failed');
        return r.json();
      })
      .then((j) => { if (mounted) setRows(j.data); })
      .catch((e) => { if (mounted) setError(e.message); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [refresh]);

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const res = await fetch(editing ? `/api/idp/${editing.id}` : '/api/idp', {
      method: editing ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });
    if (!res.ok) throw saveError(await res.json().catch(() => null), 'Save failed');
    setEditing(null);
    setRefresh((n) => n + 1);
  };

  const approve = async (id: number) => {
    const res = await fetch(`/api/idp/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'APPROVE' }) });
    if (!res.ok) { setError((await res.json()).error ?? 'Approve failed'); return; }
    setRefresh((n) => n + 1);
  };

  const columns: Column<Idp>[] = [
    { key: 'employeeId', label: 'Employee' },
    { key: 'title', label: 'Goal', sortable: true },
    { key: 'mentorEmployeeId', label: 'Mentor', render: (r) => r.mentorEmployeeId ?? '—' },
    { key: 'targetDate', label: 'Target', render: (r) => r.targetDate?.slice(0, 10) ?? '—' },
    {
      key: 'status', label: 'Status',
      render: (r) => <StatusBadge tone={STATUS_TONE[r.status] ?? 'info'}>{r.status.replace('_', ' ')}</StatusBadge>,
    },
    {
      key: 'actions', label: 'Approval',
      render: (r) => r.approvedByUserId
        ? <span className="text-xs" style={{ color: 'var(--color-success)' }}>Approved</span>
        : <Button size="xs" variant="success" onClick={() => approve(r.id)}>Approve</Button>,
    },
  ];

  const exportRows = () => rows.map((r) => ({ Employee: r.employeeId, Title: r.title, Goal: r.goal ?? '', Mentor: r.mentorEmployeeId ?? '', Target: r.targetDate?.slice(0, 10) ?? '', Status: r.status, Approved: r.approvedByUserId ? 'Yes' : 'No' }));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Learning"
        title="Individual Development Plans"
        description="Career-development goals tied to competency gaps, target levels and mentors."
        actions={
          <>
            <PreviewButton
              source={async () => xlsxBlob(exportRows(), 'IDP')} disabled={!rows.length}
              title="Individual Development Plans"
              fileName="idp.xlsx"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => exportCsv('idp.csv', exportRows())}
            >
              Export CSV
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => exportXlsx('idp.xlsx', exportRows(), 'IDP')}
            >
              Export Excel
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => printTable('Individual Development Plans', [
                { label: 'Employee', value: (r: { employeeId: number }) => r.employeeId },
                { label: 'Title', value: (r: { title: string }) => r.title },
                { label: 'Goal', value: (r: { goal: string | null }) => r.goal },
                { label: 'Mentor', value: (r: { mentorEmployeeId: number | null }) => r.mentorEmployeeId },
                { label: 'Target', value: (r: { targetDate: string | null }) => r.targetDate?.slice(0, 10) },
                { label: 'Status', value: (r: { status: string }) => r.status },
                { label: 'Approved', value: (r: { approvedByUserId: number | null }) => (r.approvedByUserId ? 'Yes' : 'No') },
              ], rows)}
              title="Print or save as PDF via the browser print dialog"
            >
              Print / PDF
            </Button>
            <Button variant="primary" size="sm" onClick={() => { setEditing(null); setModalOpen(true); }}>
              + New IDP
            </Button>
          </>
        }
      />

      <KPIGrid columns={4}>
        <KPICard label="Total Plans" value={rows.length} tone="info" />
        <KPICard label="Active" value={rows.filter((r) => r.status === 'ACTIVE').length} tone="info" />
        <KPICard label="Completed" value={rows.filter((r) => r.status === 'COMPLETED').length} tone="success" />
        <KPICard label="Approved" value={rows.filter((r) => r.approvedByUserId).length} tone="success" />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <StatusFilterTabs tabs={tabs} />
      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        loading={loading}
        filters={f.controls}
        onEdit={(r) => { setEditing(r); setModalOpen(true); }}
        onDelete={(r) => setDeleteId(r.id)}
        emptyMessage={tabs.value ? `No ${tabs.value.replace(/_/g, ' ')} development plans.` : 'No development plans yet.'}
      />

      <FormModal
        title={editing ? 'Edit IDP' : 'New Individual Development Plan'}
        fields={fields}
        initialValues={editing ? { ...editing, targetDate: editing.targetDate?.slice(0, 10) } as Record<string, string | number | boolean> : {}}
        isOpen={modalOpen}
        onClose={() => { setModalOpen(false); setEditing(null); }}
        onSubmit={handleSubmit}
        submitLabel={editing ? 'Update' : 'Create'}
      />

      <ConfirmDialog
        title="Delete IDP"
        message="Delete this development plan?"
        isOpen={deleteId !== null}
        onConfirm={async () => {
          if (deleteId) await fetch(`/api/idp/${deleteId}`, { method: 'DELETE' });
          setDeleteId(null);
          setRefresh((n) => n + 1);
        }}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
