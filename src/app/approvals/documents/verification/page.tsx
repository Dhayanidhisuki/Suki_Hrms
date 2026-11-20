/**
 * Approvals › Document Verification — the documents employees uploaded for
 * themselves from ESS › My Documents, waiting for one HR / Admin user to
 * verify them against the employee's own record.
 *
 * One row per employee. Opening a row shows that employee's documents in one
 * popup (EmployeeDocumentsModal) — Preview, Download and the verdicts, one at
 * a time or together — with the full review drawer one click further. Rows
 * can also be decided in bulk from the Pending tab (every pending document of
 * the selected employees).
 *
 * Single step: whoever acts first decides (Verify, Reject with a reason, or
 * ask for a re-upload). Verdicts run through the same document service as the
 * Documents module, so both screens always show the same status, and the
 * employee gets the in-app + email notification either way.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, FolderOpen, RotateCcw, XCircle } from 'lucide-react';
import {
  Button,
  Checkbox,
  ConfirmDialog,
  DataTable,
  FormModal,
  KPICard,
  KPIGrid,
  MasterSearchInput,
  PersonPhoto,
  PageHeader,
  SearchableSelect,
  SectionCard,
  StatusBadge,
  Tabs,
  useToast,
  type Column,
  type FieldDef,
  type Pagination,
} from '@/components/ui';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import DocumentPreviewDrawer from '@/components/documents/DocumentPreviewDrawer';
import DocumentVersionHistory from '@/components/documents/DocumentVersionHistory';
import { REJECTION_REASONS, type PlatformDocument } from '@/components/documents/types';
import EmployeeDocumentsModal, {
  EmployeeRecordPanel,
  initials,
  type Decision,
  type EmployeeOnRecord,
  type QueueDocument,
} from '@/components/approvals/EmployeeDocumentsModal';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { formatDate } from '@/lib/format-date';
import { empId } from '@/lib/employeeId';

type QueueTab = 'pending' | 'verified' | 'rejected' | 'reupload';

type EmployeeRow = {
  employeeId: number;
  employee: EmployeeOnRecord | null;
  documents: QueueDocument[];
  latestUploadedAt: string | null;
};

type QueueResponse = {
  data: EmployeeRow[];
  pagination: Pagination;
  counts: Record<QueueTab, number>;
  employeeCounts: Record<QueueTab, number>;
  documentTypes: Array<{ id: number; name: string }>;
};

const TABS: Array<{ key: QueueTab; label: string; description: string }> = [
  { key: 'pending', label: 'Pending', description: 'Employees with documents waiting for verification. Open an employee to review their documents against their record.' },
  { key: 'verified', label: 'Verified', description: 'Employees whose documents an HR or Admin user has verified.' },
  { key: 'rejected', label: 'Rejected', description: 'Employees with rejected documents — each was told why.' },
  { key: 'reupload', label: 'Re-upload Required', description: 'Employees asked to upload a better copy.' },
];

const PAGE_SIZE = 20;  // default rows per page — the user can change it (usePageSize)
const NO_COUNTS: Record<QueueTab, number> = { pending: 0, verified: 0, rejected: 0, reupload: 0 };

const rejectFields: FieldDef[] = [
  { name: 'reasonCode', label: 'Reason', type: 'select', required: true, options: REJECTION_REASONS, defaultValue: 'ILLEGIBLE' },
  { name: 'remark', label: 'Remark', type: 'textarea', required: true, placeholder: 'What is wrong with the document (at least 10 characters)' },
];
const reuploadFields: FieldDef[] = [
  { name: 'remark', label: 'Remark', type: 'textarea', required: true, placeholder: 'What the employee should send instead (at least 10 characters)' },
];

/** Up to three document names as chips, then "+N more". */
function DocumentChips({ documents }: { documents: QueueDocument[] }) {
  const names = [...new Set(documents.map((d) => d.documentTypeName))];
  return (
    <div className="flex max-w-[360px] flex-wrap gap-1">
      {names.slice(0, 3).map((n) => (
        <span key={n} className="truncate rounded-md px-2 py-0.5 text-[11px] font-medium" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
          {n}
        </span>
      ))}
      {names.length > 3 && (
        <span className="rounded-md px-2 py-0.5 text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>+{names.length - 3} more</span>
      )}
    </div>
  );
}

