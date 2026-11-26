/**
 * Documents tab — the documents that apply to a candidate, split by when they are
 * due (Before Offer Letter, Before Joining Letter), with upload, verify, reject and
 * re-upload. Which document is due when is set in Masters > Stage-wise Documents.
 * Every rejection carries a reason that is emailed to the candidate.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, DataTable, FormModal, SearchableSelect, StatusBadge, useToast, type BadgeTone, type Column, type FieldDef } from '@/components/ui';
import { useRecruitmentAccess } from './useRecruitmentAccess';
import CandidateGate from './CandidateGate';
import FileActions from './FileActions';
import ActionChip from './ActionChip';
import DateInput from '@/components/ui/DateInput';

import RowIconButton from '@/components/ui/RowIconButton';
interface ChecklistRow {
  documentTypeId: number;
  documentName: string;
  documentCode: string;
  category: string;
  mandatory: boolean;
  requiredStage: 'BEFORE_OFFER' | 'BEFORE_JOINING' | null;
  expiryRequired: boolean;
  allowedFileTypes: string | null;
  maxFileSizeMb: number;
  multipleFiles: boolean;
  status: string;
  count: number;
}

interface DocRow {
  id: number;
  fileName: string | null;
  fileUrl: string | null;
  storagePath: string | null;
  status: string;
  version: number;
  remarks: string | null;
  verifierRemarks: string | null;
  expiryDate: string | null;
  verifiedAt: string | null;
  documentType: { id: number; documentName: string; category: string };
  verifiedBy: { id: number; firstName: string; lastName: string } | null;
}

interface Gate { ok: boolean; missing: string[]; notVerified: string[]; requiredCount: number }
type StageKey = 'BEFORE_OFFER' | 'BEFORE_JOINING';

const STAGE_LABEL: Record<StageKey, string> = { BEFORE_OFFER: 'Before Offer Letter', BEFORE_JOINING: 'Before Joining Letter' };

const STATUS_TONE: Record<string, BadgeTone> = {
  Verified: 'success',
  Uploaded: 'info',
  'Under Verification': 'accent',
  Rejected: 'danger',
  'Re-upload Required': 'warning',
  Pending: 'neutral',
};

const pill = (status: string) => <StatusBadge tone={STATUS_TONE[status] ?? 'neutral'}>{status}</StatusBadge>;

const reasonFields: FieldDef[] = [{ name: 'remarks', label: 'Reason (shown to the candidate)', type: 'textarea', required: true, placeholder: 'e.g. PAN image unclear — please upload a clearer copy' }];
const inputStyle = { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' } as const;

export default function DocVerificationTab() {
  return (
    <CandidateGate actionLabel="Open Documents">
      {(candidateId) => <DocVerificationInner key={candidateId} selectedCandidate={candidateId} />}
    </CandidateGate>
  );
}

function DocVerificationInner({ selectedCandidate }: { selectedCandidate: string }) {
  const toast = useToast();
  const { can } = useRecruitmentAccess();
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [checklist, setChecklist] = useState<ChecklistRow[]>([]);
  const [gates, setGates] = useState<Record<StageKey, Gate> | null>(null);
  // Starts true so the tables show Loading rather than "Nothing is due".
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [uploadDocType, setUploadDocType] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  // A browser file box cannot be cleared through state: a new key gives a fresh, empty one.
  const [fileInputKey, setFileInputKey] = useState(0);
  const [uploadExpiry, setUploadExpiry] = useState('');
  const [uploadRemarks, setUploadRemarks] = useState('');
  const [uploading, setUploading] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [reasonFor, setReasonFor] = useState<{ doc: DocRow; status: 'Rejected' | 'Re-upload Required' } | null>(null);

  const fetchDocs = useCallback(async () => {
    if (!selectedCandidate) { setDocs([]); setChecklist([]); setGates(null); return; }
    setLoading(true);
    try {
      const res = await fetch(`/api/recruitment/candidates/${selectedCandidate}/documents`);
      const json = await res.json().catch(() => ({}));
      // A failed load must not read as "Nothing is due at this stage".
      if (!res.ok) throw new Error(json.error ?? 'Could not load the documents');
      setDocs(json.data ?? []);
      setChecklist(json.checklist ?? []);
      setGates(json.gates ?? null);
      setLoadError(null);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Could not load the documents';
      setDocs([]);
      setChecklist([]);
      setGates(null);
      setLoadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [selectedCandidate, toast]);

  useEffect(() => { void fetchDocs(); }, [fetchDocs]);

  const picked = checklist.find((c) => String(c.documentTypeId) === uploadDocType);
  const docTypeOptions = checklist.map((d) => ({ label: `${d.documentName}${d.mandatory ? ' *' : ''}`, value: d.documentTypeId }));
  const dueAt = (stage: StageKey) => checklist.filter((c) => c.requiredStage === stage);
  const optional = checklist.filter((c) => !c.requiredStage);

  const resetUploadForm = () => {
    setUploadDocType('');
    setUploadFile(null);
    setFileInputKey((k) => k + 1);
    setUploadExpiry('');
    setUploadRemarks('');
  };

  const upload = async () => {
    if (!selectedCandidate || !uploadDocType || !uploadFile) {
      toast.error('Document type and file are required');
      return;
    }
    if (picked?.expiryRequired && !uploadExpiry) {
      toast.error(`${picked.documentName} needs an expiry date`);
      return;
    }
    setUploading(true);
    try {
      const formData = new FormData();
      formData.set('documentTypeId', uploadDocType);
      formData.set('file', uploadFile);
      if (uploadRemarks) formData.set('remarks', uploadRemarks);
      if (uploadExpiry) formData.set('expiryDate', uploadExpiry);
      const res = await fetch(`/api/recruitment/candidates/${selectedCandidate}/documents`, { method: 'POST', body: formData });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Upload failed');
      toast.success('Document uploaded');
      resetUploadForm();
      await fetchDocs();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const setStatus = async (docId: number, status: string, remarks?: string) => {
    const res = await fetch(`/api/recruitment/candidates/${selectedCandidate}/documents/${docId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, remarks: remarks ?? null }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? 'Failed to update');
    await fetchDocs();
  };

  const requestDocs = async (stage: StageKey) => {
    setRequesting(true);
    try {
      const res = await fetch(`/api/recruitment/candidates/${selectedCandidate}/documents/request?stage=${stage}`, { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (res.status === 502) toast.error(`Email not sent — ${json.email?.error ?? 'mail server problem'}`);
      else if (!res.ok) toast.error(json.error ?? 'Could not send the request');
      else toast.success(`Requested ${json.requested?.length ?? 0} document(s) by email`);
    } finally {
      setRequesting(false);
    }
  };

  const checklistCols: Column<ChecklistRow & { id: number }>[] = [
    { key: 'documentName', label: 'Document', render: (r) => `${r.documentName}${r.mandatory ? ' *' : ''}`, className: 'font-medium' },
    { key: 'category', label: 'Category' },
    { key: 'allowed', label: 'Accepts', render: (r) => `${(r.allowedFileTypes ?? 'any').toUpperCase()} · ≤ ${r.maxFileSizeMb} MB` },
    { key: 'status', label: 'Status', render: (r) => pill(r.status) },
  ];

  const columns: Column<DocRow>[] = [
    { key: 'documentType', label: 'Document', render: (row) => row.documentType?.documentName ?? '—' },
    {
      key: 'fileName', label: 'File',
      render: (row) => (
        <div className="space-y-1">
          <span style={{ color: row.storagePath ? 'var(--text-primary)' : 'var(--text-muted)' }}>{row.fileName ?? '—'}</span>
          <FileActions url={row.storagePath ? row.fileUrl : null} fileName={row.fileName} title={row.documentType?.documentName ?? 'Document'} />
        </div>
      ),
    },
    { key: 'version', label: 'Ver.', render: (row) => `v${row.version}` },
    { key: 'status', label: 'Status', render: (row) => pill(row.status) },
    { key: 'expiryDate', label: 'Expiry', render: (row) => (row.expiryDate ? new Date(row.expiryDate).toLocaleDateString() : '—') },
    { key: 'verifierRemarks', label: 'Verifier remarks', render: (row) => row.verifierRemarks ?? '—' },
    {
      key: 'verifiedAt', label: 'Verified by',
      render: (row) => (row.verifiedAt ? `${row.verifiedBy ? `${row.verifiedBy.firstName} ${row.verifiedBy.lastName}, ` : ''}${new Date(row.verifiedAt).toLocaleDateString()}` : '—'),
    },
  ];


  return (
    <div className="space-y-4">
      {selectedCandidate && loadError && <Alert tone="danger">Could not load this candidate's documents: {loadError}</Alert>}

      {selectedCandidate && !loadError && (
        <>
          {(['BEFORE_OFFER', 'BEFORE_JOINING'] as StageKey[]).map((stage) => {
            const gate = gates?.[stage];
            const rows = dueAt(stage);
            return (
              <div key={stage} className="card space-y-3 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {STAGE_LABEL[stage]}
                      {gate && gate.requiredCount > 0 && <StatusBadge tone={gate.ok ? 'success' : 'warning'} dot>{gate.ok ? 'All verified' : 'Incomplete'}</StatusBadge>}
                    </h3>
                    {gate && gate.missing.length > 0 && <p className="mt-1 text-xs" style={{ color: 'var(--color-danger)' }}>Not uploaded: {gate.missing.join(', ')}</p>}
                    {gate && gate.notVerified.length > 0 && <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>Awaiting verification: {gate.notVerified.join(', ')}</p>}
                  </div>
                  {can.work && gate && !gate.ok && (
                    <Button variant="secondary" type="button" onClick={() => void requestDocs(stage)} loading={requesting}>Request by email</Button>
                  )}
                </div>
                <DataTable columns={checklistCols} data={rows.map((c) => ({ ...c, id: c.documentTypeId }))} loading={loading} emptyMessage="Nothing is due at this stage for this candidate." />
              </div>
            );
          })}

          {optional.length > 0 && (
            <div className="card space-y-3 p-5">
              <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Optional Documents</h3>
              <DataTable columns={checklistCols} data={optional.map((c) => ({ ...c, id: c.documentTypeId }))} loading={loading} />
            </div>
          )}

          {can.work && <div className="card p-5 space-y-3">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Upload Document</h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
              <div>
                <label className="text-xs" style={{ color: 'var(--text-muted)' }}>Document Type *</label>
                <SearchableSelect value={uploadDocType} options={docTypeOptions} onChange={(v) => setUploadDocType(String(v))} placeholder="Select type" />
              </div>
              <div>
                <label className="text-xs" style={{ color: 'var(--text-muted)' }}>File *</label>
                <input key={fileInputKey} type="file" className="w-full text-sm" onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)} />
                {picked && <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>{(picked.allowedFileTypes ?? 'any type').toUpperCase()} · up to {picked.maxFileSizeMb} MB</p>}
              </div>
              <div>
                <label className="text-xs" style={{ color: 'var(--text-muted)' }}>Expiry date{picked?.expiryRequired ? ' *' : ''}</label>
                <DateInput className="w-full rounded-lg border px-3 py-2 text-sm" style={inputStyle} value={uploadExpiry} onChange={(e) => setUploadExpiry(e.target.value)} />
              </div>
              <div>
                <label className="text-xs" style={{ color: 'var(--text-muted)' }}>Remarks</label>
                <input className="w-full rounded-lg border px-3 py-2 text-sm" style={inputStyle} value={uploadRemarks} onChange={(e) => setUploadRemarks(e.target.value)} />
              </div>
            </div>
            <div className="flex justify-end">
              <button onClick={() => void upload()} disabled={uploading} className="rounded-lg px-4 py-2 text-sm font-medium text-white" style={{ backgroundColor: 'var(--primary)', opacity: uploading ? 0.6 : 1 }}>
                {uploading ? 'Uploading...' : 'Upload'}
              </button>
            </div>
          </div>}

          <DataTable
            columns={columns}
            data={docs}
            loading={loading}
            emptyMessage="No documents uploaded yet."
            renderRowActions={can.work ? (row) => (
              <div className="flex flex-wrap items-center gap-1">
                {row.status !== 'Verified' && row.storagePath && <RowIconButton kind="approve" label="Verify" onClick={() => void setStatus(row.id, 'Verified').catch((e) => toast.error(e.message))} />}
                {row.status !== 'Rejected' && <RowIconButton kind="reject" onClick={() => setReasonFor({ doc: row, status: 'Rejected' })} />}
                {row.status !== 'Re-upload Required' && <ActionChip tone="warning" onClick={() => setReasonFor({ doc: row, status: 'Re-upload Required' })}>Ask Re-upload</ActionChip>}
              </div>
            ) : undefined}
          />
        </>
      )}

      <FormModal
        title={reasonFor ? `${reasonFor.status === 'Rejected' ? 'Reject' : 'Request re-upload of'} — ${reasonFor.doc.documentType?.documentName ?? 'document'}` : ''}
        fields={reasonFields}
        initialValues={{}}
        isOpen={reasonFor !== null}
        onClose={() => setReasonFor(null)}
        onSubmit={async (values) => {
          if (!reasonFor) return;
          await setStatus(reasonFor.doc.id, reasonFor.status, String(values.remarks));
          toast.success('Saved — the candidate has been emailed the reason');
          setReasonFor(null);
        }}
        submitLabel="Confirm"
      />
    </div>
  );
}
