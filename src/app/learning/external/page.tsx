'use client';

/**
 * External Training (BRD §35) — provider-managed trainings with commercial
 * tracking: PO → invoice → payment → certificate.
 */

import { useState, useEffect } from 'react';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, OverlayModal, PageHeader, PreviewButton, SearchableSelect, StatusBadge, StatusFilterTabs } from '@/components/ui';
import type { BadgeTone, ButtonVariant, Column, FieldDef } from '@/components/ui';
import { exportCsv } from '@/lib/exportCsv';
import { exportXlsx, xlsxBlob } from '@/lib/exportXlsx';
import { printTable } from '@/lib/printTable';
import { empId } from '@/lib/employeeId';
import { useWaitingManagers, WaitingManagerNote } from '@/components/approvals/WaitingManager';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';

interface ExtTraining {
  id: number;
  title: string;
  providerName: string;
  providerId: number | null;
  providerContact: string | null;
  trainerName: string | null;
  startDate: string | null;
  endDate: string | null;
  poNumber: string | null;
  poAmount: number | null;
  invoiceNumber: string | null;
  invoiceAmount: number | null;
  paymentStatus: string;
  paidAmount: number | null;
  certificateIssued: boolean;
  status: string;
  participants?: Participant[];
}

interface Participant {
  id: number;
  employeeId: number;
  status: string;
  certificateId: number | null;
  feedbackRating: number | null;
  feedbackComments: string | null;
  effectivenessRating: string | null;
}

interface Provider { id: number; name: string }
interface Employee { id: number; firstName: string; lastName: string | null; employeeCode: string; oldEmployeeCode: string | null }
interface Certificate { id: number; certificateNumber: string | null; employeeId: number }

const baseFields: FieldDef[] = [
  { name: 'title', label: 'Title', type: 'text', required: true },
  { name: 'providerName', label: 'Provider (free text or pick master below)', type: 'text' },
  { name: 'providerContact', label: 'Provider Contact', type: 'text' },
  { name: 'trainerName', label: 'External Trainer Name', type: 'text' },
  { name: 'startDate', label: 'Start Date', type: 'date' },
  { name: 'endDate', label: 'End Date', type: 'date' },
  { name: 'poNumber', label: 'PO Number', type: 'text' },
  { name: 'poAmount', label: 'PO Amount', type: 'number' },
  { name: 'invoiceNumber', label: 'Invoice Number', type: 'text' },
  { name: 'invoiceAmount', label: 'Invoice Amount', type: 'number' },
  { name: 'paidAmount', label: 'Paid Amount', type: 'number' },
  { name: 'paymentStatus', label: 'Payment', type: 'select', options: ['UNPAID', 'PARTIAL', 'PAID'].map((v) => ({ value: v, label: v })), defaultValue: 'UNPAID' },
  { name: 'status', label: 'Status', type: 'select', options: ['PLANNED', 'APPROVED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'].map((v) => ({ value: v, label: v })), defaultValue: 'PLANNED' },
];

const STATUS_TONE: Record<string, BadgeTone> = {
  PLANNED: 'info',
  SUBMITTED: 'warning',
  UNDER_REVIEW: 'warning',
  RETURNED: 'warning',
  APPROVED: 'success',
  IN_PROGRESS: 'warning',
  COMPLETED: 'success',
  CANCELLED: 'neutral',
  REJECTED: 'danger',
  PAID: 'success',
  PARTIAL: 'warning',
  UNPAID: 'danger',
};