export default function DocumentVerificationPage() {
  const toast = useToast();
  const [tab, setTab] = usePersistedState<QueueTab>('tab', 'pending');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [typeId, setTypeId] = useState<number | ''>('');
  const [page, setPage] = useState(1);
  const pager = usePageSize(PAGE_SIZE);
  const [result, setResult] = useState<QueueResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulk, setBulk] = useState<Decision | null>(null);
  const [openRow, setOpenRow] = useState<EmployeeRow | null>(null);
  const [preview, setPreview] = useState<QueueDocument | null>(null);
  const [popupReload, setPopupReload] = useState(0);
  const [historyOf, setHistoryOf] = useState<PlatformDocument | null>(null);

  const [reloadTick, setReloadTick] = useState(0);

  // Every change of what is shown starts from page 1 with nothing selected.
  const refilter = useCallback(() => {
    setPage(1);
    setSelectedIds(new Set());
    setLoading(true);
  }, []);
  const changeTab = (t: QueueTab) => {
    setTab(t);
    refilter();
  };
  const changeType = (v: number | '') => {
    setTypeId(v);
    refilter();
  };
  const changePage = (p: number) => {
    setPage(p);
    setSelectedIds(new Set());
    setLoading(true);
  };
  const load = () => {
    setLoading(true);
    setReloadTick((t) => t + 1);
  };

  // Search waits for a pause in typing rather than refetching per keystroke.
  useEffect(() => {
    const t = setTimeout(() => {
      const q = search.trim();
      if (q === query) return;
      setQuery(q);
      refilter();
    }, 300);
    return () => clearTimeout(t);
  }, [search, query, refilter]);

  useEffect(() => {
    let cancelled = false;
    // The documents API accepts at most 200 per request, so "All" shows 200 per page.
    const qs = new URLSearchParams({ tab, page: String(page), limit: String(Math.min(pager.limit, 200)), view: 'employees' });
    if (query) qs.set('q', query);
    if (typeId) qs.set('documentTypeId', String(typeId));
    fetch(`/api/approvals/documents?${qs.toString()}`)
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === 403) {
          setForbidden(true);
          setResult(null);
          return;
        }
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? 'Failed to load documents');
        if (cancelled) return;
        setForbidden(false);
        setResult(json);
      })
      .catch((err) => {
        if (!cancelled) toast.error(err instanceof Error ? err.message : 'Failed to load documents');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, page, pager.limit, query, typeId, reloadTick, toast]);

  const rows = useMemo(() => result?.data ?? [], [result]);
  const counts = result?.counts ?? NO_COUNTS;
  const employeeCounts = result?.employeeCounts ?? NO_COUNTS;

  // Selection is by employee; a bulk verdict covers every document of theirs in this tab.
  const selectedRows = rows.filter((r) => selectedIds.has(r.employeeId));
  const selected = selectedRows.flatMap((r) => r.documents.map((d) => d.id));
  const allSelected = rows.length > 0 && selectedRows.length === rows.length;
  const toggle = (id: number) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () => setSelectedIds(allSelected ? new Set() : new Set(rows.map((r) => r.employeeId)));

  const decide = async (decision: Decision, values: Record<string, string | number | boolean> = {}) => {
    const ids = selected;
    if (ids.length === 0) return;
    const res = await fetch('/api/approvals/documents/decide', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids, action: decision, ...values }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? 'Update failed');
    const verb = decision === 'verify' ? 'Verified' : decision === 'reject' ? 'Rejected' : 'Sent back for re-upload';
    if (json.failed > 0) {
      const firstError = (json.results as Array<{ ok: boolean; error?: string }>).find((r) => !r.ok)?.error;
      toast.error(`${verb} ${json.done} of ${json.total}. ${json.failed} could not be updated${firstError ? `: ${firstError}` : ''}.`);
    } else {
      toast.success(`${verb} ${json.done} document${json.done === 1 ? '' : 's'}. The employee${json.done === 1 ? ' has' : 's have'} been notified.`);
    }
    setSelectedIds(new Set());
    setBulk(null);
    load();
  };

  const tabWord = tab === 'pending' ? 'pending' : tab === 'verified' ? 'verified' : tab === 'rejected' ? 'rejected' : 're-upload';
  const columns: Column<EmployeeRow>[] = [
    ...(tab === 'pending'
      ? [{
          key: '_select',
          label: '',
          className: 'w-10',
          render: (r: EmployeeRow) => (
            <span onClick={(e) => e.stopPropagation()}>
              <Checkbox checked={selectedIds.has(r.employeeId)} onChange={() => toggle(r.employeeId)} aria-label={`Select ${r.employee?.name ?? 'employee'}`} />
            </span>
          ),
        }]
      : []),
    {
      key: 'employee',
      label: 'Employee',
      render: (r) => (
        <div className="flex items-center gap-3">
          <PersonPhoto employeeId={r.employee?.id} employeeCode={r.employee?.employeeCode} name={r.employee?.name} size={36}>
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
              style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
            >
              {initials(r.employee?.name ?? '')}
            </span>
          </PersonPhoto>
          <div className="min-w-0 leading-tight">
            <div className="truncate font-medium">{r.employee?.name ?? '—'}</div>
            <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {r.employee ? empId(r.employee) : '—'}
              {r.employee?.department ? ` · ${r.employee.department}` : ''}
            </div>
          </div>
        </div>
      ),
    },
    { key: 'designation', label: 'Designation', render: (r) => <span className="text-sm">{r.employee?.designation ?? '—'}</span> },
    { key: 'documents', label: 'Documents', render: (r) => <DocumentChips documents={r.documents} /> },
    {
      key: 'count',
      label: 'Count',
      className: 'text-center',
      render: (r) => (
        <StatusBadge tone={tab === 'pending' ? 'warning' : tab === 'verified' ? 'success' : tab === 'rejected' ? 'danger' : 'info'}>
          <span className="tabular-nums">{r.documents.length}</span>&nbsp;{tabWord}
        </StatusBadge>
      ),
    },
    {
      key: 'latestUploadedAt',
      label: 'Last Uploaded',
      render: (r) => <span className="tabular-nums">{r.latestUploadedAt ? formatDate(r.latestUploadedAt) : '—'}</span>,
    },
  ];

  const tabMeta = TABS.find((t) => t.key === tab) ?? TABS[0];
  const typeOptions = (result?.documentTypes ?? []).map((t) => ({ value: t.id, label: t.name }));

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Documents" moduleLabel="Approval Center" />
      <PageHeader
        eyebrow="Approvals"
        title="Document Verification"
        description="Documents employees uploaded from ESS. Compare each one with the employee record, then verify, reject or ask for a re-upload — any one HR or Admin user can decide."
      />

      <KPIGrid columns={4}>
        <KPICard label="Pending" value={counts.pending} subtitle={`${employeeCounts.pending} employee${employeeCounts.pending === 1 ? '' : 's'}`} tone={counts.pending > 0 ? 'warning' : 'success'} />
        <KPICard label="Verified" value={counts.verified} subtitle={`${employeeCounts.verified} employee${employeeCounts.verified === 1 ? '' : 's'}`} tone="success" />
        <KPICard label="Rejected" value={counts.rejected} subtitle={`${employeeCounts.rejected} employee${employeeCounts.rejected === 1 ? '' : 's'}`} tone="danger" />
        <KPICard label="Re-upload Required" value={counts.reupload} subtitle={`${employeeCounts.reupload} employee${employeeCounts.reupload === 1 ? '' : 's'}`} tone="info" />
      </KPIGrid>

      <Tabs tabs={TABS.map((t) => ({ key: t.key, label: t.label, count: counts[t.key] }))} active={tab} onChange={changeTab} />

      {forbidden ? (
        <SectionCard>
          <p className="py-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
            Only HR and Admin users with document verification access can open this queue.
          </p>
        </SectionCard>
      ) : (
        <SectionCard
          title={`Employees · ${employeeCounts[tab]}`}
          description={tabMeta.description}
          flush
          actions={
            tab === 'pending' && rows.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex cursor-pointer items-center gap-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                  <Checkbox checked={allSelected} onChange={toggleAll} />
                  Select all
                </label>
                {selected.length > 0 && (
                  <>
                    <StatusBadge tone="accent">
                      {selectedRows.length} employee{selectedRows.length === 1 ? '' : 's'} · {selected.length} document{selected.length === 1 ? '' : 's'}
                    </StatusBadge>
                    <Button variant="success" size="sm" onClick={() => setBulk('verify')}>
                      <CheckCircle2 className="h-4 w-4" /> Verify
                    </Button>
                    <Button variant="danger" size="sm" onClick={() => setBulk('reject')}>
                      <XCircle className="h-4 w-4" /> Reject
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => setBulk('reupload')}>
                      <RotateCcw className="h-4 w-4" /> Ask re-upload
                    </Button>
                  </>
                )}
              </div>
            ) : undefined
          }
        >
          <div className="flex flex-wrap items-center gap-2 px-4 py-3">
            <MasterSearchInput value={search} onChange={setSearch} placeholder="Search employee name or ID" widthClass="w-64" />
            <div className="w-56">
              <SearchableSelect
                value={typeId}
                options={typeOptions}
                onChange={(v) => changeType(v === '' ? '' : Number(v))}
                placeholder="All document types"
              />
            </div>
            {(typeId !== '' || search) && (
              <Button variant="ghost" size="sm" onClick={() => { setSearch(''); changeType(''); }}>
                Clear
              </Button>
            )}
          </div>
          <DataTable
            variant="card"
            columns={columns}
            data={rows}
            loading={loading}
            rowKey={(r) => r.employeeId}
            onRowClick={(r) => setOpenRow(r)}
            pagination={result?.pagination}
            onPageChange={changePage}
            pageSize={pager.pageSize}
            onPageSizeChange={(n) => { pager.setPageSize(n); refilter(); }}
            emptyMessage={query || typeId ? 'No employees match the filters.' : `No employees with ${tabMeta.label.toLowerCase()} documents.`}
            renderRowActions={(r) => (
              <Button variant={tab === 'pending' ? 'primary' : 'secondary'} size="sm" onClick={() => setOpenRow(r)} leftIcon={<FolderOpen size={14} />}>
                {tab === 'pending' ? 'Review documents' : 'View documents'}
              </Button>
            )}
          />
        </SectionCard>
      )}

      <ConfirmDialog
        title={`Verify ${selected.length} document${selected.length === 1 ? '' : 's'}`}
        message="Mark every pending document of the selected employees as verified? Each employee is notified by email and in-app. Documents that need an expiry date but have none are skipped."
        confirmLabel="Verify"
        tone="success"
        isOpen={bulk === 'verify'}
        onConfirm={() => decide('verify').catch((err) => toast.error(err instanceof Error ? err.message : 'Update failed'))}
        onClose={() => setBulk(null)}
      />
      <FormModal
        title={`Reject ${selected.length} document${selected.length === 1 ? '' : 's'}`}
        fields={rejectFields}
        initialValues={{ reasonCode: 'ILLEGIBLE' }}
        isOpen={bulk === 'reject'}
        onClose={() => setBulk(null)}
        onSubmit={(values) => decide('reject', values)}
        submitLabel="Reject"
      />
      <FormModal
        title={`Ask ${selected.length} re-upload${selected.length === 1 ? '' : 's'}`}
        fields={reuploadFields}
        initialValues={{}}
        isOpen={bulk === 'reupload'}
        onClose={() => setBulk(null)}
        onSubmit={(values) => decide('reupload', values)}
        submitLabel="Send"
      />

      <EmployeeDocumentsModal
        employeeId={openRow?.employeeId ?? null}
        fallback={openRow ? { employee: openRow.employee, documents: openRow.documents } : null}
        hidden={preview !== null || historyOf !== null}
        reloadKey={popupReload}
        onClose={() => setOpenRow(null)}
        onChanged={load}
        onOpenDetails={(d) => setPreview(d)}
      />

      <DocumentPreviewDrawer
        doc={preview}
        aside={<EmployeeRecordPanel employee={preview?.employee ?? null} />}
        onClose={() => setPreview(null)}
        onChanged={() => {
          load();
          setPopupReload((n) => n + 1);
        }}
        onViewHistory={(d) => {
          setPreview(null);
          setHistoryOf(d);
        }}
      />
      <DocumentVersionHistory
        doc={historyOf}
        onClose={() => setHistoryOf(null)}
        onOpen={(d) => {
          setHistoryOf(null);
          // A version opened from history comes without the employee record, so the drawer shows the file only.
          setPreview({ ...d, employee: null });
        }}
      />
    </div>
  );
}
