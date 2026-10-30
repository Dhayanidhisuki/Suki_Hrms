/**
 * Employee Self Service — Documents. Self-service: employeeId is resolved
 * from the session by the platform document API itself (never sent by the
 * client). An employee may upload, view, download and withdraw their own
 * documents; verification is HR-only and happens elsewhere.
 */

'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Button, ConfirmDialog, DataTable, PageHeader, SearchableSelect, SectionCard, Spinner, StatusBadge, StatusFilterTabs, useToast, type BadgeTone, type Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import Icon from '@/components/layout/NavIcons';
import { downloadFile } from '@/lib/downloadUrl';
import { ESS_SUPERSEDED_LABEL, essStatusLabel, isIssuedByHr, visibleEssDocuments } from '@/lib/essDocuments';

interface DocType {
  code: string;
  name: string;
  category: string;
  mandatoryFlag: boolean;
  expiryRequired: boolean;
  allowedFileTypes: string;
  maxFileSizeMb: number;
  maxFileCount: number;
  uploadMode?: string;
}

interface DocRow {
  id: number;
  documentTypeCode: string;
  documentTypeName: string;
  /** HR_ONLY types are filed by HR (letters, payslips…), never uploaded by the employee. */
  uploadMode?: string;
  documentRef: string;
  versionNo: number;
  originalFileName: string;
  fileSizeBytes: number;
  expiryDate: string | null;
  verificationStatus: string;
  rejectionReasonCode: string | null;
  uploadedAt: string;
}

const STATUS_TONE: Record<string, BadgeTone> = {
  Uploaded: 'warning',
  UnderVerification: 'info',
  Verified: 'success',
  Rejected: 'danger',
  ReuploadRequired: 'danger',
  Expired: 'danger',
  Superseded: 'neutral',
  Withdrawn: 'neutral',
  Revoked: 'neutral',
};

// Verification lifecycle order; only the ones the employee actually has get a tab.
const DOC_STATUSES = ['Uploaded', 'UnderVerification', 'Verified', 'Rejected', 'ReuploadRequired', 'Expired', 'Superseded', 'Withdrawn', 'Revoked'];
const DOC_STATUS_LABELS: Record<string, string> = {
  UnderVerification: 'Under Verification',
  ReuploadRequired: 'Reupload Required',
  Superseded: ESS_SUPERSEDED_LABEL,
};
// Pill tones are looked up by the lower-cased status.
const DOC_PILL_TONES = {
  uploaded: 'warning',
  underverification: 'default',
  verified: 'success',
  rejected: 'danger',
  reuploadrequired: 'danger',
  expired: 'danger',
  superseded: 'neutral',
  withdrawn: 'neutral',
  revoked: 'neutral',
} as const;
const getDocStatus = (d: { verificationStatus: string }) => d.verificationStatus;

// EMPLOYEE_ID is the current employee — resolved server-side; the client
// only needs it to shape the list/upload query, never to assert identity.
const OWNER_ENTITY_TYPE = 'EMPLOYEE';

function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

