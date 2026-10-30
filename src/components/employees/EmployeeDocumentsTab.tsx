'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, DataTable, StatusBadge, type Column } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import { SectionCard, SectionIcon } from '@/components/employees/SectionCard';
import { formatDate } from '@/lib/format-date';
import { BUSINESS_CATEGORY_LABELS, DOCUMENT_BUSINESS_CATEGORIES, type DocumentBusinessCategory } from '@/lib/platform/document/categories';
import DocumentUploadModal from '@/components/documents/DocumentUploadModal';
import DocumentPreviewDrawer from '@/components/documents/DocumentPreviewDrawer';
import DocumentVersionHistory from '@/components/documents/DocumentVersionHistory';
import { STATUS_LABEL, STATUS_TONE, type PlatformDocument } from '@/components/documents/types';

interface Completeness {
  complete: boolean;
  missing: string[];
  pending: string[];
  expired: string[];
}

export default function EmployeeDocumentsTab({
  employeeId,
  employeeLabel,
}: {
  employeeId: string;
  employeeLabel: string;
}) {
  const [rows, setRows] = useState<PlatformDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [completeness, setCompleteness] = useState<Completeness | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [preview, setPreview] = useState<PlatformDocument | null>(null);
  const [historyOf, setHistoryOf] = useState<PlatformDocument | null>(null);
  const [group, setGroup] = useState<DocumentBusinessCategory | 'ALL'>('ALL');
  const [typeNames, setTypeNames] = useState<Map<string, string>>(new Map());
  const names = (codes: string[]) => codes.map((c) => typeNames.get(c) ?? c).join(', ');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [listRes, compRes, typesRes] = await Promise.all([
        fetch(`/api/platform/document?ownerEntityType=EMPLOYEE&ownerEntityId=${employeeId}`),
        fetch(`/api/platform/document/completeness?ownerEntityType=EMPLOYEE&ownerEntityId=${employeeId}&stage=JOINING`),
        // Completeness lists type codes (DOC001…); show their names instead.
        fetch('/api/platform/document/types?appliesToEntity=EMPLOYEE&includeInactive=1').catch(() => null),
      ]);
      const listJson = await listRes.json();
      const compJson = await compRes.json();
      if (!listRes.ok) throw new Error(listJson.error ?? 'Failed to load documents');
      setRows(listJson.data ?? []);
      if (compRes.ok) setCompleteness(compJson);
      if (typesRes?.ok) {
        const types = ((await typesRes.json()).data ?? []) as { code: string; name: string }[];
        setTypeNames(new Map(types.map((t) => [t.code, t.name])));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load documents');
    } finally {
      setLoading(false);
    }
  }, [employeeId]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(
    () => (group === 'ALL' ? rows : rows.filter((r) => r.businessCategory === group)),
    [rows, group],
  );

  const columns: Column<PlatformDocument>[] = [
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
    { key: 'uploadedAt', label: 'Last updated', render: (r) => formatDate(r.uploadedAt) },
    { key: 'expiryDate', label: 'Expiry', render: (r) => (r.expiryDate ? formatDate(r.expiryDate) : '—') },
  ];

  return (
    <SectionCard
      title="Documents"
      icon={<SectionIcon.IdCard />}
      action={<Button size="sm" variant="primary" onClick={() => setUploadOpen(true)}>Upload</Button>}
    >
      {completeness && (
        <div className="mb-4 rounded-lg border p-3 text-sm" style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}>
          {completeness.complete
            ? 'Mandatory joining documents are complete.'
            : `Missing: ${names(completeness.missing) || '—'} · Pending: ${names(completeness.pending) || '—'}${completeness.expired.length ? ` · Expired: ${names(completeness.expired)}` : ''}`}
        </div>
      )}
      <div className="mb-3 flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-full px-3 py-1 text-xs font-medium"
          style={{ backgroundColor: group === 'ALL' ? 'var(--primary)' : 'var(--bg-subtle)', color: group === 'ALL' ? 'var(--primary-foreground, #fff)' : 'var(--text-secondary)' }}
          onClick={() => setGroup('ALL')}
        >
          All
        </button>
        {DOCUMENT_BUSINESS_CATEGORIES.map((code) => (
          <button
            key={code}
            type="button"
            className="rounded-full px-3 py-1 text-xs font-medium"
            style={{ backgroundColor: group === code ? 'var(--primary)' : 'var(--bg-subtle)', color: group === code ? 'var(--primary-foreground, #fff)' : 'var(--text-secondary)' }}
            onClick={() => setGroup(code)}
          >
            {BUSINESS_CATEGORY_LABELS[code]}
          </button>
        ))}
      </div>
      {error && <p className="mb-2 text-sm" style={{ color: 'var(--color-danger-text)' }}>{error}</p>}
      <DataTable
        columns={columns}
        data={filtered}
        loading={loading}
        variant="card"
        emptyMessage="No documents on file for this employee yet."
        renderRowActions={(row) => (
          <button
            type="button"
            className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
            style={{ color: 'var(--primary)' }}
            onClick={() => setPreview(row)}
          >
            <Icon name="view" size={14} strokeWidth={2} />
            Open
          </button>
        )}
        rowKey={(r) => r.id}
      />

      <DocumentUploadModal
        isOpen={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={() => void load()}
        businessCategory={group === 'ALL' ? null : group}
        lockedOwner={{ ownerEntityType: 'EMPLOYEE', ownerEntityId: Number(employeeId), label: employeeLabel }}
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
    </SectionCard>
  );
}
