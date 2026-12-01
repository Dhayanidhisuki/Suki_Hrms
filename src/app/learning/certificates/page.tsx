'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, InfoTip, KPICard, KPIGrid, PageHeader, PeriodFilter, StatusFilterTabs, useConfirm } from '@/components/ui';
import type { Column, FieldDef } from '@/components/ui';
import { codeField, AUTO_CODE_HELP } from '@/components/ui/codeField';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useReportPeriod } from '@/hooks/useReportPeriod';
import { usePersistedState } from '@/hooks/usePersistedState';
import type { ReportPeriod } from '@/lib/reportPeriod';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { employeeOrgFilters } from '@/hooks/employeeOrgFilters';
import { empId } from '@/lib/employeeId';
import { downloadFile } from '@/lib/downloadUrl';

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
  certificationId?: number | null;
}

interface Employee { id: number; firstName: string; lastName: string | null; employeeCode: string; oldEmployeeCode: string | null }
interface Program { id: number; name: string }
interface Schedule { id: number; title: string | null; scheduledDate: string | null; trainingProgram?: { name: string } | null }

// Derived from daysToExpiry, the same ≤ 30-day window the Expiry column and KPI use.
const CERT_STATUSES = ['VALID', 'EXPIRING_SOON', 'EXPIRED', 'NO_EXPIRY'];
const CERT_TONES = { valid: 'success', expiring_soon: 'warning', expired: 'danger', no_expiry: 'neutral' } as const;
const getCertStatus = (r: Certificate) =>
  r.daysToExpiry == null ? 'NO_EXPIRY' : r.daysToExpiry < 0 ? 'EXPIRED' : r.daysToExpiry <= 30 ? 'EXPIRING_SOON' : 'VALID';

