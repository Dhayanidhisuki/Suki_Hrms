'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { useToast, PreviewButton, StatusFilterTabs, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import type { Cell } from '@/lib/reportXlsx';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import FormModal from '@/components/ui/FormModal';
import DataTable, { type Column, type Pagination } from '@/components/ui/DataTable';
import { fetchEmployeeRefs, toReportingManagerOptions } from '@/lib/employee-form-fields';
import { formatStatus, statusTone } from '@/lib/visitor-form-fields';
import GatePassFormModal from './GatePassFormModal';
import VisitorRequestModal from './VisitorRequestModal';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { ReportChartCard, ReportLineChart, ReportDonutChart } from '@/components/ui/ReportCharts';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import DateInput from '@/components/ui/DateInput';

interface Pass {
  id: number;
  gatePassNo: string;
  passType: string;
  status: string;
  visitorName: string;
  mobileNo: string;
  visitorTypeValue: string | null;
  partyName: string | null;
  purposeValue: string | null;
  email: string | null;
  address: string | null;
  visitDate: string;
  validFrom: string;
  validTo: string;
  plannedInTime: string | null;
  plannedOutTime: string | null;
  noOfPersons: number;
  gateId?: number | null;
  gateName?: string | null;
  foodRequired: boolean;
  foodCategory: string | null;
  foodType: string | null;
  gadgets: string | null;
  qrValidMinutes: number;
  qrExtensionPending?: boolean;
  qrExtensionMinutes?: number | null;
  checkInBy: number | null;
  checkInTime: string | null;
  checkOutBy: number | null;
  checkOutTime: string | null;
  createdAt: string;
  updatedAt: string;
  personToMeet: { id: number; firstName: string; lastName: string; employeeCode: string; oldEmployeeCode: string | null } | null;
}

interface GatePassListProps {
  title: string;
  subtitle?: string;
  defaultStatus?: string;
  primaryAction?: 'check-in' | 'check-out' | 'none';
  readOnly?: boolean;
  showAdd?: boolean;
  /** Label for the create button — "Request" on the main pass list. */
  addLabel?: string;
  /** When set, the create button opens the slim request-format modal
   * (VisitorRequestModal) instead of the full admin form. */
  requestForm?: boolean;
  showExport?: boolean;
  headerAction?: React.ReactNode;
  // Gate-inward only: Security can register a walk-in visitor — the pass goes
  // straight to PENDING_APPROVAL and inward stays blocked until approved.
  allowWalkIn?: boolean;
  /** Shows a daily-count trend and status-breakdown chart, backed by a separate
   * stats fetch so counts reflect the full filtered set, not just the loaded page. */
  showChart?: boolean;
}

const PAGE_SIZE = 15;

// Pass lifecycle. COMPLETED exists in the schema but nothing writes it, so it gets no tab. EXPIRED is written by the visitor expiry scan (visitorOverdue.ts).
const PASS_STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'RETURNED', 'APPROVED', 'CHECKED_IN', 'CHECKED_OUT', 'REJECTED', 'CANCELLED', 'EXPIRED'];
const PASS_TAB_TONES = { pending_approval: 'warning', approved: 'default', checked_in: 'success', checked_out: 'neutral', returned: 'warning' } as const;
const getPassStatus = (p: Pass) => p.status;

const Icon = {
  Plus: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M12 5v14"/><path d="M5 12h14"/></svg>
  ),
  File: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/></svg>
  ),
  ChevronDown: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m6 9 6 6 6-6"/></svg>
  ),
};

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { label: string; value: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <label className="relative inline-flex min-w-[150px] items-center rounded-lg border text-sm" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="w-full cursor-pointer select-bare appearance-none bg-transparent py-2 pl-3 pr-8 focus:outline-none" style={{ color: value ? 'var(--text-primary)' : 'var(--text-muted)' }}>
        <option value="">{label}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <span className="pointer-events-none absolute right-2.5" style={{ color: 'var(--text-muted)' }}><Icon.ChevronDown /></span>
    </label>
  );
}

