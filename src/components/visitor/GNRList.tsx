'use client';

import { Pencil, Trash2 } from 'lucide-react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { useToast, PreviewButton, RowAction, StatusFilterTabs, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import type { Cell } from '@/lib/reportXlsx';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import DataTable, { type Column, type Pagination } from '@/components/ui/DataTable';
import { formatGnrStatus, gnrStatusTone } from '@/lib/gnr-helpers';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import GNRFormModal from './GNRFormModal';
import { ReportChartCard, ReportDonutChart } from '@/components/ui/ReportCharts';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import DateInput from '@/components/ui/DateInput';

interface LineItem {
  id?: number;
  materialDescription: string;
  itemCode: string;
  quantity: number | '';
  unit: string;
  packageCount: number | '';
  returnable: boolean;
  remarks: string;
}

interface GNR {
  id: number;
  gnrNo: string;
  dcNo: string;
  dcDocumentUrl: string | null;
  dcDate: string | null;
  movementType: string;
  status: string;
  counterpartyName: string | null;
  vehicleNumber: string | null;
  lineItems: LineItem[];
  createdAt: string;
  updatedAt: string;
}

interface GNRListProps {
  title: string;
  subtitle?: string;
  defaultMovementType?: string;
  defaultStatus?: string;
  primaryAction?: 'inward' | 'outward' | 'none';
  readOnly?: boolean;
  showAdd?: boolean;
  showExport?: boolean;
  headerAction?: React.ReactNode;
  showChart?: boolean;
}

const PAGE_SIZE = 15;

const MOVEMENT_TYPES = [
  { label: 'Material Inward', value: 'MATERIAL_INWARD' },
  { label: 'Material Outward', value: 'MATERIAL_OUTWARD' },
  { label: 'Returnable', value: 'RETURNABLE' },
  { label: 'Non Returnable', value: 'NON_RETURNABLE' },
  { label: 'Service/Repair', value: 'SERVICE_REPAIR' },
];

const Icon = {
  Plus: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M12 5v14"/><path d="M5 12h14"/></svg>
  ),
};

function FilterSelect({ label, value, options, onChange }: { label: string; value: string; options: { label: string; value: string }[]; onChange: (v: string) => void }) {
  return (
    <label className="relative inline-flex min-w-[150px] items-center rounded-lg border text-sm" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="w-full cursor-pointer select-bare appearance-none bg-transparent py-2 pl-3 pr-8 focus:outline-none" style={{ color: value ? 'var(--text-primary)' : 'var(--text-muted)' }}>
        <option value="">{label}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <span className="pointer-events-none absolute right-2.5" style={{ color: 'var(--text-muted)' }}>▼</span>
    </label>
  );
}

// GNR lifecycle: created -> (outward only) authorized -> inward / outward recorded -> acknowledged.
const GNR_STATUSES = ['DRAFT', 'GNR_CREATED', 'AWAITING_AUTHORIZATION', 'AUTHORIZED', 'INWARD_RECORDED', 'OUTWARD_RECORDED', 'ACKNOWLEDGED', 'COMPLETED', 'REJECTED', 'CANCELLED'];
const GNR_TAB_TONES = { gnr_created: 'warning', awaiting_authorization: 'warning', authorized: 'default', inward_recorded: 'default', outward_recorded: 'default', acknowledged: 'success', completed: 'success' } as const;
const getGnrStatus = (g: GNR) => g.status;

