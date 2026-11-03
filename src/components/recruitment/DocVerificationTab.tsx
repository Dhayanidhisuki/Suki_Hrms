/**
 * Document Verification tab — checklist of the documents that apply to a
 * candidate, upload, verify / reject / ask for re-upload (BRD §4.12, masters §5).
 *
 * The checklist comes from the Document Type master (department / designation
 * filtered); a mandatory type with nothing uploaded shows as Pending. Every
 * rejection carries a reason that is emailed to the candidate.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, DataTable, FormModal, SearchableSelect, useToast, type Column, type FieldDef } from '@/components/ui';
import { useCandidateIdParam, useCandidateOptions } from './useCandidateOptions';
import FileActions from './FileActions';
import DateInput from '@/components/ui/DateInput';

interface ChecklistRow {
  documentTypeId: number;
  documentName: string;
  documentCode: string;
  category: string;
  mandatory: boolean;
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

interface Gate { ok: boolean; missing: string[]; notVerified: string[] }

const STATUS_STYLE: Record<string, { bg: string; fg: string }> = {
  Verified: { bg: '#dcfce7', fg: '#166534' },
  Uploaded: { bg: '#dbeafe', fg: '#1e40af' },
  'Under Verification': { bg: '#e0e7ff', fg: '#3730a3' },
  Rejected: { bg: '#fee2e2', fg: '#991b1b' },
  'Re-upload Required': { bg: '#fef3c7', fg: '#92400e' },
  Pending: { bg: '#f3f4f6', fg: '#4b5563' },
};

const pill = (status: string) => {
  const c = STATUS_STYLE[status] ?? STATUS_STYLE.Pending;
  return <span className="px-2 py-0.5 text-xs font-medium rounded-full" style={{ backgroundColor: c.bg, color: c.fg }}>{status}</span>;
};

const reasonFields: FieldDef[] = [{ name: 'remarks', label: 'Reason (shown to the candidate)', type: 'textarea', required: true, placeholder: 'e.g. PAN image unclear — please upload a clearer copy' }];
const inputStyle = { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' } as const;

export default function DocVerificationTab() {
  const toast = useToast();
  // Preselected when the pipeline grid hands off with ?candidateId=.
  const preselect = useCandidateIdParam();
  const { options: candidateOptions } = useCandidateOptions(preselect);
  const [selectedCandidate, setSelectedCandidate] = useState(preselect);
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [checklist, setChecklist] = useState<ChecklistRow[]>([]);
  const [gate, setGate] = useState<Gate | null>(null);
  const [loading, setLoading] = useState(false);

  const [uploadDocType, setUploadDocType] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadExpiry, setUploadExpiry] = useState('');
  const [uploadRemarks, setUploadRemarks] = useState('');
  const [uploading, setUploading] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [reasonFor, setReasonFor] = useState<{ doc: DocRow; status: 'Rejected' | 'Re-upload Required' } | null>(null);

  const fetchDocs = useCallback(async () => {
    if (!selectedCandidate) { setDocs([]); setChecklist([]); setGate(null); return; }
    setLoading(true);
    try {
      const res = await fetch(`/api/recruitment/candidates/${selectedCandidate}/documents`);
      const json = await res.json();
      setDocs(json.data ?? []);
      setChecklist(json.checklist ?? []);
      setGate(json.gate ?? null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to fetch');
    } finally {
      setLoading(false);
    }
  }, [selectedCandidate, toast]);

  useEffect(() => { void fetchDocs(); }, [fetchDocs]);

  const picked = checklist.find((c) => String(c.documentTypeId) === uploadDocType);
  const docTypeOptions = checklist.map((d) => ({ label: `${d.documentName}${d.mandatory ? ' *' : ''}`, value: d.documentTypeId }));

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
      setUploadDocType(''); setUploadFile(null); setUploadExpiry(''); setUploadRemarks('');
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

  const requestDocs = async () => {
    setRequesting(true);
    try {
      const res = await fetch(`/api/recruitment/candidates/${selectedCandidate}/documents/request`, { method: 'POST' });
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

  const btn = (label: string, bg: string, fg: string, onClick: () => void) => (
    <button key={label} onClick={onClick} className="text-xs font-medium px-2 py-1 rounded" style={{ backgroundColor: bg, color: fg }}>{label}</button>
  );

  return (
    <div className="space-y-4">
      <div className="max-w-md">
        <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text-primary)' }}>Select Candidate</label>
        <SearchableSelect value={selectedCandidate} options={candidateOptions} onChange={(v) => setSelectedCandidate(String(v))} placeholder="Search candidate..." />
      </div>

      {selectedCandidate && (
        <>
          {gate && (
            <div className="card flex flex-wrap items-start justify-between gap-3 p-4 text-sm" style={{ color: 'var(--text-primary)' }}>
              <div>
                <p className="font-semibold">{gate.ok ? 'All mandatory documents are verified' : 'Mandatory documents incomplete'}</p>
                {gate.missing.length > 0 && <p className="text-xs" style={{ color: 'var(--color-danger-text)' }}>Not uploaded: {gate.missing.join(', ')}</p>}
                {gate.notVerified.length > 0 && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Awaiting verification: {gate.notVerified.join(', ')}</p>}
              </div>
              {!gate.ok && (
                <Button type="button" onClick={() => void requestDocs()} loading={requesting}>Request documents by email</Button>
              )}
            </div>
          )}

          <div className="card p-5 space-y-3">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Document checklist</h3>
            <DataTable columns={checklistCols} data={checklist.map((c) => ({ ...c, id: c.documentTypeId }))} loading={loading} emptyMessage="No document types apply to this candidate." />
          </div>

          <div className="card p-5 space-y-3">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Upload Document</h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
              <div>
                <label className="text-xs" style={{ color: 'var(--text-muted)' }}>Document Type *</label>
                <SearchableSelect value={uploadDocType} options={docTypeOptions} onChange={(v) => setUploadDocType(String(v))} placeholder="Select type" />
              </div>
              <div>
                <label className="text-xs" style={{ color: 'var(--text-muted)' }}>File *</label>
                <input type="file" className="w-full text-sm" onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)} />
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
          </div>

          <DataTable
            columns={columns}
            data={docs}
            loading={loading}
            emptyMessage="No documents uploaded yet."
            renderRowActions={(row) => (
              <div className="flex flex-wrap gap-1">
                {row.status === 'Uploaded' && btn('Start review', '#e0e7ff', '#3730a3', () => void setStatus(row.id, 'Under Verification').catch((e) => toast.error(e.message)))}
                {row.status !== 'Verified' && row.storagePath && btn('Verify', '#dcfce7', '#166534', () => void setStatus(row.id, 'Verified').catch((e) => toast.error(e.message)))}
                {row.status !== 'Rejected' && btn('Reject', '#fee2e2', '#991b1b', () => setReasonFor({ doc: row, status: 'Rejected' }))}
                {row.status !== 'Re-upload Required' && btn('Re-upload', '#fef3c7', '#92400e', () => setReasonFor({ doc: row, status: 'Re-upload Required' }))}
              </div>
            )}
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