function toDateInput(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Date(iso).toISOString().slice(0, 10);
}

function toDateTimeLocal(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export default function GatePassList({ title, subtitle, defaultStatus = '', primaryAction = 'none', readOnly = false, showAdd = true, addLabel = 'Add', requestForm = false, showExport = false, headerAction, allowWalkIn = false, showChart = false }: GatePassListProps) {
  const toast = useToast();
  const [passes, setPasses] = useState<Pass[]>([]);
  const [loading, setLoading] = useState(true);
  const pager = usePageSize(PAGE_SIZE);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  const [search, setSearch] = usePersistedState('search', '');
  const [passType, setPassType] = usePersistedState('passType', '');
  const [personToMeetId, setPersonToMeetId] = usePersistedState('personToMeetId', '');
  const [gateFilter, setGateFilter] = usePersistedState('gateFilter', '');
  const [dateFrom, setDateFrom] = usePersistedState('dateFrom', '');
  const [dateTo, setDateTo] = usePersistedState('dateTo', '');
  const [employees, setEmployees] = useState<{ label: string; value: string }[]>([]);

  // Server-paged, so no per-status counts; the selected tab is sent to the API as `status`.
  const tabs = useStatusTabs(passes, getPassStatus, { statuses: PASS_STATUSES, tones: PASS_TAB_TONES, initial: defaultStatus, includeUnknown: false, hideCounts: true });
  const statusFilter = tabs.value.toUpperCase();
  const pillTabs = { ...tabs, setValue: (v: string) => { tabs.setValue(v); setPagination((p) => ({ ...p, page: 1 })); } };

  const [gateOptions, setGateOptions] = useState<{ label: string; value: number }[]>([]);
  // New passes start with the company's default QR validity (QR & Gate Rules).
  const [defaultQrHours, setDefaultQrHours] = useState(24);
  // HR approving: pick/confirm the gate the visitor will be admitted at.
  const [approveRow, setApproveRow] = useState<Pass | null>(null);

  useEffect(() => {
    fetch('/api/visitor/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((c: { defaultQrValidMinutes?: number } | null) => { if (c?.defaultQrValidMinutes) setDefaultQrHours(Math.round((c.defaultQrValidMinutes / 60) * 100) / 100); })
      .catch(() => {});
    fetch('/api/visitor/gates')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data: { id: number; name: string }[] }) => setGateOptions((j.data ?? []).map((g) => ({ label: g.name, value: g.id }))))
      .catch(() => setGateOptions([]));
  }, []);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [requestOpen, setRequestOpen] = useState(false);
  const [walkInMode, setWalkInMode] = useState(false);
  const [returnId, setReturnId] = useState<number | null>(null);

  useEffect(() => {
    fetchEmployeeRefs().then((list) => {
      setEmployees(toReportingManagerOptions(list).map((e) => ({ label: e.label, value: String(e.value) })));
    });
  }, []);

  const filterParams = useCallback(() => {
    const p = new URLSearchParams();
    p.set('page', String(pagination.page));
    p.set('limit', String(pager.limit));
    if (search) p.set('search', search);
    if (statusFilter) p.set('status', statusFilter);
    if (passType) p.set('passType', passType);
    if (personToMeetId) p.set('personToMeetId', personToMeetId);
    if (gateFilter) p.set('gateId', gateFilter);
    if (dateFrom) p.set('dateFrom', dateFrom);
    if (dateTo) p.set('dateTo', dateTo);
    return p;
  }, [pagination.page, pager.limit, search, statusFilter, passType, personToMeetId, gateFilter, dateFrom, dateTo]);

  const fetchPasses = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/visitor/gate-passes?${filterParams()}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const json = await res.json();
      setPasses(json.data);
      setPagination(json.pagination);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [filterParams, toast]);

  useEffect(() => { fetchPasses(); }, [fetchPasses]);

  const [stats, setStats] = useState<{ byStatus: { status: string; count: number }[]; byDay: { date: string; count: number }[] } | null>(null);

  const statsParams = useCallback(() => {
    const p = new URLSearchParams();
    p.set('stats', '1');
    if (search) p.set('search', search);
    if (statusFilter) p.set('status', statusFilter);
    if (passType) p.set('passType', passType);
    if (personToMeetId) p.set('personToMeetId', personToMeetId);
    if (gateFilter) p.set('gateId', gateFilter);
    if (dateFrom) p.set('dateFrom', dateFrom);
    if (dateTo) p.set('dateTo', dateTo);
    return p;
  }, [search, statusFilter, passType, personToMeetId, gateFilter, dateFrom, dateTo]);

  useEffect(() => {
    if (!showChart) return;
    fetch(`/api/visitor/gate-passes?${statsParams()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then(setStats)
      .catch(() => setStats(null));
  }, [showChart, statsParams]);

  const dailyChartData = useMemo(
    () => (stats?.byDay ?? []).map((d) => ({ label: d.date.slice(5), value: d.count })),
    [stats]
  );
  const statusChartData = useMemo(
    () => (stats?.byStatus ?? []).map((s) => ({ name: formatStatus(s.status), value: s.count })),
    [stats]
  );

  const withReset = (set: (v: string) => void) => (v: string) => {
    set(v);
    setPagination((p) => ({ ...p, page: 1 }));
  };

  const handleAdd = () => {
    if (requestForm) {
      setEditingId(null);
      setRequestOpen(true);
      return;
    }
    setEditingId(null);
    setWalkInMode(false);
    setInitialValues({
      status: 'DRAFT',
      passType: 'GATE_PASS',
      mobilePrefix: '+91',
      noOfPersons: 1,
      qrValidHours: defaultQrHours,
    });
    setModalOpen(true);
  };

  // Walk-in: pre-fill today / now → +8h so Security only types the visitor.
  const handleWalkIn = () => {
    setEditingId(null);
    setWalkInMode(true);
    const now = new Date();
    const out = new Date(now.getTime() + 8 * 60 * 60 * 1000);
    const local = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    setInitialValues({
      status: 'PENDING_APPROVAL',
      passType: 'GATE_PASS',
      mobilePrefix: '+91',
      noOfPersons: 1,
      visitDate: toDateInput(now.toISOString()),
      validFrom: local(now),
      validTo: local(out),
      qrValidHours: defaultQrHours,
    });
    setModalOpen(true);
  };

  const handleEdit = (row: Pass) => {
    setEditingId(row.id);
    setInitialValues({
      passType: row.passType,
      status: row.status,
      visitorName: row.visitorName,
      mobileNo: row.mobileNo,
      visitorTypeValue: row.visitorTypeValue ?? undefined,
      partyName: row.partyName ?? '',
      email: row.email ?? '',
      address: row.address ?? '',
      visitDate: toDateInput(row.visitDate),
      validFrom: toDateTimeLocal(row.validFrom),
      validTo: toDateTimeLocal(row.validTo),
      plannedInTime: row.plannedInTime ?? '',
      plannedOutTime: row.plannedOutTime ?? '',
      personToMeetId: row.personToMeet?.id,
      noOfPersons: row.noOfPersons,
      purposeValue: row.purposeValue ?? undefined,
      foodRequired: row.foodRequired ? 'YES' : 'NO',
      foodCategory: row.foodCategory ?? '',
      foodType: row.foodType ?? '',
      gadgets: row.gadgets ?? '',
      qrValidHours: row.qrValidMinutes / 60,
    });
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const url = editingId ? `/api/visitor/gate-passes/${editingId}` : '/api/visitor/gate-passes';
    const method = editingId ? 'PUT' : 'POST';
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Save failed');
    }
    fetchPasses();
  };

  const performAction = async (id: number, action: 'submit' | 'approve' | 'reject' | 'check-in' | 'check-out' | 'cancel' | 'return' | 'extend-approve', body?: Record<string, unknown>) => {
    const res = await fetch(`/api/visitor/gate-passes/${id}/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Action failed');
      return;
    }
    if (action === 'approve') {
      const done = await res.json().catch(() => null);
      const mail = done?.mailStatus as string | undefined;
      if (mail === 'not_configured') toast.warning('Pass approved, but no email was sent: the mail server is not set up (Admin → Email Configuration).');
      else if (mail === 'failed') toast.warning('Pass approved, but the email to the visitor could not be sent.');
      else if (mail === 'no_email') toast.warning('Pass approved. The visitor has no email address, so no pass was mailed.');
      else if (mail === 'switched_off') toast.warning('Pass approved. The QR pass mail is switched off in Masters → Mail Templates, so nothing was mailed.');
    }
    fetchPasses();
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    const res = await fetch(`/api/visitor/gate-passes/${deleteId}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Delete failed');
      return;
    }
    setDeleteId(null);
    fetchPasses();
  };

  // Built once per click and shared by Export CSV and its Preview, so the preview is the saved file.
  const exportOrder = useReportExportOrder();
  /** Field key → screen column label, for matching the CSV to the table on screen. */
  const columnLabels = () => Object.fromEntries(columns.filter((c) => typeof c.label === 'string').map((c) => [String(c.key), c.label as string]));
  // Raw header + row values (unquoted), arranged like the on-screen table — shared by the CSV and Excel exports.
  const exportTable = (): readonly [string[], Cell[][]] => {
    const allHeaders = ['gatePassNo', 'passType', 'status', 'visitorName', 'mobileNo', 'visitorTypeValue', 'partyName', 'purposeValue', 'visitDate', 'validFrom', 'validTo', 'checkInTime', 'checkOutTime'];
    const cells: Cell[][] = passes.map((p) => allHeaders.map((h) => {
      const v = (p as unknown as Record<string, unknown>)[h];
      return v == null ? null : (v as Cell);
    }));
    // On a Reports page, drop the columns hidden on screen (file headers are field keys → map them to the screen labels).
    const { headers, rows } = exportOrder.table(allHeaders, cells, { aliases: columnLabels() });
    return [headers, rows];
  };
  const csvBlob = () => {
    const [headers, rows] = exportTable();
    const csv = [headers.join(','), ...rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, "'")}"`).join(','))].join('\n');
    return new Blob([csv], { type: 'text/csv' });
  };
  const exportFileBase = title.replace(/\s+/g, '_');
  const csvName = `${exportFileBase}.csv`;
  const excelMeta = { title, fileName: `${exportFileBase}.xlsx` };

  const exportCSV = () => {
    const url = URL.createObjectURL(csvBlob());
    const a = document.createElement('a');
    a.href = url;
    a.download = csvName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 60_000); // Safari cancels the download if revoked at once
  };

  const columns: Column<Pass>[] = ([
    { key: 'gatePassNo', label: 'Gate Pass No', className: 'font-medium' },
    { key: 'passType', label: 'Type', render: (row) => row.passType === 'GATE_PASS' ? 'GATE PASS' : 'WORK PERMIT' },
    { key: 'visitDate', label: 'Pass Date', render: (row) => row.visitDate ? new Date(row.visitDate).toLocaleDateString('en-IN') : '—' },
    { key: 'visitorName', label: 'Visitor' },
    { key: 'mobileNo', label: 'Mobile' },
    { key: 'visitorTypeValue', label: 'Visitor Type' },
    { key: 'partyName', label: 'Party' },
    { key: 'gateName', label: 'Gate', render: (row) => row.gateName ?? '—' },
    { key: 'noOfPersons', label: 'No. of Persons' },
    {
      key: 'personToMeet',
      label: 'Person To Meet',
      render: (row) => row.personToMeet ? `${row.personToMeet.firstName} ${row.personToMeet.lastName}` : '—',
    },
    { key: 'purposeValue', label: 'Purpose' },
    {
      key: 'foodRequired',
      label: 'Food',
      render: (row) => row.foodRequired ? (
        <span className="inline-flex items-center rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-600">
          Yes{[row.foodCategory, row.foodType].filter(Boolean).length ? ` · ${[row.foodCategory, row.foodType].filter(Boolean).join('/')}` : ''}
        </span>
      ) : <span className="text-xs" style={{ color: 'var(--text-muted)' }}>No</span>,
    },
    { key: 'plannedInTime', label: 'In Time' },
    { key: 'plannedOutTime', label: 'Out Time' },
    { key: 'checkInBy', label: 'Check-In By', render: () => '—' },
    { key: 'checkInTime', label: 'Check-In Time', render: (row) => row.checkInTime ? new Date(row.checkInTime).toLocaleString('en-IN') : '—' },
    { key: 'checkOutBy', label: 'Check-Out By', render: () => '—' },
    { key: 'checkOutTime', label: 'Check-Out Time', render: (row) => row.checkOutTime ? new Date(row.checkOutTime).toLocaleString('en-IN') : '—' },
    {
      key: 'status',
      label: 'Status',
      render: (row) => {
        const tone = statusTone(row.status);
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium" style={{ backgroundColor: tone.bg, color: tone.fg }}>
            {formatStatus(row.status)}
          </span>
        );
      },
    },
    { key: 'createdAt', label: 'Created Date', render: (row) => new Date(row.createdAt).toLocaleDateString('en-IN') },
    { key: 'updatedAt', label: 'Updated Date', render: (row) => new Date(row.updatedAt).toLocaleDateString('en-IN') },
  ] as Column<Pass>[]).map((col) => ({ ...col, className: `${col.className ?? ''} whitespace-nowrap`.trim() }));

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h1>
          {subtitle && <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{subtitle}</p>}
        </div>
        <div className="flex items-center gap-2">
          {headerAction}
          {showExport && (
            <>
              <PreviewButton size="md" source={xlsxPreviewSource(exportTable, excelMeta)} title={`${title} — export`} fileName={excelMeta.fileName} />
              <ExportExcelButton size="md" source={exportTable} {...excelMeta} />
              <button onClick={exportCSV} className="rounded-lg border px-3 py-2 text-sm font-medium" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                Export CSV
              </button>
            </>
          )}
          {allowWalkIn && !readOnly && (
            <button onClick={handleWalkIn} className="inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium transition hover:opacity-80" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
              <Icon.Plus /> Walk-In
            </button>
          )}
          {showAdd && !readOnly && (
            <button onClick={handleAdd} className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white transition hover:opacity-90" style={{ backgroundColor: 'var(--primary)' }}>
              <Icon.Plus /> {addLabel}
            </button>
          )}
        </div>
      </div>

      {showChart && stats && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <ReportChartCard title="Visitors per Day">
            <ReportLineChart data={dailyChartData} xKey="label" yKey="value" seriesName="Visitors" />
          </ReportChartCard>
          <ReportChartCard title="By Status">
            <ReportDonutChart data={statusChartData} centerSubtext="visitors" />
          </ReportChartCard>
        </div>
      )}

      <StatusFilterTabs tabs={pillTabs} className="" />

      <DataTable
        variant="card"
        columns={columns}
        data={passes}
        pagination={pagination}
        loading={loading}
        searchValue={search}
        searchPlaceholder="Search by name, mobile, pass no..."
        onSearchChange={withReset(setSearch)}
        filters={
          <>
            <FilterSelect label="Type" value={passType} options={[{ label: 'GATE PASS', value: 'GATE_PASS' }, { label: 'WORK PERMIT', value: 'WORK_PERMIT' }]} onChange={withReset(setPassType)} />
            <FilterSelect label="Person To Meet" value={personToMeetId} options={employees} onChange={withReset(setPersonToMeetId)} />
            {gateOptions.length > 1 && (
              <FilterSelect label="Gate" value={gateFilter} options={gateOptions.map((g) => ({ label: g.label, value: String(g.value) }))} onChange={withReset(setGateFilter)} />
            )}
            <DateInput
              value={dateFrom}
              onChange={(e) => withReset(setDateFrom)(e.target.value)}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
              title="From date"
            />
            <DateInput
              value={dateTo}
              onChange={(e) => withReset(setDateTo)(e.target.value)}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
              title="To date"
            />
            {(search !== '' || passType !== '' || personToMeetId !== '' || gateFilter !== '' || dateFrom !== '' || dateTo !== '') && (
              <ResetFiltersButton count={[(search !== ''), (passType !== ''), (personToMeetId !== ''), (gateFilter !== ''), (dateFrom !== ''), (dateTo !== '')].filter(Boolean).length} onClick={() => { setSearch(''); setPassType(''); setPersonToMeetId(''); setGateFilter(''); setDateFrom(''); setDateTo(''); }} />
            )}
          </>
        }
        onPageChange={(p) => setPagination((pg) => ({ ...pg, page: p }))}
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => { pager.setPageSize(n); setPagination((pg) => ({ ...pg, page: 1 })); }}
        renderRowActions={readOnly ? undefined : (row) => (
          <span className="inline-flex items-center gap-1">
            {['APPROVED', 'CHECKED_IN', 'CHECKED_OUT', 'COMPLETED'].includes(row.status) && (
              <>
                <PreviewButton
                  variant="icon"
                  label="Preview Visitor Pass"
                  source={`/api/visitor/gate-passes/${row.id}/visitor-pass.pdf`}
                  title={`Visitor Pass — ${row.gatePassNo}`}
                  fileName={`visitor-pass-${row.gatePassNo}.pdf`}
                />
                <a
                  href={`/api/visitor/gate-passes/${row.id}/visitor-pass.pdf`}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Visitor Pass PDF"
                  className="rounded-md p-1.5 transition hover:opacity-70"
                  style={{ color: 'var(--primary)' }}
                >
                  <Icon.File />
                </a>
                <PreviewButton
                  variant="icon"
                  label="Preview Gate Pass"
                  source={`/api/visitor/gate-passes/${row.id}/gate-pass.pdf`}
                  title={`Gate Pass — ${row.gatePassNo}`}
                  fileName={`gate-pass-${row.gatePassNo}.pdf`}
                />
                <a
                  href={`/api/visitor/gate-passes/${row.id}/gate-pass.pdf`}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Gate Pass PDF"
                  className="rounded-md p-1.5 transition hover:opacity-70"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Icon.File />
                </a>
              </>
            )}
            {(row.status === 'DRAFT' || row.status === 'RETURNED') && (
              <>
                <button onClick={() => handleEdit(row)} className="rounded-md px-2 py-1 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Edit</button>
                <button onClick={() => performAction(row.id, 'submit')} className="rounded-md px-2 py-1 text-xs font-medium" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>{row.status === 'RETURNED' ? 'Resubmit' : 'Submit'}</button>
                <button onClick={() => setDeleteId(row.id)} className="rounded-md px-2 py-1 text-xs font-medium" style={{ color: 'var(--color-danger)' }}>Delete</button>
              </>
            )}
            {row.qrExtensionPending && (
              <>
                <button
                  onClick={() => performAction(row.id, 'extend-approve', { approve: true })}
                  className="rounded-md px-2 py-1 text-xs font-medium"
                  style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)' }}
                  title={`Grant +${row.qrExtensionMinutes ?? 120} min QR validity`}
                >
                  Extend QR +{row.qrExtensionMinutes ?? 120}m
                </button>
                <button
                  onClick={() => performAction(row.id, 'extend-approve', { approve: false })}
                  className="rounded-md px-2 py-1 text-xs font-medium"
                  style={{ color: 'var(--color-danger)' }}
                >
                  Decline
                </button>
              </>
            )}
            {row.status === 'PENDING_APPROVAL' && (
              <>
                <button onClick={() => setApproveRow(row)} className="rounded-md px-2 py-1 text-xs font-medium" style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)' }}>Approve</button>
                <button onClick={() => setReturnId(row.id)} className="rounded-md px-2 py-1 text-xs font-medium" style={{ color: 'var(--color-warning, var(--text-muted))' }}>Return</button>
                <button onClick={() => performAction(row.id, 'reject', { reason: 'Rejected' })} className="rounded-md px-2 py-1 text-xs font-medium" style={{ color: 'var(--color-danger)' }}>Reject</button>
              </>
            )}
            {row.status === 'APPROVED' && (
              <>
                <button onClick={() => performAction(row.id, 'check-in')} className="rounded-md px-2 py-1 text-xs font-medium" style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)' }}>Check In</button>
                <button onClick={() => performAction(row.id, 'cancel')} className="rounded-md px-2 py-1 text-xs font-medium" style={{ color: 'var(--color-danger)' }}>Cancel</button>
              </>
            )}
            {row.status === 'CHECKED_IN' && (
              <button onClick={() => performAction(row.id, 'check-out')} className="rounded-md px-2 py-1 text-xs font-medium" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>Check Out</button>
            )}
          </span>
        )}
        emptyMessage={tabs.value ? `No ${tabs.items.find((i) => i.value === tabs.value)?.label.toLowerCase() ?? ''} gate passes found.` : 'No gate passes found.'}
      />

      <GatePassFormModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        initialValues={initialValues}
        title={walkInMode ? 'Walk-In Visitor' : editingId ? 'Edit Visitor Details' : 'Add Visitor Details'}
        submitLabel={walkInMode ? 'Send for Approval' : editingId ? 'Update' : 'Save'}
        walkIn={walkInMode}
      />

      <VisitorRequestModal
        isOpen={requestOpen}
        onClose={() => setRequestOpen(false)}
        onSubmit={async (values) => { await handleSubmit(values); setRequestOpen(false); }}
      />

      <FormModal
        isOpen={approveRow !== null}
        onClose={() => setApproveRow(null)}
        onSubmit={async (values) => {
          if (!approveRow) return;
          await performAction(approveRow.id, 'approve', { gateId: Number(values.gateId), comments: values.comments || undefined });
          setApproveRow(null);
        }}
        fields={[
          { name: 'gateId', label: 'Gate', type: 'select', required: true, options: gateOptions, helpText: 'The pass is valid only at this gate — change it if the requester picked the wrong one.' },
          { name: 'comments', label: 'Comments', type: 'textarea', placeholder: 'Optional' },
        ]}
        initialValues={{ gateId: approveRow?.gateId ?? undefined }}
        title={approveRow ? `Approve ${approveRow.gatePassNo} — ${approveRow.visitorName}` : 'Approve pass'}
        submitLabel="Approve"
      />

      <FormModal
        isOpen={returnId !== null}
        onClose={() => setReturnId(null)}
        onSubmit={async (values) => {
          if (!returnId) return;
          await performAction(returnId, 'return', { reason: values.reason });
          setReturnId(null);
        }}
        fields={[{ name: 'reason', label: 'Return Reason', type: 'textarea', required: true, placeholder: 'What needs to be corrected?' }]}
        title="Return for Correction"
        submitLabel="Return"
      />

      <ConfirmDialog
        title="Delete Gate Pass"
        message="Are you sure you want to delete this gate pass?"
        isOpen={deleteId !== null}
        onConfirm={handleDelete}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
