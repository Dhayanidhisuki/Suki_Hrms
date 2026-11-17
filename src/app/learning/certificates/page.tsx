'use client';

import { useState, useEffect, useMemo } from 'react';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, PageHeader, StatusFilterTabs, useConfirm } from '@/components/ui';
import type { Column, FieldDef } from '@/components/ui';
import { codeField, AUTO_CODE_HELP } from '@/components/ui/codeField';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { employeeOrgFilters } from '@/hooks/employeeOrgFilters';
import { empId } from '@/lib/employeeId';

interface Certificate {
  id: number;
  employeeId: number;
  trainingScheduleId: number | null;
  trainingProgramId: number | null;
  certificateNumber: string;
  issueDate: string | null;
  expiryDate: string | null;
  filePath: string | null;
  daysToExpiry: number | null;
}

interface Employee { id: number; firstName: string; lastName: string | null; employeeCode: string; oldEmployeeCode: string | null }
interface Program { id: number; name: string }
interface Schedule { id: number; title: string | null; scheduledDate: string | null; trainingProgram?: { name: string } | null }

// Derived from daysToExpiry, the same ≤ 30-day window the Expiry column and KPI use.
const CERT_STATUSES = ['VALID', 'EXPIRING_SOON', 'EXPIRED', 'NO_EXPIRY'];
const CERT_TONES = { valid: 'success', expiring_soon: 'warning', expired: 'danger', no_expiry: 'neutral' } as const;
const getCertStatus = (r: Certificate) =>
  r.daysToExpiry == null ? 'NO_EXPIRY' : r.daysToExpiry < 0 ? 'EXPIRED' : r.daysToExpiry <= 30 ? 'EXPIRING_SOON' : 'VALID';

