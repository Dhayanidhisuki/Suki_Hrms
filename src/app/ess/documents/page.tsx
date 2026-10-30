/**
 * Employee Self Service — Documents. Self-service: employeeId is resolved
 * from the session by the platform document API itself (never sent by the
 * client). An employee may upload, view, download and withdraw their own
 * documents; verification is HR-only and happens elsewhere.
 */

'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Button, ConfirmDialog, DataTable, PageHeader, SearchableSelect, SectionCard, Spinner, StatusBadge, StatusFilterTabs, Tabs, useToast, type BadgeTone, type Column } from '@/components/ui';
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
  // Two lists: what I uploaded (can be updated or withdrawn) and what HR issued to me (download only).
  const [scope, setScope] = useState<'uploaded' | 'issued'>('uploaded');
  const mine = useMemo(() => docs.filter((d) => !isIssuedByHr(d)), [docs]);
  const issued = useMemo(() => docs.filter((d) => isIssuedByHr(d)), [docs]);
  const scoped = scope === 'issued' ? issued : mine;
  // A document type already uploaded (and not sent back) is changed with Update, so it is not offered again in the dropdown.
  const alreadyUploaded = useMemo(() => {
    const live = new Set<string>();
    for (const d of mine) {
      if (!['Superseded', 'Withdrawn', 'Revoked', 'Rejected', 'ReuploadRequired', 'Expired'].includes(d.verificationStatus)) live.add(d.documentTypeCode);
    }
    return live;
  }, [mine]);
  const pickable = useMemo(
    () => types.filter((t) => t.uploadMode !== 'HR_ONLY' && (!alreadyUploaded.has(t.code) || t.code === selectedType)),
    [types, alreadyUploaded, selectedType],
  );
  const presentStatuses = useMemo(() => DOC_STATUSES.filter((st) => scoped.some((d) => d.verificationStatus === st)), [scoped]);
  const tabs = useStatusTabs(scoped, getDocStatus, { statuses: presentStatuses, labels: DOC_STATUS_LABELS, tones: DOC_PILL_TONES });

  // Rows carry only the type code/name; the category lives on the type list.
  const filterDefs = useMemo<FilterDef<DocRow>[]>(() => {
    const categoryByCode = new Map(types.map((t) => [t.code, t.category]));
    return [
      { key: 'type', label: 'Document Types', get: (d) => d.documentTypeName },
      { key: 'category', label: 'Categories', get: (d) => categoryByCode.get(d.documentTypeCode) },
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

  /** Sends one file for one document type. Returns whether it went through. */
  const sendFile = async (code: string, file: File, expiry: string): Promise<boolean> => {
    if (!ownEmployeeId) return false;
    try {
      const form = new FormData();
      form.set('file', file);
      form.set('documentTypeCode', code);
      form.set('ownerEntityType', OWNER_ENTITY_TYPE);
      form.set('ownerEntityId', String(ownEmployeeId));
      if (expiry) form.set('expiryDate', expiry);
      const res = await fetch('/api/platform/document', { method: 'POST', body: form });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Upload failed');
      }
      // With document approval switched off the file is accepted at once; otherwise HR verifies it.
      const saved = await res.json().catch(() => null);
      toast.success(saved?.verificationStatus === 'Verified' ? 'Uploaded and saved to your record.' : 'Uploaded. HR will verify it.');
      await fetchAll();
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
      return false;
    }
  };

  const handleUpload = async () => {
    const file = fileInputRef.current?.files?.[0];
    if (!file || !selectedType) return;
    setUploading(true);
    const ok = await sendFile(selectedType, file, expiryDate);
    if (ok) {
      setSelectedType('');
      setExpiryDate('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
    setUploading(false);
  };

  // Update = send a new version of a document already uploaded; the platform keeps the old one as an earlier copy.
  const updateFileRef = useRef<HTMLInputElement>(null);
  const updateCode = useRef('');
  const updateDoc = useRef<DocRow | null>(null);
  const [updatingCode, setUpdatingCode] = useState<string | null>(null);
  const startUpdate = (d: DocRow) => {
    const def = types.find((t) => t.code === d.documentTypeCode);
    if (def?.expiryRequired) {
      // These need an expiry date, which the form below asks for.
      setSelectedType(d.documentTypeCode);
      toast.info(`Enter the new expiry date and choose the file for ${d.documentTypeName} below.`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    updateCode.current = d.documentTypeCode;
    updateDoc.current = d;
    if (updateFileRef.current) {
      updateFileRef.current.accept = def ? def.allowedFileTypes.split(',').map((e) => `.${e.trim()}`).join(',') : '';
      updateFileRef.current.click();
    }
  };
  const onUpdateFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const code = updateCode.current;
    e.target.value = '';
    if (!file || !code) return;
    setUpdatingCode(code);
    const current = updateDoc.current;
    const def = types.find((t) => t.code === code);
    // A document still waiting for HR holds its slot, so it is withdrawn first. Check the new file is acceptable
    // before that, so a bad file never costs the employee their current upload.
    if (current?.verificationStatus === 'Uploaded') {
      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      const allowed = (def?.allowedFileTypes ?? '').split(',').map((x) => x.trim().toLowerCase());
      if (def && (!allowed.includes(ext) || file.size > def.maxFileSizeMb * 1024 * 1024)) {
        toast.error(`Choose a ${def.allowedFileTypes.toUpperCase()} file up to ${def.maxFileSizeMb}MB.`);
        setUpdatingCode(null);
        return;
      }
      const w = await fetch(`/api/platform/document/${current.id}/withdraw`, { method: 'POST' });
      if (!w.ok) {
        const j = await w.json().catch(() => ({}));
        toast.error(j.error ?? 'Could not replace your current upload.');
        setUpdatingCode(null);
        return;
      }
    }
    await sendFile(code, file, '');
    setUpdatingCode(null);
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

      <input ref={updateFileRef} type="file" className="hidden" onChange={onUpdateFile} />

      <SectionCard title="Upload a document" description="Pick the document type and attach the file — HR verifies it after upload. Documents marked * are required.">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Document Type</label>
            <SearchableSelect
              value={selectedType}
              options={pickable.map((t) => ({ value: t.code, label: `${t.name}${t.mandatoryFlag ? ' *' : ''}` }))}
              onChange={(v) => setSelectedType(String(v))}
              placeholder="Select…"
            />
            {selectedTypeDef && (
              <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                {selectedTypeDef.allowedFileTypes.toUpperCase()} · max {selectedTypeDef.maxFileSizeMb}MB
                {alreadyUploaded.has(selectedTypeDef.code) ? ' · this replaces your current upload' : ''}
              </p>
            )}
            {pickable.length === 0 && (
              <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                You have uploaded every document type. To change one, use Update in My uploads below.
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
        <div className="mb-3">
          <Tabs
            tabs={[
              { key: 'uploaded', label: 'My uploads', count: mine.length },
              { key: 'issued', label: 'Issued by HR', count: issued.length },
            ]}
            active={scope}
            onChange={setScope}
          />
        </div>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <StatusFilterTabs tabs={tabs} className="" />
          {f.controls}
        </div>
        <DataTable
          variant="card"
          columns={columns}
          data={f.filtered}
          emptyMessage={
            tabs.value
              ? `No ${tabLabel.toLowerCase()} documents.`
              : scope === 'issued'
                ? 'HR has not issued any letters or payslips to you yet.'
                : 'You have not uploaded anything yet. Pick a document type above and upload it.'
          }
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
              {!isIssuedByHr(d) && ['Uploaded', 'Verified', 'Rejected', 'ReuploadRequired', 'Expired'].includes(d.verificationStatus) && (
                <button
                  type="button"
                  className="mr-3 text-xs font-medium hover:underline disabled:opacity-50"
                  style={{ color: 'var(--primary)' }}
                  disabled={updatingCode === d.documentTypeCode}
                  onClick={() => startUpdate(d)}
                >
                  {updatingCode === d.documentTypeCode ? 'Updating…' : 'Update'}
                </button>
              )}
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