export default function GNRList({ title, subtitle, defaultMovementType = '', defaultStatus = '', primaryAction = 'none', readOnly = false, showAdd = true, showExport = false, headerAction, showChart = false }: GNRListProps) {
  const toast = useToast();
  const [gnrs, setGnrs] = useState<GNR[]>([]);
  const [loading, setLoading] = useState(true);
  const pager = usePageSize(PAGE_SIZE);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  const [search, setSearch] = usePersistedState('search', '');
  const [movementType, setMovementType] = useState(defaultMovementType);

  // Server-paged, so no per-status counts; the selected tab is sent to the API as `status`.
  const tabs = useStatusTabs(gnrs, getGnrStatus, { statuses: GNR_STATUSES, tones: GNR_TAB_TONES, initial: defaultStatus, includeUnknown: false, hideCounts: true });
  const statusFilter = tabs.value.toUpperCase();
  const pillTabs = { ...tabs, setValue: (v: string) => { tabs.setValue(v); setPagination((p) => ({ ...p, page: 1 })); } };
  const [dateFrom, setDateFrom] = usePersistedState('dateFrom', '');
  const [dateTo, setDateTo] = usePersistedState('dateTo', '');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, unknown>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const filterParams = useCallback(() => {
    const p = new URLSearchParams();
    p.set('page', String(pagination.page));
    p.set('limit', String(pager.limit));
    if (search) p.set('search', search);
    if (movementType) p.set('movementType', movementType);
    if (statusFilter) p.set('status', statusFilter);
    if (dateFrom) p.set('dateFrom', dateFrom);
    if (dateTo) p.set('dateTo', dateTo);
    return p;
  }, [pagination.page, pager.limit, search, movementType, statusFilter, dateFrom, dateTo]);

  const fetchGnrs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/visitor/gnr?${filterParams()}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const json = await res.json();
      setGnrs(json.data);
      setPagination(json.pagination);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [filterParams, toast]);

  useEffect(() => { fetchGnrs(); }, [fetchGnrs]);

  const [statsData, setStatsData] = useState<{ byStatus: { status: string; count: number }[] } | null>(null);

  const statsParams = useCallback(() => {
    const p = new URLSearchParams();
    p.set('stats', '1');
    if (search) p.set('search', search);
    if (movementType) p.set('movementType', movementType);
    if (statusFilter) p.set('status', statusFilter);
    if (dateFrom) p.set('dateFrom', dateFrom);
    if (dateTo) p.set('dateTo', dateTo);
    return p;
  }, [search, movementType, statusFilter, dateFrom, dateTo]);

  useEffect(() => {
    if (!showChart) return;
    fetch(`/api/visitor/gnr?${statsParams()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then(setStatsData)
      .catch(() => setStatsData(null));
  }, [showChart, statsParams]);

  const statusChartData = useMemo(
    () => (statsData?.byStatus ?? []).map((s) => ({ name: formatGnrStatus(s.status), value: s.count })),
    [statsData]
  );

  const withReset = (set: (v: string) => void) => (v: string) => {
    set(v);
    setPagination((p) => ({ ...p, page: 1 }));
  };

  const handleAdd = () => {
    setEditingId(null);
    setInitialValues({
      movementType: defaultMovementType || 'MATERIAL_INWARD',
      dcDate: new Date().toISOString().slice(0, 10),
      lineItems: [{ materialDescription: '', itemCode: '', quantity: '', unit: '', packageCount: '', returnable: false, remarks: '' }],
    });
    setModalOpen(true);
  };

  const handleEdit = (row: GNR) => {
    setEditingId(row.id);
    setInitialValues({
      ...row,
      dcDate: row.dcDate ? new Date(row.dcDate).toISOString().slice(0, 10) : '',
      lineItems: row.lineItems.length ? row.lineItems : [{ materialDescription: '', itemCode: '', quantity: '', unit: '', packageCount: '', returnable: false, remarks: '' }],
    });
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, unknown>) => {
    const url = editingId ? `/api/visitor/gnr/${editingId}` : '/api/visitor/gnr';
    const method = editingId ? 'PUT' : 'POST';
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Save failed');
    }
    fetchGnrs();
  };

  // DC / supporting document upload (BRD §5 step 4) — straight multipart.
  const uploadDc = async (gnrId: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch(`/api/visitor/gnr/${gnrId}/document?which=dc`, { method: 'POST', body: fd });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(json.error ?? 'Upload failed');
      return;
    }
    toast.success('DC document attached');
    fetchGnrs();
  };

  const performAction = async (id: number, action: 'authorize' | 'inward' | 'outward' | 'reject' | 'acknowledge', body?: Record<string, unknown>) => {
    const res = await fetch(`/api/visitor/gnr/${id}/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Action failed');
      return;
    }
    fetchGnrs();
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    const res = await fetch(`/api/visitor/gnr/${deleteId}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Delete failed');
      return;
    }
    setDeleteId(null);
    fetchGnrs();
  };

  // Shared by Export CSV and its Preview, so the preview is the saved file.
  const exportOrder = useReportExportOrder();
  /** Field key → screen column label, for matching the CSV to the table on screen. */
  const columnLabels = () => Object.fromEntries(columns.filter((c) => typeof c.label === 'string').map((c) => [String(c.key), c.label as string]));
  // Raw header + row values (unquoted), arranged like the on-screen table — shared by the CSV and Excel exports.
  const exportTable = (): readonly [string[], Cell[][]] => {
    const allHeaders = ['gnrNo', 'dcNo', 'dcDate', 'movementType', 'status', 'counterpartyName', 'vehicleNumber', 'lineItems'];
    const cells: Cell[][] = gnrs.map((g) => allHeaders.map((h) => {
      const v = h === 'lineItems' ? (g.lineItems?.length ?? 0) : (g as unknown as Record<string, unknown>)[h];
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

  const columns: Column<GNR>[] = ([
    { key: 'gnrNo', label: 'GNR No', className: 'font-medium' },
    { key: 'dcNo', label: 'DC No' },
    { key: 'dcDate', label: 'DC Date', render: (row) => row.dcDate ? new Date(row.dcDate).toLocaleDateString('en-IN') : '—' },
    { key: 'movementType', label: 'Movement', render: (row) => MOVEMENT_TYPES.find((t) => t.value === row.movementType)?.label ?? row.movementType },
    { key: 'counterpartyName', label: 'Party' },
    { key: 'vehicleNumber', label: 'Vehicle' },
    { key: 'lineItems', label: 'Items', render: (row) => row.lineItems?.length ?? 0 },
    {
      key: 'status',
      label: 'Status',
      render: (row) => {
        const tone = gnrStatusTone(row.status);
        return <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium" style={{ backgroundColor: tone.bg, color: tone.fg }}>{formatGnrStatus(row.status)}</span>;
      },
    },
    { key: 'createdAt', label: 'Created', render: (row) => new Date(row.createdAt).toLocaleDateString('en-IN') },
  ] as Column<GNR>[]).map((col) => ({ ...col, className: `${col.className ?? ''} whitespace-nowrap`.trim() }));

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
          {showAdd && !readOnly && (
            <button onClick={handleAdd} className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white transition hover:opacity-90" style={{ backgroundColor: 'var(--primary)' }}>
              <Icon.Plus /> Add
            </button>
          )}
        </div>
      </div>

      {showChart && statusChartData.length > 0 && (
        <ReportChartCard title="GNR by Status">
          <ReportDonutChart data={statusChartData} centerSubtext="records" />
        </ReportChartCard>
      )}

      <StatusFilterTabs tabs={pillTabs} className="" />

      <DataTable
        variant="card"
        columns={columns}
        data={gnrs}
        pagination={pagination}
        loading={loading}
        searchValue={search}
        searchPlaceholder="Search GNR, DC, party, vehicle..."
        onSearchChange={withReset(setSearch)}
        filters={
          <>
            <FilterSelect label="Movement" value={movementType} options={MOVEMENT_TYPES} onChange={withReset(setMovementType)} />
            <DateInput value={dateFrom} onChange={(e) => withReset(setDateFrom)(e.target.value)} className="rounded-lg border px-3 py-2 text-sm" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }} title="From date" />
            <DateInput value={dateTo} onChange={(e) => withReset(setDateTo)(e.target.value)} className="rounded-lg border px-3 py-2 text-sm" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }} title="To date" />
            {(search !== '' || dateFrom !== '' || dateTo !== '') && (
              <ResetFiltersButton count={[(search !== ''), (dateFrom !== ''), (dateTo !== '')].filter(Boolean).length} onClick={() => { setSearch(''); setDateFrom(''); setDateTo(''); }} />
            )}
          </>
        }
        onPageChange={(p) => setPagination((pg) => ({ ...pg, page: p }))}
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => { pager.setPageSize(n); setPagination((pg) => ({ ...pg, page: 1 })); }}
        renderRowActions={readOnly ? undefined : (row) => (
          <span className="inline-flex items-center gap-1">
            {row.status === 'GNR_CREATED' && primaryAction === 'inward' && ['MATERIAL_INWARD', 'RETURNABLE', 'NON_RETURNABLE', 'SERVICE_REPAIR'].includes(row.movementType) && (
              <button onClick={() => performAction(row.id, 'inward')} className="rounded-md px-2 py-1 text-xs font-medium" style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)' }}>Record Inward</button>
            )}
            {row.movementType === 'MATERIAL_OUTWARD' && row.status === 'GNR_CREATED' && (
              <button onClick={() => performAction(row.id, 'authorize')} className="rounded-md px-2 py-1 text-xs font-medium" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>Authorize</button>
            )}
            {row.movementType === 'MATERIAL_OUTWARD' && row.status === 'AUTHORIZED' && primaryAction === 'outward' && (
              <button onClick={() => performAction(row.id, 'outward')} className="rounded-md px-2 py-1 text-xs font-medium" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>Record Outward</button>
            )}
            {!['COMPLETED', 'CANCELLED', 'REJECTED'].includes(row.status) && !row.dcDocumentUrl && (
              <label className="rounded-md px-2 py-1 text-xs font-medium cursor-pointer" style={{ color: 'var(--text-muted)' }}>
                Attach DC
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,.pdf"
                  className="hidden"
                  onChange={(e) => void uploadDc(row.id, e)}
                />
              </label>
            )}
            {row.dcDocumentUrl && (
              <PreviewButton variant="icon" label="Preview DC document" source={row.dcDocumentUrl} title={`DC document — ${row.gnrNo}`} fileName={`dc-${row.gnrNo}`} />
            )}
            {row.dcDocumentUrl && (
              <a href={row.dcDocumentUrl} target="_blank" rel="noopener noreferrer" title="View DC document" className="rounded-md px-2 py-1 text-xs font-medium" style={{ color: 'var(--primary)' }}>DC Doc</a>
            )}
            {row.status === 'INWARD_RECORDED' && (
              <button onClick={() => performAction(row.id, 'acknowledge')} className="rounded-md px-2 py-1 text-xs font-medium" style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)' }}>Acknowledge</button>
            )}
            {['GNR_CREATED', 'AWAITING_AUTHORIZATION'].includes(row.status) && (
              <RowAction label="Edit" onClick={() => handleEdit(row)}>
                <Pencil className="h-3.5 w-3.5" />
              </RowAction>
            )}
            {['GNR_CREATED', 'AWAITING_AUTHORIZATION', 'AUTHORIZED'].includes(row.status) && (
              <button onClick={() => performAction(row.id, 'reject', { reason: 'Rejected' })} className="rounded-md px-2 py-1 text-xs font-medium" style={{ color: 'var(--color-danger)' }}>Reject</button>
            )}
            {!['INWARD_RECORDED', 'OUTWARD_RECORDED', 'COMPLETED', 'CANCELLED', 'REJECTED'].includes(row.status) && (
              <RowAction label="Delete" tone="danger" onClick={() => setDeleteId(row.id)}>
                <Trash2 className="h-3.5 w-3.5" />
              </RowAction>
            )}
          </span>
        )}
        emptyMessage={tabs.value ? `No ${tabs.items.find((i) => i.value === tabs.value)?.label.toLowerCase() ?? ''} GNR records found.` : 'No GNR records found.'}
      />

      <GNRFormModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        initialValues={initialValues}
        title={editingId ? 'Edit GNR' : 'Create GNR'}
        submitLabel={editingId ? 'Update' : 'Save'}
      />

      <ConfirmDialog
        title="Delete GNR"
        message="Are you sure you want to delete this GNR?"
        isOpen={deleteId !== null}
        onConfirm={handleDelete}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
