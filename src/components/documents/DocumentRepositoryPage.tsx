'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ChevronRight, FileText, Folder, FolderOpen } from 'lucide-react';
import { Button, CardSkeleton, EmptyState, KPICard, KPIGrid, MasterSearchInput, PageHeader, SearchableSelect, StatusBadge, StatusFilterTabs, TablePager } from '@/components/ui';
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

const PAGE_SIZE = 100; // the search API's maximum page size
const MAX_PAGES = 50;
const FOLDERS_PER_PAGE = 24;
const PENDING = new Set(['Uploaded', 'UnderVerification']);

interface SearchResponse {
  data: PlatformDocument[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  counts: { total: number; pending: number; verified: number; expired: number; reupload: number };
}

/** One folder per document owner (an employee, or a candidate in the All view). */
interface OwnerFolder {
  key: string;
  code: string;
  name: string;
  employeeId: number | null;
  docs: PlatformDocument[];
  /** Files that count as uploaded — withdrawn and replaced versions do not. */
  uploaded: number;
  types: number;
  pending: number;
  verified: number;
  attention: number;
  lastUploaded: string;
}

interface TypeOption {
  code: string;
  name: string;
  category?: string;
  mandatoryFlag?: boolean;
  isActive?: boolean;
}

// Masters > Document Types categories, in the order the master lists them.
const DOC_CATEGORY_ORDER = ['IDENTITY', 'EDUCATION', 'EMPLOYMENT', 'OTHER'];
const categoryLabel = (c: string) => (c ? c.charAt(0) + c.slice(1).toLowerCase().replace(/_/g, ' ') : 'Other');

const isUploaded = (d: PlatformDocument) => d.verificationStatus !== 'Withdrawn' && d.verificationStatus !== 'Superseded';

const folderKey = (d: PlatformDocument) => `${d.ownerEntityType}:${d.ownerEntityId}`;

function buildFolders(docs: PlatformDocument[]): OwnerFolder[] {
  const byOwner = new Map<string, PlatformDocument[]>();
  for (const d of docs) {
    const k = folderKey(d);
    const list = byOwner.get(k);
    if (list) list.push(d);
    else byOwner.set(k, [d]);
  }
  return [...byOwner.entries()]
    .map(([key, list]) => {
      const first = list[0];
      const owner = first.ownerEmployee;
      return {
        key,
        code: owner ? empId(owner) : `${first.ownerEntityType} #${first.ownerEntityId}`,
        name: owner?.name ?? '',
        employeeId: owner?.id ?? null,
        docs: list,
        uploaded: list.filter(isUploaded).length,
        types: new Set(list.map((d) => d.documentTypeCode)).size,
        pending: list.filter((d) => PENDING.has(d.verificationStatus)).length,
        verified: list.filter((d) => d.verificationStatus === 'Verified').length,
        attention: list.filter((d) => ['ReuploadRequired', 'Rejected', 'Expired'].includes(d.verificationStatus)).length,
        lastUploaded: list.reduce((m, d) => (d.uploadedAt > m ? d.uploadedAt : m), ''),
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
}

export default function DocumentRepositoryPage({
  lockedCategory,
}: {
  lockedCategory?: DocumentBusinessCategory | null;
}) {
  const [q, setQ] = usePersistedState('q', '');
  const [searchInput, setSearchInput] = usePersistedState('searchInput', '');
  const [folderPage, setFolderPage] = useState(1);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [preview, setPreview] = useState<PlatformDocument | null>(null);
  const [historyOf, setHistoryOf] = useState<PlatformDocument | null>(null);

  // Document type is accepted by the search API (category is already the nav chips above the folders).
  const [typePick, setTypePick] = usePersistedState('typePick', '');
  const [typeOptions, setTypeOptions] = useState<TypeOption[]>([]);

  const category = lockedCategory ?? null;

  // Server-filtered: the tab is sent to the API, the hook only carries the selection.
  const docs = useMemo(() => result?.data ?? [], [result]);
  const tabs = useStatusTabs(docs, getDocStatus, { statuses: DOC_STATUSES, labels: DOC_TAB_LABELS, tones: DOC_TAB_TONES, includeUnknown: false, hideCounts: true });
  const status = DOC_SERVER_VALUE[tabs.value] ?? '';

  useEffect(() => {
    const qs = category ? `?businessCategory=${category}` : '';
    fetch(`/api/platform/document/types${qs}`)
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data?: TypeOption[] }) =>
        setTypeOptions((j.data ?? []).map((t) => ({ code: t.code, name: t.name, category: t.category, mandatoryFlag: t.mandatoryFlag, isActive: t.isActive }))),
      )
      .catch(() => setTypeOptions([]));
  }, [category]);

  useEffect(() => {
    const t = setTimeout(() => {
      setFolderPage(1);
      setQ(searchInput);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Folders need every matching file, so read all pages of the search (100 at a time).
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams();
    params.set('limit', String(PAGE_SIZE));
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
      let first: SearchResponse | null = null;
      const all: PlatformDocument[] = [];
      for (let page = 1; page <= MAX_PAGES; page++) {
        params.set('page', String(page));
        const res = await fetch(`/api/platform/document/search?${params}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? 'Failed to load documents');
        const chunk = json as SearchResponse;
        first ??= chunk;
        all.push(...chunk.data);
        if (page >= chunk.pagination.totalPages) break;
      }
      setResult(first ? { ...first, data: all } : null);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : 'Failed to load documents');
    } finally {
      setLoading(false);
    }
  }, [q, category, typePick, status]);

  useEffect(() => {
    void load();
  }, [load]);

  const folders = useMemo(() => buildFolders(docs), [docs]);
  const openFolder = openKey ? folders.find((f) => f.key === openKey) ?? null : null;
  // KPI cards count employees, not files.
  const employeeKpis = useMemo(
    () => ({
      pending: folders.filter((f) => f.pending > 0).length,
      pendingDocs: folders.reduce((n, f) => n + f.pending, 0),
      allVerified: folders.filter((f) => f.verified > 0 && f.verified === f.uploaded).length,
      verifiedDocs: folders.reduce((n, f) => n + f.verified, 0),
      attention: folders.filter((f) => f.attention > 0).length,
      attentionDocs: folders.reduce((n, f) => n + f.attention, 0),
    }),
    [folders],
  );
  const pagedFolders = folders.slice((folderPage - 1) * FOLDERS_PER_PAGE, folderPage * FOLDERS_PER_PAGE);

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
    setValue: (v: string) => { tabs.setValue(v); setFolderPage(1); },
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Document Management"
        title={title}
        description="One folder per employee — open a folder to see their files by document type. Files are versioned and never hard-deleted."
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

      {openFolder ? (
        <KPIGrid columns={4}>
          <KPICard label="Documents uploaded" value={openFolder.uploaded} tone="info" subtitle={`${openFolder.code} · ${openFolder.types} document types`} />
          <KPICard label="Pending verification" value={openFolder.pending} tone="warning" />
          <KPICard label="Verified" value={openFolder.verified} tone="success" />
          <KPICard label="Expired / resubmit" value={openFolder.attention} tone="danger" />
        </KPIGrid>
      ) : (
        <KPIGrid columns={4}>
          <KPICard label="Employees with documents" value={loading ? '—' : folders.length} tone="info" subtitle={loading ? undefined : `${docs.filter(isUploaded).length} documents uploaded`} />
          <KPICard label="Pending verification" value={loading ? '—' : employeeKpis.pending} tone="warning" subtitle={loading ? undefined : `employees · ${employeeKpis.pendingDocs} documents waiting`} />
          <KPICard label="Fully verified" value={loading ? '—' : employeeKpis.allVerified} tone="success" subtitle={loading ? undefined : `employees · ${employeeKpis.verifiedDocs} documents verified`} />
          <KPICard label="Expired / resubmit" value={loading ? '—' : employeeKpis.attention} tone="danger" subtitle={loading ? undefined : `employees · ${employeeKpis.attentionDocs} documents`} />
        </KPIGrid>
      )}

      {error && <p className="text-sm" style={{ color: 'var(--color-danger)' }}>{error}</p>}

      <StatusFilterTabs tabs={pillTabs} className="" />

      <div className="flex flex-wrap items-center gap-2">
        <MasterSearchInput value={searchInput} onChange={setSearchInput} placeholder="Search emp ID or name" widthClass="w-full sm:w-72" />
        <div className="w-full sm:w-56">
          <SearchableSelect
            value={typePick}
            options={[{ value: '', label: 'All Document Types' }, ...typeOptions.map((t) => ({ value: t.code, label: t.name }))]}
            onChange={(v) => { setTypePick(String(v)); setFolderPage(1); }}
            placeholder="All Document Types"
          />
        </div>
        {!loading && (
          <span className="text-xs sm:ml-auto" style={{ color: 'var(--text-muted)' }}>
            {folders.length} {folders.length === 1 ? 'folder' : 'folders'} · {docs.length} {docs.length === 1 ? 'file' : 'files'}
          </span>
        )}
      </div>

      {openFolder ? (
        <EmployeeFolderView
          folder={openFolder}
          typeOrder={typeOptions}
          showMissing={!tabs.value && !typePick}
          onBack={() => setOpenKey(null)}
          onOpenDoc={setPreview}
        />
      ) : loading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => <CardSkeleton key={i} />)}
        </div>
      ) : folders.length === 0 ? (
        <EmptyState
          icon={<Folder className="h-6 w-6" />}
          title="No folders"
          description={tabs.value ? `No ${(DOC_TAB_LABELS[status] ?? status).toLowerCase()} documents match these filters.` : 'No documents match these filters.'}
        />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {pagedFolders.map((f) => (
              <FolderCard key={f.key} folder={f} onOpen={() => setOpenKey(f.key)} />
            ))}
          </div>
          {folders.length > FOLDERS_PER_PAGE && (
            <TablePager page={folderPage} pageSize={FOLDERS_PER_PAGE} total={folders.length} onPageChange={setFolderPage} />
          )}
        </>
      )}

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

function FolderCard({ folder, onOpen }: { folder: OwnerFolder; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex w-full cursor-pointer items-start gap-3 rounded-2xl border p-4 text-left transition hover:shadow-md"
      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: 'var(--primary-light, var(--bg-subtle))', color: 'var(--primary)' }}>
        <Folder className="h-5 w-5 group-hover:hidden" />
        <FolderOpen className="hidden h-5 w-5 group-hover:block" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold" style={{ color: 'var(--primary)' }}>{folder.code}</span>
        <span className="block truncate text-sm" style={{ color: 'var(--text-primary)' }}>{folder.name || '—'}</span>
        <span className="mt-1 block text-xs" style={{ color: 'var(--text-muted)' }}>
          {folder.uploaded} uploaded · {folder.verified} verified · {formatDate(folder.lastUploaded)}
        </span>
        <span className="mt-2 flex flex-wrap gap-1">
          {folder.pending > 0 && <StatusBadge tone="warning">{folder.pending} pending</StatusBadge>}
          {folder.verified > 0 && <StatusBadge tone="success">{folder.verified} verified</StatusBadge>}
          {folder.attention > 0 && <StatusBadge tone="danger">{folder.attention} need action</StatusBadge>}
        </span>
      </span>
      <ChevronRight className="mt-1 h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
    </button>
  );
}

function EmployeeFolderView({
  folder,
  typeOrder,
  showMissing,
  onBack,
  onOpenDoc,
}: {
  folder: OwnerFolder;
  typeOrder: TypeOption[];
  /** List mandatory types with no file yet — only when no status / type filter is hiding files. */
  showMissing: boolean;
  onBack: () => void;
  onOpenDoc: (d: PlatformDocument) => void;
}) {
  // Category (Masters > Document Types) → document type → files.
  const sections = useMemo(() => {
    const rank = new Map(typeOrder.map((t, i) => [t.code, i]));
    const byType = new Map<string, PlatformDocument[]>();
    for (const d of folder.docs) {
      const list = byType.get(d.documentTypeCode);
      if (list) list.push(d);
      else byType.set(d.documentTypeCode, [d]);
    }
    const types = [...byType.entries()].map(([code, list]) => ({
      code,
      name: list[0].documentTypeName,
      category: list[0].category || 'OTHER',
      docs: [...list].sort((a, b) => b.versionNo - a.versionNo || b.uploadedAt.localeCompare(a.uploadedAt)),
    }));
    const missing = showMissing
      ? typeOrder
          .filter((t) => t.mandatoryFlag && t.isActive !== false && !byType.has(t.code))
          .map((t) => ({ code: t.code, name: t.name, category: t.category || 'OTHER', docs: [] as PlatformDocument[] }))
      : [];
    const byCategory = new Map<string, typeof types>();
    for (const t of [...types, ...missing]) {
      const list = byCategory.get(t.category);
      if (list) list.push(t);
      else byCategory.set(t.category, [t]);
    }
    const catRank = (c: string) => {
      const i = DOC_CATEGORY_ORDER.indexOf(c);
      return i < 0 ? DOC_CATEGORY_ORDER.length : i;
    };
    return [...byCategory.entries()]
      .sort(([a], [b]) => catRank(a) - catRank(b) || a.localeCompare(b))
      .map(([cat, list]) => {
        const docs = list.flatMap((t) => t.docs);
        return {
          category: cat,
          uploaded: docs.filter(isUploaded).length,
          verified: docs.filter((d) => d.verificationStatus === 'Verified').length,
          types: list.sort((a, b) => (rank.get(a.code) ?? 1e9) - (rank.get(b.code) ?? 1e9) || a.name.localeCompare(b.name)),
        };
      });
  }, [folder.docs, typeOrder, showMissing]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border p-4" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-medium"
          style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
        >
          <ArrowLeft className="h-3.5 w-3.5" /> All folders
        </button>
        <FolderOpen className="h-5 w-5" style={{ color: 'var(--primary)' }} />
        <div className="min-w-0">
          <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            {folder.code}{folder.name ? ` — ${folder.name}` : ''}
          </p>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {folder.uploaded} uploaded · {folder.verified} verified · {sections.length} {sections.length === 1 ? 'category' : 'categories'}
          </p>
        </div>
        {folder.employeeId != null && (
          <Link href={`/employees/${folder.employeeId}?tab=documents`} className="text-xs font-medium hover:underline sm:ml-auto" style={{ color: 'var(--primary)' }}>
            Open employee profile
          </Link>
        )}
      </div>

      {sections.map((sec) => (
        <section key={sec.category} className="overflow-hidden rounded-2xl border" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}>
          <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
            <Folder className="h-4 w-4" style={{ color: 'var(--primary)' }} />
            <h3 className="min-w-0 flex-1 truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{categoryLabel(sec.category)}</h3>
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {sec.uploaded} uploaded · {sec.verified} verified
            </span>
          </header>
          <div className="grid gap-px lg:grid-cols-2" style={{ backgroundColor: 'var(--border-main)' }}>
            {sec.types.map((t) => (
              <div key={t.code} style={{ backgroundColor: 'var(--bg-card)' }}>
                <div className="flex items-center gap-2 px-4 pt-3 pb-1">
                  <FileText className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  <p className="min-w-0 flex-1 truncate text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{t.name}</p>
                  {t.docs.length === 0 && <StatusBadge tone="danger">Not uploaded</StatusBadge>}
                </div>
                <ul className="pb-2">
                  {t.docs.map((d) => (
                    <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 pl-10">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm" style={{ color: 'var(--text-primary)' }} title={d.originalFileName}>{d.originalFileName}</p>
                        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          v{d.versionNo} · Uploaded {formatDate(d.uploadedAt)}{d.expiryDate ? ` · Expires ${formatDate(d.expiryDate)}` : ''}
                        </p>
                      </div>
                      <StatusBadge tone={STATUS_TONE[d.verificationStatus] ?? 'neutral'} dot>
                        {STATUS_LABEL[d.verificationStatus] ?? d.verificationStatus}
                      </StatusBadge>
                      <button type="button" className="cursor-pointer text-xs font-medium" style={{ color: 'var(--primary)' }} onClick={() => onOpenDoc(d)}>
                        Open
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
