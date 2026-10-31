'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Button, DataTable, KPICard, KPIGrid, PageHeader, SearchableSelect, StatusBadge, StatusFilterTabs, type Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { formatDate } from '@/lib/format-date';
import { empId } from '@/lib/employeeId';
import {
  BUSINESS_CATEGORY_LABELS,
  DOCUMENT_BUSINESS_CATEGORIES,
  SLUG_BY_BUSINESS_CATEGORY,
  type DocumentBusinessCategory,
} from '@/lib/platform/document/categories';
import DocumentUploadModal from './DocumentUploadModal';
import DocumentPreviewDrawer from './DocumentPreviewDrawer';
import DocumentVersionHistory from './DocumentVersionHistory';
import { STATUS_LABEL, STATUS_TONE, type PlatformDocument } from './types';
import { usePersistedState } from '@/hooks/usePersistedState';

// 'soon' isn't a status: it's the derived "expiring within 30 days" view (sent as expiry=soon).
// Labels match the Status badges in the table; 'Superseded' keeps the old filter's "Previous versions" view.
const DOC_STATUSES = ['Uploaded', 'UnderVerification', 'Verified', 'ReuploadRequired', 'Rejected', 'soon', 'Expired', 'Revoked', 'Withdrawn', 'Superseded'];
const DOC_TAB_LABELS: Record<string, string> = { ...STATUS_LABEL, soon: 'Expiring within 30 days', Superseded: 'Previous versions' };
const DOC_TAB_TONES = { uploaded: 'warning', underverification: 'warning', soon: 'warning', reuploadrequired: 'danger', rejected: 'danger', expired: 'danger', revoked: 'danger', withdrawn: 'neutral', superseded: 'neutral', verified: 'success' } as const;
/** Tab value (lower-cased by the hook) -> the value the API expects. */
const DOC_SERVER_VALUE = Object.fromEntries(DOC_STATUSES.map((s) => [s.toLowerCase(), s]));
const getDocStatus = (d: PlatformDocument) => d.verificationStatus;