// ── Period: Monthly / Weekly / Day, or All time ────────────────────────────
/** Calendar day ("YYYY-MM-DD") of a date-only value, or the local day of a timestamp. */
function dayKey(v: string | null | undefined): string {
  if (!v) return '';
  if (/^\d{4}-\d{2}-\d{2}(T00:00:00(\.000)?Z)?$/.test(v)) return v.slice(0, 10);
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "All time" pill + the shared PeriodFilter; picking a period turns All time off. */
function PeriodControl({ basis, allTime, setAllTime, period, setPeriod }: {
  basis: string; allTime: boolean; setAllTime: (v: boolean) => void; period: ReportPeriod; setPeriod: (p: ReportPeriod) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {basis && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{basis}</span>}
      <button
        type="button"
        aria-pressed={allTime}
        onClick={() => setAllTime(!allTime)}
        className={`inline-flex h-7 items-center whitespace-nowrap rounded-full border px-3 text-[11px] font-medium transition-colors ${
          allTime
            ? 'border-transparent bg-[var(--primary)] text-white shadow-sm'
            : 'border-[var(--border-main)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        All time
      </button>
      <div className={allTime ? 'opacity-60' : undefined}>
        <PeriodFilter value={period} onChange={(p) => { setPeriod(p); setAllTime(false); }} />
      </div>
    </div>
  );
}

export default function CertificatesPage() {
  const [records, setRecords] = useState<Certificate[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [certifications, setCertifications] = useState<{ id: number; name: string; validityMonths: number | null }[]>([]);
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

  // Period by issue date (replaces the old Issue Months dropdown). Chain:
  // period → program / org dropdowns → status tabs, so the KPIs and the tab
  // counts follow the period and dropdowns, and the tabs only pick the rows.
  const { period, setPeriod, from, to } = useReportPeriod();
  const [allTime, setAllTime] = usePersistedState('allTime', true);
  const inPeriod = useCallback((v: string | null | undefined) => {
    if (allTime) return true;
    const k = dayKey(v);
    return !!k && k >= from && k <= to;
  }, [allTime, from, to]);
  const periodRows = useMemo(() => records.filter((r) => inPeriod(r.issueDate)), [records, inPeriod]);

  const dir = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<Certificate>[]>(
    () => [
      { key: 'program', label: 'Programs', get: (r) => programs.find((p) => p.id === r.trainingProgramId)?.name, width: 'w-52' },
      ...employeeOrgFilters<Certificate>(dir, (r) => dir.byId.get(r.employeeId)),
    ],
    [dir, programs],
  );
  const f = useTableFilters(periodRows, filterDefs);
  const tabs = useStatusTabs(f.filtered, getCertStatus, { statuses: CERT_STATUSES, tones: CERT_TONES });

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
        const [cRes, empRes, pRes, sRes, mRes] = await Promise.all([
          fetch('/api/training-certificates'),
          fetch('/api/employees?limit=500'),
          fetch('/api/training-programs'),
          fetch('/api/training-schedules?limit=200'),
          fetch('/api/certification-masters'),
        ]);
        if (mRes.ok) {
          const mJson = await mRes.json();
          if (mounted) setCertifications(Array.isArray(mJson) ? mJson : mJson.data ?? []);
        }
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
      name: 'certificationId', label: 'Certification', type: 'select',
      options: [{ label: '— None —', value: 0 }, ...certifications.map((c) => ({ label: c.validityMonths ? `${c.name} (${c.validityMonths} months)` : c.name, value: c.id }))],
      info: 'From the Certification master, e.g. a forklift licence from outside. Its name is printed on the certificate, and if you leave Expiry Date empty it is worked out from the validity.',
    },
    {
      name: 'trainingProgramId', label: 'Training Program', type: 'select',
      options: programs.map((p) => ({ label: p.name, value: p.id })),
      info: 'The training the certificate is for. Example: Fire safety & first aid. Re-training needs are raised for this program when the certificate runs out.',
    },
    {
      name: 'trainingScheduleId', label: 'Training Schedule', type: 'select',
      options: schedules.map((s) => ({
        label: `${s.trainingProgram?.name ?? s.title ?? `Schedule #${s.id}`} — ${s.scheduledDate ? s.scheduledDate.slice(0, 10) : 'unscheduled'}`,
        value: s.id,
      })),
      info: 'The session the employee attended, if known. Leave empty for a certificate from outside or an old record.',
    },
    // Add: the shared optional code field (blank = next CERT####). Edit keeps the plain field.
    editingId
      ? { name: 'certificateNumber', label: 'Certificate No.', type: 'text', helpText: 'Leave blank to auto-generate (CERT####).' }
      : codeField({ name: 'certificateNumber', label: 'Certificate No.', helpText: `e.g. CERT0001. ${AUTO_CODE_HELP}` }),
    { name: 'issueDate', label: 'Issue Date', type: 'date', info: 'The date printed on the certificate, usually the last day of training.' },
    { name: 'expiryDate', label: 'Expiry Date', type: 'date', info: 'When the certificate stops being valid. From 60 days before this date, a re-training need is raised. Leave empty if it never expires.' },
    { name: 'filePath', label: 'Certificate File Path / URL', type: 'text', info: 'A link to the scanned certificate, if you have one. Example: a shared-drive link. Leave empty if not needed.' },
  ];

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const url = editingId ? `/api/training-certificates/${editingId}` : '/api/training-certificates';
    const res = await fetch(url, {
      method: editingId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });
    if (!res.ok) throw saveError(await res.json().catch(() => null), 'Save failed');
    const saved = await res.json().catch(() => null);
    if (saved?.warning) setNotice(saved.warning);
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

  const shown = f.filtered;
  const expiringSoon = shown.filter((r) => r.daysToExpiry != null && r.daysToExpiry >= 0 && r.daysToExpiry <= 30);
  const expired = shown.filter((r) => r.daysToExpiry != null && r.daysToExpiry < 0).length;
  const valid = shown.filter((r) => r.daysToExpiry == null || r.daysToExpiry > 30).length;

  const columns: Column<Certificate>[] = [
    { key: 'certificateNumber', label: 'Cert No.', sortable: true },
    { key: 'employeeId', label: 'Employee', render: (r) => empName(r.employeeId) },
    { key: 'trainingProgramId', label: 'Program', render: (r) => programName(r.trainingProgramId) },
    { key: 'certificationId', label: 'Certification', render: (r) => certifications.find((c) => c.id === r.certificationId)?.name ?? '—' },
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
    {
      key: 'download',
      label: 'Certificate',
      render: (r) => (
        <button
          type="button"
          className="text-sm font-semibold hover:underline"
          style={{ color: 'var(--primary)' }}
          onClick={(e) => {
            e.stopPropagation();
            setError(null);
            downloadFile(`/api/training-certificates/pdf?id=${r.id}`).catch((err) =>
              setError(err instanceof Error ? err.message : 'Download failed'),
            );
          }}
        >
          Download PDF
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Training Certificates"
        description={<>Issue certificates for completed trainings and track upcoming expiries.<InfoTip text="When a certificate has expired or expires within 60 days, a re-training need is raised for that program — daily by the system, or now with the button. People who already have an open need are skipped." /></>}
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

      <KPIGrid columns={4}>
        <KPICard label="Certificates Issued" value={shown.length} tone="info" />
        <KPICard label="Valid" value={valid} tone="success" subtitle="Incl. no expiry date" />
        <KPICard label="Expiring ≤ 30 days" value={expiringSoon.length} tone="warning" />
        <KPICard label="Expired" value={expired} tone="danger" />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <StatusFilterTabs tabs={tabs} className="" />
        <PeriodControl basis="Issued" allTime={allTime} setAllTime={setAllTime} period={period} setPeriod={setPeriod} />
      </div>
      <DataTable
        variant="card"
        columns={columns}
        data={tabs.filtered}
        loading={loading}
        filters={f.controls}
        emptyMessage={tabs.value ? `No ${tabs.value.replace(/_/g, ' ')} certificates.` : 'No certificates found.'}
        onEdit={(r) => {
          setEditingId(r.id);
          setInitialValues({
            employeeId: r.employeeId,
            certificationId: r.certificationId ?? 0,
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