export default function EssDocumentsPage() {
  const [ownEmployeeId, setOwnEmployeeId] = useState<number | null>(null);
  const [types, setTypes] = useState<DocType[]>([]);
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [loading, setLoading] = useState(true);
  const toast = useToast();

  const [selectedType, setSelectedType] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [uploading, setUploading] = useState(false);
  const [withdrawDoc, setWithdrawDoc] = useState<DocRow | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // What HR requires of this employee, and where each one stands (Verified beats in-review beats needs-action).
  const required = useMemo(() => {
    return types.filter((t) => t.mandatoryFlag && t.uploadMode !== 'HR_ONLY').map((t) => {
      const mine = docs.filter((d) => d.documentTypeCode === t.code && d.verificationStatus !== 'Superseded' && d.verificationStatus !== 'Withdrawn' && d.verificationStatus !== 'Revoked');
      const has = (...st: string[]) => mine.some((d) => st.includes(d.verificationStatus));
      const state: 'done' | 'review' | 'action' | 'missing' = has('Verified') ? 'done'
        : has('Uploaded', 'UnderVerification') ? 'review'
        : has('Rejected', 'ReuploadRequired', 'Expired') ? 'action' : 'missing';
      return { type: t, state };
    });
  }, [types, docs]);
  const requiredOpen = required.filter((r) => r.state !== 'done').length;
  const presentStatuses = useMemo(() => DOC_STATUSES.filter((st) => docs.some((d) => d.verificationStatus === st)), [docs]);
  const tabs = useStatusTabs(docs, getDocStatus, { statuses: presentStatuses, labels: DOC_STATUS_LABELS, tones: DOC_PILL_TONES });

  // Rows carry only the type code/name; the category lives on the type list.
  const filterDefs = useMemo<FilterDef<DocRow>[]>(() => {
    const categoryByCode = new Map(types.map((t) => [t.code, t.category]));
    return [
      { key: 'type', label: 'Document Types', get: (d) => d.documentTypeName },
      { key: 'category', label: 'Categories', get: (d) => categoryByCode.get(d.documentTypeCode) },
      { key: 'source', label: 'Sources', get: (d) => (isIssuedByHr(d) ? 'Issued by HR' : 'Uploaded by me') },
    ];
  }, [types]);
  const f = useTableFilters(tabs.filtered, filterDefs);

  // The platform document API takes ownerEntityId explicitly (HR also uses
  // it to act on other employees' documents), so the client needs its own
  // employee id to build the query — resolved via the small self-lookup at
  // /api/workforce/me rather than trusted from anywhere else client-side.
  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const meRes = await fetch('/api/workforce/me').catch(() => null);
      let employeeId: number | null = null;
      if (meRes?.ok) {
        const me = await meRes.json();
        employeeId = me.employeeId ?? null;
      } else if (meRes) {
        const j = await meRes.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to resolve your employee record');
      }
      setOwnEmployeeId(employeeId);
      if (!employeeId) throw new Error('This login has no linked employee record');

      const [typesRes, docsRes] = await Promise.all([
        fetch('/api/workforce/my-document-types'),
        // includeSuperseded: every earlier letter/payslip HR issued, not just the newest of each type.
        // visibleEssDocuments drops superseded rows for the employee's own uploads.
        employeeId ? fetch(`/api/platform/document?ownerEntityType=${OWNER_ENTITY_TYPE}&ownerEntityId=${employeeId}&includeSuperseded=1`) : Promise.resolve(null),
      ]);
      if (typesRes.ok) setTypes((await typesRes.json()).data ?? []);
      if (docsRes?.ok) setDocs(visibleEssDocuments(((await docsRes.json()).data ?? []) as DocRow[]));
      else if (docsRes) {
        const j = await docsRes.json().catch(() => ({}));
        toast.error(j.error ?? 'Failed to load documents');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load documents');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  const tabLabel = tabs.items.find((i) => i.value === tabs.value)?.label ?? tabs.value;
  const selectedTypeDef = types.find((t) => t.code === selectedType);

  const handleUpload = async () => {
    const file = fileInputRef.current?.files?.[0];
    if (!file || !selectedType || !ownEmployeeId) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.set('file', file);
      form.set('documentTypeCode', selectedType);
      form.set('ownerEntityType', OWNER_ENTITY_TYPE);
      form.set('ownerEntityId', String(ownEmployeeId));
      if (expiryDate) form.set('expiryDate', expiryDate);
      const res = await fetch('/api/platform/document', { method: 'POST', body: form });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Upload failed');
      }
      toast.success('Document uploaded.');
      setSelectedType('');
      setExpiryDate('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      await fetchAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleWithdraw = async (id: number) => {
    const res = await fetch(`/api/platform/document/${id}/withdraw`, { method: 'POST' });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      toast.error(j.error ?? 'Withdraw failed');
      return;
    }
    await fetchAll();
  };

  const columns: Column<DocRow>[] = [
    {
      key: 'documentTypeName',
      label: 'Type',
      render: (d) => (
        <>
          {d.documentTypeName}
          {isIssuedByHr(d) && (
            <span className="ml-2">
              <StatusBadge tone="info">Issued by HR</StatusBadge>
            </span>
          )}
        </>
      ),
    },
    {
      key: 'originalFileName',
      label: 'File',
      render: (d) => (
        <>
          {d.originalFileName}{' '}
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>({fileSize(d.fileSizeBytes)})</span>
        </>
      ),
    },
    { key: 'uploadedAt', label: 'Uploaded', render: (d) => new Date(d.uploadedAt).toLocaleDateString('en-IN') },
    {
      key: 'expiryDate',
      label: 'Expiry',
      render: (d) => (d.expiryDate ? new Date(d.expiryDate).toLocaleDateString('en-IN') : '—'),
    },
    {
      key: 'verificationStatus',
      label: 'Status',
      render: (d) => (
        <>
          <StatusBadge tone={STATUS_TONE[d.verificationStatus] ?? 'neutral'}>{essStatusLabel(d.verificationStatus)}</StatusBadge>
          {d.rejectionReasonCode && (
            <span className="ml-2 text-xs" style={{ color: 'var(--color-danger)' }}>({d.rejectionReasonCode})</span>
          )}
        </>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Self Service"
        title="My Documents"
        description="Upload a document for your record and track its verification status. Letters and certificates issued by HR also appear here."
      />

      {required.length > 0 && (
        <SectionCard
          title="Documents HR needs from you"
          description={requiredOpen === 0 ? 'All required documents are verified. Thank you.' : `${requiredOpen} of ${required.length} still need your attention.`}
        >
          <ul className="divide-y" style={{ borderColor: 'var(--border-main)' }}>
            {required.map(({ type, state }) => (
              <li key={type.code} className="flex items-center justify-between gap-3 py-2">
                <span className="text-sm" style={{ color: 'var(--text-primary)' }}>{type.name}</span>
                <span className="flex items-center gap-3">
                  <StatusBadge tone={state === 'done' ? 'success' : state === 'review' ? 'info' : state === 'action' ? 'danger' : 'warning'}>
                    {state === 'done' ? 'Verified' : state === 'review' ? 'With HR for review' : state === 'action' ? 'Upload again' : 'Not uploaded'}
                  </StatusBadge>
                  {(state === 'missing' || state === 'action') && (
                    <Button size="sm" variant="secondary" onClick={() => { setSelectedType(type.code); window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }); }}>Upload</Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      <SectionCard title="Upload a document" description="Pick the document type and attach the file — HR verifies it after upload.">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Document Type</label>
            <SearchableSelect
              value={selectedType}
              options={types.filter((t) => t.uploadMode !== 'HR_ONLY').map((t) => ({ value: t.code, label: `${t.name}${t.mandatoryFlag ? ' *' : ''}` }))}
              onChange={(v) => setSelectedType(String(v))}
              placeholder="Select…"
            />
            {selectedTypeDef && (
              <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                {selectedTypeDef.allowedFileTypes.toUpperCase()} · max {selectedTypeDef.maxFileSizeMb}MB
              </p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" style={{ color: 'var(--text-primary)' }}>File</label>
            <input
              ref={fileInputRef}
              type="file"
              accept={selectedTypeDef ? selectedTypeDef.allowedFileTypes.split(',').map((e) => `.${e.trim()}`).join(',') : undefined}
              className="form-control"
            />
          </div>
          {selectedTypeDef?.expiryRequired && (
            <div>
              <label className="mb-1 block text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Expiry Date</label>
              <input
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="form-control"
              />
            </div>
          )}
        </div>
        <div className="mt-4">
          <Button
            variant="primary"
            onClick={handleUpload}
            loading={uploading}
            disabled={!selectedType}
            leftIcon={<Icon name="upload" size={16} />}
          >
            {uploading ? 'Uploading…' : 'Upload'}
          </Button>
        </div>
      </SectionCard>

      {loading ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : (
        <div>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <StatusFilterTabs tabs={tabs} className="" />
          {f.controls}
        </div>
        <DataTable
          variant="card"
          columns={columns}
          data={f.filtered}
          emptyMessage={tabs.value ? `No ${tabLabel.toLowerCase()} documents.` : 'No documents uploaded yet.'}
          renderRowActions={(d) => (
            <>
              <button
                type="button"
                className="mr-3 text-xs font-medium hover:underline"
                style={{ color: 'var(--primary)' }}
                onClick={() =>
                  downloadFile(`/api/platform/document/${d.id}/download`, d.originalFileName).catch((err) =>
                    toast.error(err instanceof Error ? err.message : 'Download failed'),
                  )
                }
              >
                Download
              </button>
              {d.verificationStatus === 'Uploaded' && !isIssuedByHr(d) && (
                <Button size="xs" variant="danger" onClick={() => setWithdrawDoc(d)}>
                  Withdraw
                </Button>
              )}
            </>
          )}
        />
        </div>
      )}

      <ConfirmDialog
        isOpen={withdrawDoc !== null}
        title="Withdraw Document"
        message={withdrawDoc ? `Withdraw ${withdrawDoc.documentTypeName} — "${withdrawDoc.originalFileName}"? It will be removed from your record.` : ''}
        confirmLabel="Withdraw"
        onConfirm={() => { if (withdrawDoc) handleWithdraw(withdrawDoc.id); }}
        onClose={() => setWithdrawDoc(null)}
      />
    </div>
  );
}
