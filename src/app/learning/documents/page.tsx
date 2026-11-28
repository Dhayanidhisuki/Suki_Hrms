'use client';

/**
 * Training Documents (BRD §38) — upload + browse the document library.
 * Materials, attendance sheets, invoices, policies linked to schedules /
 * programs / employees.
 */

import { useState, useEffect, useRef } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { saveError, Alert, Button, DataTable, ConfirmDialog, FilePreviewModal, InfoTip, KPICard, KPIGrid, PageHeader, PreviewButton, SearchableSelect, SectionCard } from '@/components/ui';
import type { Column } from '@/components/ui';
import { exportCsv } from '@/lib/exportCsv';
import { exportXlsx, xlsxBlob } from '@/lib/exportXlsx';
import { printTable } from '@/lib/printTable';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';

interface Doc {
  id: number;
  title: string;
  docType: string;
  fileSize: number | null;
  trainingScheduleId: number | null;
  trainingProgramId: number | null;
  employeeId: number | null;
  remarks: string | null;
  accessRoles: string | null;
  createdAt: string;
}

const DOC_TYPES = ['MATERIAL', 'ATTENDANCE_SHEET', 'CERTIFICATE', 'INVOICE', 'PO', 'POLICY', 'OTHER'];

// Type + search already go to the API; Month slices the loaded list.
const DOC_FILTERS: FilterDef<Doc>[] = [
  { key: 'month', label: 'Months', get: (r) => monthKey(r.createdAt), format: formatMonthKey, sort: 'desc' },
];