// Tabs follow the §21 workflow. SUBMITTED and UNDER_REVIEW are both "waiting on a
// reviewer", so they share one In Review tab.
const EXT_STATUSES = ['PLANNED', 'IN_REVIEW', 'APPROVED', 'IN_PROGRESS', 'COMPLETED', 'RETURNED', 'REJECTED', 'CANCELLED'];
const EXT_LABELS = { in_review: 'In Review' };
const EXT_TONES = { planned: 'default', in_review: 'warning', in_progress: 'warning', returned: 'warning', cancelled: 'neutral' } as const;
const getExtStatus = (r: ExtTraining) => (r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW' ? 'IN_REVIEW' : r.status);

// §21 workflow actions offered per status.
const ACTIONS: Record<string, { action: string; label: string; variant: ButtonVariant }[]> = {
  PLANNED: [{ action: 'SUBMIT', label: 'Submit', variant: 'primary' }],
  RETURNED: [{ action: 'RESUBMIT', label: 'Resubmit', variant: 'primary' }],
  SUBMITTED: [
    { action: 'APPROVE', label: 'Approve', variant: 'success' },
    { action: 'RETURN', label: 'Return', variant: 'secondary' },
    { action: 'REJECT', label: 'Reject', variant: 'danger' },
  ],
  UNDER_REVIEW: [
    { action: 'APPROVE', label: 'Approve', variant: 'success' },
    { action: 'RETURN', label: 'Return', variant: 'secondary' },
    { action: 'REJECT', label: 'Reject', variant: 'danger' },
  ],
  APPROVED: [
    { action: 'START', label: 'Start', variant: 'primary' },
    { action: 'COMPLETE', label: 'Complete', variant: 'success' },
    { action: 'CANCEL', label: 'Cancel', variant: 'danger' },
  ],
  IN_PROGRESS: [{ action: 'COMPLETE', label: 'Complete', variant: 'success' }],
};

const EXT_FILTERS: FilterDef<ExtTraining>[] = [
  { key: 'month', label: 'Months', get: (r) => monthKey(r.startDate), format: formatMonthKey, sort: 'desc' },
  { key: 'provider', label: 'Providers', get: (r) => r.providerName, width: 'w-48' },
  { key: 'payment', label: 'Payments', get: (r) => r.paymentStatus, width: 'w-40' },
];

export default function ExternalTrainingsPage() {

  const [rows, setRows] = useState<ExtTraining[]>([]);
  const waiting = useWaitingManagers('TRAINING_EXTERNAL', rows);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ExtTraining | null>(null);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [partForId, setPartForId] = useState<number | null>(null);
  const [partEmployeeId, setPartEmployeeId] = useState('');
  // REJECT/RETURN/CANCEL collect an optional reason — gated by ConfirmDialog
  // instead of window.prompt.
  const [actionConfirm, setActionConfirm] = useState<{ id: number; action: string; label: string } | null>(null);
  const [actionReason, setActionReason] = useState('');

  const tabs = useStatusTabs(rows, getExtStatus, { statuses: EXT_STATUSES, labels: EXT_LABELS, tones: EXT_TONES });
  const f = useTableFilters(tabs.filtered, EXT_FILTERS);

  const empLabel = (e: Employee) => `${e.firstName} ${e.lastName ?? ''} (${empId(e)})`.trim();
  const empName = (id: number) => { const e = employees.find((x) => x.id === id); return e ? empLabel(e) : `#${id}`; };

  useEffect(() => {
    let mounted = true;
    Promise.all([
      fetch('/api/external-trainings').then((r) => r.json()),
      fetch('/api/training-providers').then((r) => r.json()).catch(() => ({ data: [] })),
      fetch('/api/employees?limit=500').then((r) => r.json()).catch(() => ({ data: [] })),
      fetch('/api/training-certificates').then((r) => r.json()).catch(() => ({ data: [] })),
    ]).then(([ext, prov, emp, cert]) => {
      if (!mounted) return;
      setRows(ext.data ?? []);
      setProviders(Array.isArray(prov) ? prov : prov.data ?? []);
      setEmployees(Array.isArray(emp) ? emp : emp.data ?? []);
      setCertificates(Array.isArray(cert) ? cert : cert.data ?? []);
    }).catch((e) => { if (mounted) setError(e.message); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [refresh]);

  // §35: providerId select comes from the TrainingProvider master; the API
  // resolves providerName/providerContact from it when free text is blank.
  const fields: FieldDef[] = [
    baseFields[0], // title
    { name: 'providerId', label: 'Provider Master', type: 'select', options: providers.map((p) => ({ label: p.name, value: p.id })) },
    ...baseFields.slice(1),
  ];

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const res = await fetch(editing ? `/api/external-trainings/${editing.id}` : '/api/external-trainings', {
      method: editing ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });
    if (!res.ok) throw saveError(await res.json().catch(() => null), 'Save failed');
    setEditing(null);
    setRefresh((n) => n + 1);
  };

  const badge = (v: string) => (
    <StatusBadge tone={STATUS_TONE[v] ?? 'info'}>{v.replace('_', ' ')}</StatusBadge>
  );

  const handleAction = async (id: number, action: string, reason: string | null = null) => {
    const res = await fetch(`/api/external-trainings/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, reason }),
    });
    if (!res.ok) {
      setError((await res.json()).error ?? `${action} failed`);
      return;
    }
    setRefresh((n) => n + 1);
  };

  // REJECT/RETURN/CANCEL were the actions that asked for a reason — the same
  // ones now gated by the reason ConfirmDialog; everything else fires directly.
  const runAction = (id: number, a: { action: string; label: string }) => {
    if (['REJECT', 'RETURN', 'CANCEL'].includes(a.action)) {
      setActionReason('');
      setActionConfirm({ id, action: a.action, label: a.label });
    } else {
      void handleAction(id, a.action);
    }
  };

  const columns: Column<ExtTraining>[] = [
    { key: 'title', label: 'Training', sortable: true },
    { key: 'providerName', label: 'Provider' },
    { key: 'trainerName', label: 'Trainer', render: (r) => r.trainerName ?? '—' },
    { key: 'startDate', label: 'Dates', render: (r) => (r.startDate ? `${r.startDate.slice(0, 10)} → ${r.endDate?.slice(0, 10) ?? '—'}` : '—') },
    { key: 'poNumber', label: 'PO', render: (r) => (r.poNumber ? `${r.poNumber} (${r.poAmount ?? '—'})` : '—') },
    { key: 'invoiceNumber', label: 'Invoice', render: (r) => (r.invoiceNumber ? `${r.invoiceNumber} (${r.invoiceAmount ?? '—'})` : '—') },
    { key: 'paymentStatus', label: 'Payment', render: (r) => badge(r.paymentStatus) },
    { key: 'status', label: 'Status', render: (r) => <div>{badge(r.status)}<WaitingManagerNote row={waiting.get(r.id)} /></div> },
    { key: 'participants', label: 'Participants', render: (r) => (
      <Button size="xs" variant="secondary" onClick={() => setPartForId(r.id)}>
        {r.participants?.length ?? 0} people
      </Button>
    ) },
    { key: 'id', label: 'Workflow', render: (r) => (
      <div className="flex flex-wrap gap-1.5">
        {(ACTIONS[r.status] ?? []).map((a) => (
          <Button
            key={a.action}
            size="xs"
            variant={a.variant}
            onClick={() => runAction(r.id, a)}
            style={a.action === 'RETURN' ? { color: 'var(--color-warning)' } : undefined}
          >
            {a.label}
          </Button>
        ))}
      </div>
    ) },
  ];

  const partFor = rows.find((r) => r.id === partForId) ?? null;

  const addParticipant = async () => {
    if (!partForId || !partEmployeeId) return;
    const res = await fetch(`/api/external-trainings/${partForId}/participants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ employeeId: Number(partEmployeeId) }),
    });
    if (!res.ok) { setError((await res.json()).error ?? 'Add failed'); return; }
    setPartEmployeeId('');
    setRefresh((n) => n + 1);
  };

  const updateParticipant = async (participantId: number, patch: Record<string, unknown>) => {
    if (!partForId) return;
    const res = await fetch(`/api/external-trainings/${partForId}/participants`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ participantId, ...patch }),
    });
    if (!res.ok) { setError((await res.json()).error ?? 'Update failed'); return; }
    setRefresh((n) => n + 1);
  };

  const removeParticipant = async (participantId: number) => {
    if (!partForId) return;
    const res = await fetch(`/api/external-trainings/${partForId}/participants?participantId=${participantId}`, { method: 'DELETE' });
    if (!res.ok) { setError((await res.json()).error ?? 'Remove failed'); return; }
    setRefresh((n) => n + 1);
  };

  const totalCost = rows.reduce((s, r) => s + Number(r.invoiceAmount ?? r.poAmount ?? 0), 0);
  const totalPaid = rows.reduce((s, r) => s + Number(r.paidAmount ?? 0), 0);

  const exportRows = () => rows.map((r) => ({ Title: r.title, Provider: r.providerName, Trainer: r.trainerName ?? '', PO: r.poNumber ?? '', Invoice: r.invoiceNumber ?? '', Amount: r.invoiceAmount ?? r.poAmount ?? '', Paid: r.paidAmount ?? '', Payment: r.paymentStatus, Status: r.status }));

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="External Trainings"
        description="Provider-managed trainings with commercial tracking: PO → invoice → payment → certificate."
        actions={
          <>
            <PreviewButton
              source={async () => xlsxBlob(exportRows(), 'External Trainings')} disabled={!rows.length}
              title="External Trainings"
              fileName="external-trainings.xlsx"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => exportCsv('external-trainings.csv', exportRows())}
            >
              Export CSV
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => exportXlsx('external-trainings.xlsx', exportRows(), 'External Trainings')}
            >
              Export Excel
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => printTable('External Trainings', [
              { label: 'Title', value: (r: ExtTraining) => r.title },
              { label: 'Provider', value: (r) => r.providerName },
              { label: 'Dates', value: (r) => (r.startDate ? `${r.startDate.slice(0, 10)} → ${r.endDate?.slice(0, 10) ?? ''}` : '') },
              { label: 'PO', value: (r) => r.poNumber },
              { label: 'Invoice', value: (r) => r.invoiceNumber },
              { label: 'Amount', value: (r) => r.invoiceAmount ?? r.poAmount },
              { label: 'Paid', value: (r) => r.paidAmount },
              { label: 'Payment', value: (r) => r.paymentStatus },
              { label: 'Status', value: (r) => r.status },
            ], rows)}
              title="Print or save as PDF via the browser print dialog"
            >
              Print / PDF
            </Button>
            <Button variant="primary" size="sm" onClick={() => { setEditing(null); setModalOpen(true); }}>
              + External Training
            </Button>
          </>
        }
      />

      <KPIGrid columns={4}>
        <KPICard label="Trainings" value={rows.length} tone="info" />
        <KPICard label="Total Cost" value={totalCost} tone="info" />
        <KPICard label="Paid" value={totalPaid} tone="success" />
        <KPICard label="Unpaid" value={rows.filter((r) => r.paymentStatus !== 'PAID').length} tone="warning" />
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
        emptyMessage={tabs.value ? `No ${tabs.value.replace(/_/g, ' ')} external trainings.` : 'No external trainings yet.'}
      />

      <FormModal
        title={editing ? 'Edit External Training' : 'New External Training'}
        fields={fields}
        initialValues={editing ? {
          ...editing,
          participants: undefined,
          startDate: editing.startDate?.slice(0, 10), endDate: editing.endDate?.slice(0, 10),
        } as unknown as Record<string, string | number | boolean> : {}}
        isOpen={modalOpen}
        onClose={() => { setModalOpen(false); setEditing(null); }}
        onSubmit={handleSubmit}
        submitLabel={editing ? 'Update' : 'Create'}
        layout="two-column"
      />

      <ConfirmDialog
        title="Delete External Training"
        message="Delete this external training record?"
        isOpen={deleteId !== null}
        onConfirm={async () => {
          if (deleteId) {
            const res = await fetch(`/api/external-trainings/${deleteId}`, { method: 'DELETE' });
            if (!res.ok) setError((await res.json()).error ?? 'Delete failed');
          }
          setDeleteId(null);
          setRefresh((n) => n + 1);
        }}
        onClose={() => setDeleteId(null)}
      />

      <ConfirmDialog
        title={actionConfirm ? `${actionConfirm.label} External Training` : ''}
        message={
          <span className="block">
            {actionConfirm?.label} this external training? You can note a reason below (optional).
            <textarea
              value={actionReason}
              onChange={(e) => setActionReason(e.target.value)}
              rows={2}
              placeholder="Reason (optional)"
              className="form-control mt-2"
            />
          </span>
        }
        confirmLabel={actionConfirm?.label ?? 'Confirm'}
        isOpen={actionConfirm !== null}
        onConfirm={() => { if (actionConfirm) void handleAction(actionConfirm.id, actionConfirm.action, actionReason); }}
        onClose={() => setActionConfirm(null)}
      />

      {/* §35 Participants modal — real records with status/certificate/feedback/effectiveness. */}
      <OverlayModal
        open={partFor !== null}
        title={`Participants — ${partFor?.title ?? ''}`}
        onClose={() => setPartForId(null)}
        size="xl"
      >
        {partFor && (
          <>
            <div className="mb-4 flex items-end gap-2">
              <div className="flex-1">
                <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Add employee</label>
                <SearchableSelect
                  value={partEmployeeId}
                  options={employees
                    .filter((e) => !(partFor.participants ?? []).some((p) => p.employeeId === e.id))
                    .map((e) => ({ value: e.id, label: empLabel(e) }))}
                  onChange={(v) => setPartEmployeeId(String(v))}
                  placeholder="Select employee…"
                />
              </div>
              <Button variant="primary" size="sm" onClick={() => void addParticipant()} disabled={!partEmployeeId}>Add</Button>
            </div>

            <table className="w-full text-sm" style={{ color: 'var(--text-primary)' }}>
              <thead>
                <tr className="text-left text-xs" style={{ color: 'var(--text-muted)' }}>
                  <th className="pb-2 font-medium">Employee</th><th className="pb-2 font-medium">Status</th><th className="pb-2 font-medium">Certificate</th>
                  <th className="pb-2 font-medium">Feedback (1-5)</th><th className="pb-2 font-medium">Effectiveness</th><th className="pb-2"></th>
                </tr>
              </thead>
              <tbody>
                {(partFor.participants ?? []).map((p) => (
                  <tr key={p.id} style={{ borderTop: '1px solid var(--border-main)' }}>
                    <td className="py-2 pr-2">{empName(p.employeeId)}</td>
                    <td className="py-2 pr-2">
                      <SearchableSelect
                        value={p.status}
                        options={['NOMINATED', 'COMPLETED', 'CANCELLED'].map((s) => ({ value: s, label: s }))}
                        onChange={(v) => { if (v !== '') void updateParticipant(p.id, { status: String(v) }); }}
                        placeholder="—"
                      />
                    </td>
                    <td className="py-2 pr-2">
                      <SearchableSelect
                        value={p.certificateId ?? ''}
                        options={certificates.filter((c) => c.employeeId === p.employeeId).map((c) => ({ value: c.id, label: c.certificateNumber ?? `#${c.id}` }))}
                        onChange={(v) => void updateParticipant(p.id, { certificateId: v === '' ? null : Number(v) })}
                        placeholder="—"
                      />
                    </td>
                    <td className="py-2 pr-2">
                      <SearchableSelect
                        value={p.feedbackRating ?? ''}
                        options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n) }))}
                        onChange={(v) => void updateParticipant(p.id, { feedbackRating: v === '' ? null : Number(v) })}
                        placeholder="—"
                      />
                    </td>
                    <td className="py-2 pr-2">
                      <SearchableSelect
                        value={p.effectivenessRating ?? ''}
                        options={['EXCELLENT', 'GOOD', 'AVERAGE', 'POOR'].map((s) => ({ value: s, label: s }))}
                        onChange={(v) => void updateParticipant(p.id, { effectivenessRating: v === '' ? null : String(v) })}
                        placeholder="—"
                      />
                    </td>
                    <td className="py-2 text-right">
                      <Button size="xs" variant="ghost" onClick={() => void removeParticipant(p.id)} style={{ color: 'var(--color-danger)' }}>Remove</Button>
                    </td>
                  </tr>
                ))}
                {(partFor.participants ?? []).length === 0 && (
                  <tr><td colSpan={6} className="py-4 text-center text-xs" style={{ color: 'var(--text-muted)' }}>No participants yet.</td></tr>
                )}
              </tbody>
            </table>
          </>
        )}
      </OverlayModal>
    </div>
  );
}
