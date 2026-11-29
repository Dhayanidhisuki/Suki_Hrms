'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Checkbox, DataTable, ModuleKpiRow, StatusBadge, type BadgeTone, type Column } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import { SectionCard, SectionIcon } from '@/components/employees/SectionCard';
import { useEmployeeTabReadOnly } from '@/components/employees/tabAccess';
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
  const readOnly = useEmployeeTabReadOnly();
  const [rows, setRows] = useState<PlatformDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [completeness, setCompleteness] = useState<Completeness | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [preview, setPreview] = useState<PlatformDocument | null>(null);
  const [historyOf, setHistoryOf] = useState<PlatformDocument | null>(null);
  const [group, setGroup] = useState<DocumentBusinessCategory | 'ALL'>('ALL');
  const [typeInfo, setTypeInfo] = useState<Map<string, { name: string; mandatory: boolean; joining: boolean }>>(new Map());
  const nameOf = (code: string) => typeInfo.get(code)?.name ?? code;
  // Withdrawn files and earlier versions are history; hidden unless asked for.
  const [showOld, setShowOld] = useState(false);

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
        const types = ((await typesRes.json()).data ?? []) as { code: string; name: string; mandatoryFlag?: boolean; fromJoining?: boolean }[];
        setTypeInfo(new Map(types.map((t) => [t.code, { name: t.name, mandatory: !!t.mandatoryFlag, joining: !!t.fromJoining }])));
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

  const isOld = (r: PlatformDocument) => ['Withdrawn', 'Superseded', 'Revoked'].includes(r.verificationStatus);
  const isPending = (r: PlatformDocument) => r.verificationStatus === 'Uploaded' || r.verificationStatus === 'UnderVerification';
  const oldCount = rows.filter(isOld).length;
  const pendingCount = rows.filter(isPending).length;
  const visible = useMemo(() => rows.filter((r) => showOld || !isOld(r)), [rows, showOld]);
  // Buckets that actually hold something, with counts.
  const buckets = useMemo(
    () => DOCUMENT_BUSINESS_CATEGORIES.map((code) => ({ code, count: visible.filter((r) => r.businessCategory === code).length })).filter((b) => b.count > 0),
    [visible],
  );
  // Waiting-for-verification first, then newest.
  const filtered = useMemo(
    () =>
      (group === 'ALL' ? visible : visible.filter((r) => r.businessCategory === group))
        .slice()
        .sort((a, b) => Number(isPending(b)) - Number(isPending(a)) || +new Date(b.uploadedAt) - +new Date(a.uploadedAt)),
    [visible, group],
  );

  // The required documents (Masters > Joining Documents marked mandatory) and where each stands for this employee.
  type ReqState = 'verified' | 'pending' | 'missing' | 'expired';
  const required = useMemo(() => {
    if (!completeness) return [] as { code: string; state: ReqState }[];
    const out: { code: string; state: ReqState }[] = [
      ...completeness.missing.map((code) => ({ code, state: 'missing' as const })),
      ...completeness.expired.map((code) => ({ code, state: 'expired' as const })),
      ...completeness.pending.map((code) => ({ code, state: 'pending' as const })),
    ];
    const listed = new Set(out.map((r) => r.code));
    const verified = new Set(rows.filter((r) => r.verificationStatus === 'Verified').map((r) => r.documentTypeCode));
    for (const [code, t] of typeInfo) {
      if (t.joining && t.mandatory && !listed.has(code) && verified.has(code)) out.push({ code, state: 'verified' });
    }
    return out;
  }, [completeness, rows, typeInfo]);
  const REQ: Record<ReqState, { label: string; tone: BadgeTone }> = {
    verified: { label: 'Verified', tone: 'success' },
    pending: { label: 'Pending verification', tone: 'warning' },
    missing: { label: 'Not uploaded', tone: 'danger' },
    expired: { label: 'Expired', tone: 'danger' },
  };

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
      action={readOnly ? undefined : <Button size="sm" variant="primary" onClick={() => setUploadOpen(true)}>Upload</Button>}
    >
      {required.length > 0 && (
        <ModuleKpiRow
          variant="simple"
          items={[
            { id: 'req', label: 'Required', value: required.length },
            { id: 'ok', label: 'Verified', value: required.filter((r) => r.state === 'verified').length },
            { id: 'pend', label: 'Pending verification', value: pendingCount },
            { id: 'miss', label: 'Not uploaded', value: required.filter((r) => r.state === 'missing' || r.state === 'expired').length },
          ]}
        />
      )}

      {required.length > 0 && (
        <div className="mb-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Required documents</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {required.map((r) => (
              <div
                key={r.code}
                className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2"
                style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
              >
                <span className="truncate text-sm" style={{ color: 'var(--text-primary)' }}>{nameOf(r.code)}</span>
                <StatusBadge tone={REQ[r.state].tone}>{REQ[r.state].label}</StatusBadge>
              </div>
            ))}
          </div>
        </div>
      )}

      {pendingCount > 0 && (
        <div className="mb-3">
          <Alert tone="warning">
            {pendingCount} document{pendingCount === 1 ? ' is' : 's are'} waiting for verification. Click <strong>Review</strong> to open it and Verify or Reject.
          </Alert>
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="rounded-full px-3 py-1 text-xs font-medium"
            style={{ backgroundColor: group === 'ALL' ? 'var(--primary)' : 'var(--bg-subtle)', color: group === 'ALL' ? 'var(--primary-foreground, #fff)' : 'var(--text-secondary)' }}
            onClick={() => setGroup('ALL')}
          >
            All {visible.length}
          </button>
          {buckets.map(({ code, count }) => (
            <button
              key={code}
              type="button"
              className="rounded-full px-3 py-1 text-xs font-medium"
              style={{ backgroundColor: group === code ? 'var(--primary)' : 'var(--bg-subtle)', color: group === code ? 'var(--primary-foreground, #fff)' : 'var(--text-secondary)' }}
              onClick={() => setGroup(code)}
            >
              {BUSINESS_CATEGORY_LABELS[code]} {count}
            </button>
          ))}
        </div>
        {oldCount > 0 && (
          <Checkbox checked={showOld} onChange={(v) => setShowOld(Boolean(v))} label={`Show withdrawn & earlier versions (${oldCount})`} />
        )}
      </div>
      {error && <p className="mb-2 text-sm" style={{ color: 'var(--color-danger-text)' }}>{error}</p>}
      <DataTable
        columns={columns}
        data={filtered}
        loading={loading}
        variant="card"
        emptyMessage={showOld ? 'No documents on file for this employee yet.' : 'No current documents. Tick "Show withdrawn & earlier versions" to see history.'}
        renderRowActions={(row) =>
          isPending(row) && !readOnly ? (
            <Button size="xs" variant="primary" onClick={() => setPreview(row)}>Review</Button>
          ) : (
            <button
              type="button"
              className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
              style={{ color: 'var(--primary)' }}
              onClick={() => setPreview(row)}
            >
              <Icon name="view" size={14} strokeWidth={2} />
              Open
            </button>
          )
        }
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