export default function CertificatesPage() {
  const [records, setRecords] = useState<Certificate[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [raising, setRaising] = useState(false);
  const { confirm } = useConfirm();

  // Re-qualification: certificates expired / expiring within 60 days → REFRESHER training needs.
  const raiseRecert = async () => {
    const ok = await confirm({
      title: 'Raise re-training needs',
      message: 'Create a re-qualification training need for every certificate that has expired or expires within 60 days? People who already have an open need for that program are skipped. (The learning scheduler also does this daily.)',
      confirmLabel: 'Raise needs',
    });
    if (!ok) return;
    setRaising(true);
    setError(null);
    try {
      const res = await fetch('/api/learning-automation/recert-needs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ withinDays: 60 }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Could not raise re-training needs');
      setNotice(
        `${body.checked} certificate(s) expired or due within ${body.withinDays} days: ${body.created} re-training need(s) created, ${body.skippedOpen} already had one. Approve them under Training Needs.` +
        (body.coursesReassigned ? ` ${body.coursesReassigned} e-learning course(s) reopened for re-certification — they show again in the learner's My Courses.` : ''),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not raise re-training needs');
    } finally {
      setRaising(false);
    }
  };
  const [refresh, setRefresh] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const tabs = useStatusTabs(records, getCertStatus, { statuses: CERT_STATUSES, tones: CERT_TONES });
  const dir = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<Certificate>[]>(
    () => [
      { key: 'month', label: 'Issue Months', get: (r) => monthKey(r.issueDate), format: formatMonthKey, sort: 'desc' },
      { key: 'program', label: 'Programs', get: (r) => programs.find((p) => p.id === r.trainingProgramId)?.name, width: 'w-52' },
      ...employeeOrgFilters<Certificate>(dir, (r) => dir.byId.get(r.employeeId)),
    ],
    [dir, programs],
  );
  const f = useTableFilters(tabs.filtered, filterDefs);

  const empLabel = (e: Employee) => `${e.firstName} ${e.lastName ?? ''} (${empId(e)})`.trim();
  const empName = (id: number) => { const e = employees.find((x) => x.id === id); return e ? empLabel(e) : `#${id}`; };
  const programName = (id: number | null) => programs.find((p) => p.id === id)?.name ?? '—';
  const schedName = (id: number | null) => {
    const s = schedules.find((x) => x.id === id);
    return s ? `${s.trainingProgram?.name ?? s.title ?? `#${s.id}`} (${s.scheduledDate ? s.scheduledDate.slice(0, 10) : '—'})` : '—';
  };

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const [cRes, empRes, pRes, sRes] = await Promise.all([
          fetch('/api/training-certificates'),
          fetch('/api/employees?limit=500'),
          fetch('/api/training-programs'),
          fetch('/api/training-schedules?limit=200'),
        ]);
        const [cJson, empJson, pJson, sJson] = await Promise.all([cRes.json(), empRes.json(), pRes.json(), sRes.json()]);
        if (!mounted) return;
        const now = Date.now();
        const list: Certificate[] = Array.isArray(cJson) ? cJson : cJson.data ?? [];
        setRecords(list.map((r) => ({
          ...r,
          daysToExpiry: r.expiryDate ? Math.floor((new Date(r.expiryDate).getTime() - now) / 86400000) : null,
        })));
        setEmployees(Array.isArray(empJson) ? empJson : empJson.data ?? []);
        setPrograms(Array.isArray(pJson) ? pJson : pJson.data ?? []);
        setSchedules(Array.isArray(sJson) ? sJson : sJson.data ?? []);
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err.message : 'Failed to load');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => { mounted = false; };
  }, [refresh]);

  const fields: FieldDef[] = [
    { name: 'employeeId', label: 'Employee', type: 'select', required: true, options: employees.map((e) => ({ label: empLabel(e), value: e.id })) },
    {
      name: 'trainingProgramId', label: 'Training Program', type: 'select',
      options: programs.map((p) => ({ label: p.name, value: p.id })),
    },
    {
      name: 'trainingScheduleId', label: 'Training Schedule', type: 'select',
      options: schedules.map((s) => ({
        label: `${s.trainingProgram?.name ?? s.title ?? `Schedule #${s.id}`} — ${s.scheduledDate ? s.scheduledDate.slice(0, 10) : 'unscheduled'}`,
        value: s.id,
      })),
    },
    // Add: the shared optional code field (blank = next CERT####). Edit keeps the plain field.
    editingId
      ? { name: 'certificateNumber', label: 'Certificate No.', type: 'text', helpText: 'Leave blank to auto-generate (CERT####).' }
      : codeField({ name: 'certificateNumber', label: 'Certificate No.', helpText: `e.g. CERT0001. ${AUTO_CODE_HELP}` }),
    { name: 'issueDate', label: 'Issue Date', type: 'date' },
    { name: 'expiryDate', label: 'Expiry Date', type: 'date' },
    { name: 'filePath', label: 'Certificate File Path / URL', type: 'text' },
  ];

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const url = editingId ? `/api/training-certificates/${editingId}` : '/api/training-certificates';
    const res = await fetch(url, {
      method: editingId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });
    if (!res.ok) throw saveError(await res.json().catch(() => null), 'Save failed');
    setRefresh((n) => n + 1);
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/training-certificates/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      setError((await res.json()).error ?? 'Delete failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const expiringSoon = records.filter((r) => r.daysToExpiry != null && r.daysToExpiry >= 0 && r.daysToExpiry <= 30);

  const columns: Column<Certificate>[] = [
    { key: 'certificateNumber', label: 'Cert No.', sortable: true },
    { key: 'employeeId', label: 'Employee', render: (r) => empName(r.employeeId) },
    { key: 'trainingProgramId', label: 'Program', render: (r) => programName(r.trainingProgramId) },
    { key: 'trainingScheduleId', label: 'Schedule', render: (r) => schedName(r.trainingScheduleId) },
    { key: 'issueDate', label: 'Issued', render: (r) => (r.issueDate ? r.issueDate.slice(0, 10) : '—') },
    {
      key: 'expiryDate', label: 'Expiry',
      render: (r) => {
        if (!r.expiryDate) return '—';
        const overdue = r.daysToExpiry != null && r.daysToExpiry < 0;
        const soon = r.daysToExpiry != null && r.daysToExpiry <= 30;
        return (
          <span style={{ color: overdue ? 'var(--color-danger)' : soon ? 'var(--color-warning)' : 'var(--text-primary)' }}>
            {r.expiryDate.slice(0, 10)}{overdue ? ' (expired)' : soon ? ' (soon)' : ''}
          </span>
        );
      },
    },
    { key: 'filePath', label: 'File', render: (r) => (r.filePath ? 'Attached' : '—') },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Training Certificates"
        description="Issue certificates for completed trainings and track upcoming expiries."
        actions={
          <>
            <Button variant="secondary" disabled={raising} onClick={() => void raiseRecert()}>
              {raising ? 'Raising…' : 'Raise re-training needs (≤ 60 days)'}
            </Button>
            <Button variant="primary" onClick={() => { setEditingId(null); setInitialValues({}); setModalOpen(true); }}>
              + Issue Certificate
            </Button>
          </>
        }
      />

      <KPIGrid columns={3}>
        <KPICard label="Certificates Issued" value={records.length} tone="info" />
        <KPICard label="Expiring ≤ 30 days" value={expiringSoon.length} tone="warning" />
        <KPICard label="Expired" value={records.filter((r) => r.daysToExpiry != null && r.daysToExpiry < 0).length} tone="danger" />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}

      <StatusFilterTabs tabs={tabs} />
      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        loading={loading}
        filters={f.controls}
        emptyMessage={tabs.value ? `No ${tabs.value.replace(/_/g, ' ')} certificates.` : 'No certificates found.'}
        onEdit={(r) => {
          setEditingId(r.id);
          setInitialValues({
            employeeId: r.employeeId,
            trainingProgramId: r.trainingProgramId ?? undefined,
            trainingScheduleId: r.trainingScheduleId ?? undefined,
            certificateNumber: r.certificateNumber,
            issueDate: r.issueDate ? r.issueDate.slice(0, 10) : '',
            expiryDate: r.expiryDate ? r.expiryDate.slice(0, 10) : '',
            filePath: r.filePath ?? '',
          });
          setModalOpen(true);
        }}
        onDelete={(r) => setDeleteId(r.id)}
      />

      <FormModal title={editingId ? 'Edit Certificate' : 'Issue Certificate'} fields={fields} initialValues={initialValues}
        isOpen={modalOpen} onClose={() => setModalOpen(false)} onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Issue'} />

      <ConfirmDialog title="Delete Certificate" message="Delete this certificate record?"
        isOpen={deleteId !== null} onConfirm={() => deleteId && handleDelete(deleteId)} onClose={() => setDeleteId(null)} />
    </div>
  );
}