export default function DocumentsPage() {
  const [rows, setRows] = useState<Doc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [docType, setDocType] = usePersistedState('docType', '');
  const [search, setSearch] = usePersistedState('search', '');
  const [refresh, setRefresh] = useState(0);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [previewDoc, setPreviewDoc] = useState<Doc | null>(null);
  const [uploading, setUploading] = useState(false);
  const f = useTableFilters(rows, DOC_FILTERS, { showReset: false });
  const fileRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const [uploadType, setUploadType] = useState('MATERIAL');
  const schedRef = useRef<HTMLInputElement>(null);
  const progRef = useRef<HTMLInputElement>(null);
  const rolesRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (docType) params.set('docType', docType);
        if (search) params.set('search', search);
        const res = await fetch(`/api/training-documents?${params}`);
        if (!res.ok) throw new Error('Failed to load');
        const json = await res.json();
        if (mounted) setRows(json.data);
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err.message : 'Failed');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => { mounted = false; };
  }, [docType, search, refresh]);

  const upload = async () => {
    const file = fileRef.current?.files?.[0];
    if (!file || !titleRef.current?.value.trim()) {
      setError('Title and file are required');
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('title', titleRef.current.value.trim());
      fd.append('docType', uploadType);
      if (schedRef.current?.value) fd.append('trainingScheduleId', schedRef.current.value);
      if (progRef.current?.value) fd.append('trainingProgramId', progRef.current.value);
      if (rolesRef.current?.value.trim()) fd.append('accessRoles', rolesRef.current.value.trim());
      const res = await fetch('/api/training-documents', { method: 'POST', body: fd });
      if (!res.ok) throw saveError(await res.json().catch(() => null), 'Upload failed');
      if (fileRef.current) fileRef.current.value = '';
      if (titleRef.current) titleRef.current.value = '';
      if (rolesRef.current) rolesRef.current.value = '';
      setRefresh((n) => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/training-documents/${id}`, { method: 'DELETE' });
    if (!res.ok) { setError((await res.json()).error ?? 'Delete failed'); return; }
    setRefresh((n) => n + 1);
  };

  const columns: Column<Doc>[] = [
    { key: 'title', label: 'Title', sortable: true },
    { key: 'docType', label: 'Type' },
    { key: 'fileSize', label: 'Size', render: (r) => (r.fileSize ? `${Math.round(r.fileSize / 1024)} KB` : '—') },
    { key: 'trainingScheduleId', label: 'Schedule', render: (r) => r.trainingScheduleId ?? '—' },
    { key: 'trainingProgramId', label: 'Program', render: (r) => r.trainingProgramId ?? '—' },
    { key: 'accessRoles', label: 'Access', render: (r) => (r.accessRoles ? `Roles: ${r.accessRoles}` : 'All') },
    { key: 'createdAt', label: 'Uploaded', render: (r) => r.createdAt?.slice(0, 10) },
    {
      key: 'actions', label: 'File',
      render: (r) => (
        <span className="inline-flex items-center gap-3">
          <button type="button" onClick={() => setPreviewDoc(r)} className="text-xs font-medium hover:underline" style={{ color: 'var(--primary)' }}>
            Preview
          </button>
          <a href={`/api/training-documents/${r.id}?download=1`} className="text-xs font-medium hover:underline" style={{ color: 'var(--primary)' }}>
            Download
          </a>
        </span>
      ),
    },
  ];

  const exportRows = () => rows.map((r) => ({ Title: r.title, Type: r.docType, Schedule: r.trainingScheduleId ?? '', Program: r.trainingProgramId ?? '', Uploaded: r.createdAt?.slice(0, 10) }));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Learning"
        title="Training Documents"
        description="Upload and browse the training document library — materials, attendance sheets, certificates and policies. Upload a file below; it then shows in the list for everyone allowed to see it."
        actions={
          <>
            <PreviewButton
              source={async () => xlsxBlob(exportRows(), 'Documents')} disabled={!rows.length}
              title="Training Documents"
              fileName="training-documents.xlsx"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => exportCsv('training-documents.csv', exportRows())}
            >
              Export CSV
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => exportXlsx('training-documents.xlsx', exportRows(), 'Documents')}
            >
              Export Excel
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => printTable('Training Documents', [
                { label: 'Title', value: (r: { title: string }) => r.title },
                { label: 'Type', value: (r: { docType: string }) => r.docType },
                { label: 'Schedule', value: (r: { trainingScheduleId: number | null }) => r.trainingScheduleId },
                { label: 'Program', value: (r: { trainingProgramId: number | null }) => r.trainingProgramId },
                { label: 'Uploaded', value: (r: { createdAt: string }) => r.createdAt?.slice(0, 10) },
              ], rows)}
              title="Print or save as PDF via the browser print dialog"
            >
              Print / PDF
            </Button>
          </>
        }
      />

      <KPIGrid columns={3}>
        <KPICard label="Documents" value={rows.length} tone="info" />
        <KPICard label="Materials" value={rows.filter((r) => r.docType === 'MATERIAL').length} tone="info" />
        <KPICard label="Certificates" value={rows.filter((r) => r.docType === 'CERTIFICATE').length} tone="success" />
      </KPIGrid>

      {/* Upload bar */}
      <SectionCard
        title={<>Upload a document<InfoTip label="How to fill the upload form" text="Title and file are required. Type picks the folder it is listed under, e.g. Attendance Sheet for a signed sheet from the shop floor. Schedule ID and Program ID link the file to one session or program; leave them empty for a general file. Restrict to roles takes role names separated by commas, e.g. HR Manager,Supervisor; only those roles and learning admins can then open it. Leave it empty so everyone can." /></>}
        description="Attach a file and optionally link it to a schedule, program or role set."
      >
        <div className="flex flex-wrap items-end gap-3">
          <input ref={titleRef} placeholder="Title *" className="form-control w-56" />
          <div className="w-44">
            <SearchableSelect
              value={uploadType}
              options={DOC_TYPES.map((t) => ({ value: t, label: t.replace('_', ' ') }))}
              onChange={(v) => { if (v !== '') setUploadType(String(v)); }}
              placeholder="Type"
            />
          </div>
          <input ref={schedRef} placeholder="Schedule ID" type="number" step="any" className="form-control w-28" />
          <input ref={progRef} placeholder="Program ID" type="number" step="any" className="form-control w-28" />
          <input ref={rolesRef} placeholder="Restrict to roles (CSV, blank = all)" title="e.g. HR Manager,Employee — only these roles can view/download" className="form-control w-56" />
          <input ref={fileRef} type="file" accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.csv,.txt,.jpg,.jpeg,.png,.webp,.mp4,.mov,.webm,.zip" className="text-sm" style={{ color: 'var(--text-muted)' }} />
          <Button variant="primary" onClick={upload} loading={uploading}>
            {uploading ? 'Uploading…' : 'Upload'}
          </Button>
        </div>
      </SectionCard>

      {error && <Alert tone="danger">{error}</Alert>}

      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        loading={loading}
        onDelete={(r) => setDeleteId(r.id)}
        emptyMessage="No documents uploaded yet."
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search title…"
        filters={
          <>
            <div className="w-48">
              <SearchableSelect
                value={docType}
                options={DOC_TYPES.map((t) => ({ value: t, label: t.replace('_', ' ') }))}
                onChange={(v) => setDocType(String(v))}
                placeholder="All Types"
              />
            </div>
            {f.controls}
            {(docType !== '' || search !== '' || f.activeCount > 0) && (
              <ResetFiltersButton count={[(docType !== ''), (search !== '')].filter(Boolean).length + f.activeCount} onClick={() => { setDocType(''); setSearch(''); f.reset(); }} />
            )}
          </>
        }
      />

      <ConfirmDialog
        title="Delete Document"
        message="Remove this document from the library?"
        isOpen={deleteId !== null}
        onConfirm={() => { if (deleteId) void handleDelete(deleteId); setDeleteId(null); }}
        onClose={() => setDeleteId(null)}
      />

      {previewDoc && (
        <FilePreviewModal
          open
          onClose={() => setPreviewDoc(null)}
          title={previewDoc.title}
          source={`/api/training-documents/${previewDoc.id}?download=1`}
          fileName={previewDoc.title}
        />
      )}
    </div>
  );
}
