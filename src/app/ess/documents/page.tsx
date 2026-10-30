/**
 * Employee Self Service — Documents. Self-service: employeeId is resolved
 * from the session by the platform document API itself (never sent by the
 * client). An employee may upload, view, download and withdraw their own
 * documents; verification is HR-only and happens elsewhere.
 */

'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Button, ConfirmDialog, DataTable, ModuleKpiRow, PageHeader, SearchableSelect, SectionCard, Spinner, StatusBadge, StatusFilterTabs, useToast, type BadgeTone, type Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import Icon from '@/components/layout/NavIcons';
import { downloadFile } from '@/lib/downloadUrl';
import { ESS_SUPERSEDED_LABEL, REQUIRED_STATE_LABEL, REQUIRED_STATE_TONE, essStatusLabel, isIssuedByHr, requiredDocumentStates, visibleEssDocuments } from '@/lib/essDocuments';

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
  const required = useMemo(() => requiredDocumentStates(types, docs), [types, docs]);
  const countState = (st: string) => required.filter((r) => r.state === st).length;
  const requiredDone = countState('done');
  const donePct = required.length ? Math.round((requiredDone / required.length) * 100) : 100;
  // Per-row upload: the checklist's Upload button opens the file picker and sends the file straight away.
  const rowFileRef = useRef<HTMLInputElement>(null);
  const rowCode = useRef('');
  const [rowBusy, setRowBusy] = useState<string | null>(null);
  const [rowExpiry, setRowExpiry] = useState<Record<string, string>>({});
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
      toast.success('Uploaded. HR will verify it.');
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

  const pickForRow = (code: string) => {
    const def = types.find((t) => t.code === code);
    if (def?.expiryRequired && !rowExpiry[code]) {
      toast.error(`Enter the expiry date for ${def.name} first.`);
      return;
    }
    rowCode.current = code;
    if (rowFileRef.current) {
      rowFileRef.current.accept = def ? def.allowedFileTypes.split(',').map((e) => `.${e.trim()}`).join(',') : '';
      rowFileRef.current.click();
    }
  };

  const onRowFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const code = rowCode.current;
    e.target.value = '';
    if (!file || !code) return;
    setRowBusy(code);
    const ok = await sendFile(code, file, rowExpiry[code] ?? '');
    if (ok) setRowExpiry((x) => ({ ...x, [code]: '' }));
    setRowBusy(null);
  };

  // Why a document came back, so the checklist can say what to fix.
  const rejectionFor = (code: string) =>
    docs.find((d) => d.documentTypeCode === code && d.rejectionReasonCode && ['Rejected', 'ReuploadRequired'].includes(d.verificationStatus))?.rejectionReasonCode ?? null;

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

      <input ref={rowFileRef} type="file" className="hidden" onChange={onRowFile} />

      {required.length > 0 && (
        <ModuleKpiRow
          variant="simple"
          items={[
            { id: 'req', label: 'Required by HR', value: required.length },
            { id: 'ok', label: 'Verified', value: countState('done') },
            { id: 'rev', label: 'With HR for review', value: countState('review') },
            { id: 'todo', label: 'Still to upload', value: countState('missing') + countState('action') },
          ]}
        />
      )}

      {required.length > 0 && (
        <SectionCard
          title="Documents HR needs from you"
          description={requiredDone === required.length ? 'All required documents are verified. Thank you.' : `${requiredDone} of ${required.length} verified — upload the rest below.`}
        >
          <div
            className="mb-3 h-2 w-full overflow-hidden rounded-full"
            style={{ backgroundColor: 'var(--bg-hover)' }}
            role="progressbar"
            aria-valuenow={donePct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Required documents verified"
          >
            <div className="h-full rounded-full transition-all" style={{ width: `${donePct}%`, backgroundColor: 'var(--primary)' }} />
          </div>
          <ul className="divide-y" style={{ borderColor: 'var(--border-main)' }}>
            {required.map(({ type, state }) => {
              const reason = state === 'action' ? rejectionFor(type.code) : null;
              return (
                <li key={type.code} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{type.name}</p>
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      {type.allowedFileTypes.toUpperCase()} · max {type.maxFileSizeMb}MB
                      {reason && <span style={{ color: 'var(--color-danger)' }}> · sent back: {reason}</span>}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone={REQUIRED_STATE_TONE[state]}>{REQUIRED_STATE_LABEL[state]}</StatusBadge>
                    {type.expiryRequired && (state === 'missing' || state === 'action') && (
                      <input
                        type="date"
                        aria-label={`Expiry date for ${type.name}`}
                        value={rowExpiry[type.code] ?? ''}
                        onChange={(e) => setRowExpiry((x) => ({ ...x, [type.code]: e.target.value }))}
                        className="rounded-lg border px-2 py-1 text-xs"
                        style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
                      />
                    )}
                    {(state === 'missing' || state === 'action') && (
                      <Button
                        size="sm"
                        variant="primary"
                        loading={rowBusy === type.code}
                        disabled={rowBusy !== null}
                        leftIcon={<Icon name="upload" size={14} />}
                        onClick={() => pickForRow(type.code)}
                      >
                        {state === 'action' ? 'Upload again' : 'Upload'}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </SectionCard>
      )}

      <SectionCard title="Upload another document" description="Optional certificates and proofs. Pick the type and attach the file — HR verifies it after upload.">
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
        <h2 className="mb-3 text-base font-semibold" style={{ color: 'var(--text-primary)' }}>My documents</h2>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <StatusFilterTabs tabs={tabs} className="" />
          {f.controls}
        </div>
        <DataTable
          variant="card"
          columns={columns}
          data={f.filtered}
          emptyMessage={tabs.value ? `No ${tabLabel.toLowerCase()} documents.` : 'Nothing here yet. Upload from the checklist above, and letters or payslips HR issues to you will appear here too.'}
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