interface SearchResponse {
  data: PlatformDocument[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  counts: { total: number; pending: number; verified: number; expired: number; reupload: number };
}

export default function DocumentRepositoryPage({
  lockedCategory,
}: {
  lockedCategory?: DocumentBusinessCategory | null;
}) {
  const [q, setQ] = usePersistedState('q', '');
  const [searchInput, setSearchInput] = usePersistedState('searchInput', '');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [preview, setPreview] = useState<PlatformDocument | null>(null);
  const [historyOf, setHistoryOf] = useState<PlatformDocument | null>(null);

  // Document type is accepted by the search API (category is already the nav chips above the table).
  const [typePick, setTypePick] = usePersistedState('typePick', '');
  const [typeOptions, setTypeOptions] = useState<{ code: string; name: string }[]>([]);

  const category = lockedCategory ?? null;

  // Server-paged and server-filtered: the tab is sent to the API, the hook only carries the selection.
  const docs = useMemo(() => result?.data ?? [], [result]);
  const tabs = useStatusTabs(docs, getDocStatus, { statuses: DOC_STATUSES, labels: DOC_TAB_LABELS, tones: DOC_TAB_TONES, includeUnknown: false, hideCounts: true });
  const status = DOC_SERVER_VALUE[tabs.value] ?? '';

  useEffect(() => {
    const qs = category ? `?businessCategory=${category}` : '';
    fetch(`/api/platform/document/types${qs}`)
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data?: { code: string; name: string }[] }) => setTypeOptions((j.data ?? []).map((t) => ({ code: t.code, name: t.name }))))
      .catch(() => setTypeOptions([]));
  }, [category]);

  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setQ(searchInput);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams();
    params.set('page', String(page));
    params.set('limit', '15');
    if (q.trim()) params.set('q', q.trim());
    if (category) params.set('businessCategory', category);
    if (typePick) params.set('documentTypeCode', typePick);
    if (status === 'Superseded') {
      params.set('verificationStatus', 'Superseded');
      params.set('includeSuperseded', '1');
    } else if (status === 'soon') {
      params.set('expiry', 'soon');
    } else if (status) {
      params.set('verificationStatus', status);
    }
    try {
      const res = await fetch(`/api/platform/document/search?${params}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed to load documents');
      setResult(json);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : 'Failed to load documents');
    } finally {
      setLoading(false);
    }
  }, [page, q, category, typePick, status]);

  useEffect(() => {
    void load();
  }, [load]);

  const columns: Column<PlatformDocument>[] = useMemo(
    () => [
      {
        key: 'employee',
        label: 'Employee',
        render: (r) =>
          r.ownerEmployee ? (
            <Link href={`/employees/${r.ownerEmployee.id}?tab=documents`} className="hover:underline" style={{ color: 'var(--primary)' }}>
              {empId(r.ownerEmployee)}
              <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>{r.ownerEmployee.name}</span>
            </Link>
          ) : (
            <span>{r.ownerEntityType} #{r.ownerEntityId}</span>
          ),
      },
      { key: 'documentTypeName', label: 'Document' },
      {
        key: 'businessCategory',
        label: 'Category',
        render: (r) => BUSINESS_CATEGORY_LABELS[r.businessCategory as DocumentBusinessCategory] ?? r.businessCategory,
      },
      {
        key: 'verificationStatus',
        label: 'Status',
        render: (r) => (
          <StatusBadge tone={STATUS_TONE[r.verificationStatus] ?? 'neutral'} dot>
            {STATUS_LABEL[r.verificationStatus] ?? r.verificationStatus}
          </StatusBadge>
        ),
      },
      { key: 'versionNo', label: 'Ver.', render: (r) => `v${r.versionNo}` },
      { key: 'uploadedAt', label: 'Uploaded', render: (r) => formatDate(r.uploadedAt) },
      { key: 'expiryDate', label: 'Expiry', render: (r) => (r.expiryDate ? formatDate(r.expiryDate) : '—') },
    ],
    [],
  );

  const title = category ? BUSINESS_CATEGORY_LABELS[category] : 'Document repository';
  const counts = result?.counts ?? { total: 0, pending: 0, verified: 0, expired: 0, reupload: 0 };
  // The API only counts All / Verified / Expired / Resubmission required cleanly (its "pending" lumps
  // Uploaded + Under verification together), so only those tabs get a badge.
  const tabCounts: Record<string, number> | null = result
    ? { '': counts.total, verified: counts.verified, expired: counts.expired, reuploadrequired: counts.reupload }
    : null;
  const pillTabs = {
    ...tabs,
    items: tabs.items.map((i) => ({ ...i, count: tabCounts?.[i.value] })),
    setValue: (v: string) => { tabs.setValue(v); setPage(1); },
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Document Management"
        title={title}
        description="Search by employee ID or name. Files are versioned and never hard-deleted."
        actions={
          <div className="flex gap-2">
            <Link href="/documents/types" className="inline-flex items-center rounded-lg border px-3 py-2 text-sm font-medium" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
              Types
            </Link>
            <Button variant="primary" onClick={() => setUploadOpen(true)}>Upload</Button>
          </div>
        }
      />

      <nav className="flex flex-wrap gap-2">
        <Link
          href="/documents"
          className="rounded-full px-3 py-1.5 text-xs font-medium"
          style={{
            backgroundColor: !category ? 'var(--primary)' : 'var(--bg-subtle)',
            color: !category ? '#fff' : 'var(--text-muted)',
          }}
        >
          All
        </Link>
        {DOCUMENT_BUSINESS_CATEGORIES.map((code) => {
          const slug = SLUG_BY_BUSINESS_CATEGORY[code];
          const active = category === code;
          return (
            <Link
              key={code}
              href={`/documents/${slug}`}
              className="rounded-full px-3 py-1.5 text-xs font-medium"
              style={{
                backgroundColor: active ? 'var(--primary)' : 'var(--bg-subtle)',
                color: active ? '#fff' : 'var(--text-muted)',
              }}
            >
              {BUSINESS_CATEGORY_LABELS[code]}
            </Link>
          );
        })}
      </nav>

      <KPIGrid columns={4}>
        <KPICard label="In repository" value={counts.total} tone="info" />
        <KPICard label="Pending verification" value={counts.pending} tone="warning" />
        <KPICard label="Verified" value={counts.verified} tone="success" />
        <KPICard label="Expired / resubmit" value={counts.expired + counts.reupload} tone="danger" />
      </KPIGrid>

      {error && <p className="text-sm" style={{ color: 'var(--color-danger)' }}>{error}</p>}

      <StatusFilterTabs tabs={pillTabs} className="" />

      <DataTable
        variant="card"
        columns={columns}
        data={result?.data ?? []}
        loading={loading}
        pagination={result?.pagination}
        onPageChange={setPage}
        searchValue={searchInput}
        searchPlaceholder="Search emp ID or name"
        filters={
          <>
            <div className="w-52">
              <SearchableSelect
                value={typePick}
                options={[{ value: '', label: 'All Document Types' }, ...typeOptions.map((t) => ({ value: t.code, label: t.name }))]}
                onChange={(v) => { setTypePick(String(v)); setPage(1); }}
                placeholder="All Document Types"
              />
            </div>
          </>
        }
        onSearchChange={(value) => {
          setSearchInput(value);
        }}
        emptyMessage={tabs.value ? `No ${(DOC_TAB_LABELS[status] ?? status).toLowerCase()} documents match these filters.` : 'No documents match these filters.'}
        renderRowActions={(row) => (
          <button type="button" className="text-xs font-medium" style={{ color: 'var(--primary)' }} onClick={() => setPreview(row)}>
            Open
          </button>
        )}
        rowKey={(r) => r.id}
      />

      <DocumentUploadModal
        isOpen={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={() => void load()}
        businessCategory={category}
      />
      <DocumentPreviewDrawer
        doc={preview}
        onClose={() => setPreview(null)}
        onChanged={() => void load()}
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
          setPreview(d);
        }}
      />
    </div>
  );
}
