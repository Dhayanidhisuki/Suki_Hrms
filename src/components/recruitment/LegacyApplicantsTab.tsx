/**
 * Applicant List tab — the pre-pipeline applicant register (RecruitmentApplicant)
 * with resume upload and a manual stage. Kept as the last Applicants tab for
 * records entered here before the Candidate pipeline went live; the pipeline
 * tabs are where new applicants are registered and carried forward.
 */

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import Link from 'next/link';
import { Eye, Download, Upload, X } from 'lucide-react';
import { Button, DataTable, FormModal, OverlayModal, StatusBadge, StatusFilterTabs, useToast, type BadgeTone, type Column, type FieldDef } from '@/components/ui';
import { downloadUrl } from '@/lib/downloadUrl';
import { useStatusTabs } from '@/hooks/useStatusTabs';

type Applicant = {
  id: number;
  applicationNo: string;
  firstName: string;
  lastName: string;
  mobile: string;
  email: string;
  status: string;
  applicantDate: string;
  resumePath: string | null;
  resumeFileName: string | null;
};

const RESUME_ACCEPT = '.pdf,.doc,.docx';
const RESUME_MAX_BYTES = 10 * 1024 * 1024;

/** Upload (none yet) or View/Download/Remove (one on file) — same per-row control for both the list and the create flow. */
function ResumeCell({ applicant, onChanged }: { applicant: Applicant; onChanged: () => void }) {
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState(false);
  const url = `/api/recruitment/applicants/${applicant.id}/resume`;
  const ext = applicant.resumePath?.split('.').pop()?.toLowerCase();
  const isPreviewable = ext === 'pdf';

  const handleFile = async (file: File) => {
    if (file.size > RESUME_MAX_BYTES) {
      toast.error('File too large — max 10 MB.');
      return;
    }
    setBusy(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch(url, { method: 'POST', body: formData });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Upload failed');
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleRemove = async () => {
    setBusy(true);
    try {
      const res = await fetch(url, { method: 'DELETE' });
      if (!res.ok) throw new Error('Remove failed');
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Remove failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center gap-2">
      {applicant.resumePath ? (
        <>
          <button
            type="button"
            title={`View ${applicant.resumeFileName ?? 'resume'}`}
            onClick={() => setViewing(true)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--primary)' }}
          >
            <Eye size={15} />
          </button>
          <button
            type="button"
            title={`Download ${applicant.resumeFileName ?? 'resume'}`}
            onClick={() => downloadUrl(`${url}?download=1`)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Download size={15} />
          </button>
          <button
            type="button"
            title="Remove resume"
            onClick={handleRemove}
            disabled={busy}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50"
            style={{ color: 'var(--color-danger)' }}
          >
            <X size={15} />
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50"
          style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
        >
          <Upload size={13} />
          {busy ? 'Uploading…' : 'Upload'}
        </button>
      )}
      <input
        ref={inputRef}
        type="file"
        accept={RESUME_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFile(file);
        }}
      />

      {viewing && (
        <OverlayModal
          open
          onClose={() => setViewing(false)}
          title={applicant.resumeFileName ?? 'Resume'}
          size="lg"
          footer={
            <Button variant="primary" onClick={() => downloadUrl(`${url}?download=1`)} leftIcon={<Download size={14} />}>
              Download
            </Button>
          }
        >
          {isPreviewable ? (
            <iframe src={url} title={applicant.resumeFileName ?? 'Resume'} className="h-[70vh] w-full rounded-lg border" style={{ borderColor: 'var(--border-main)' }} />
          ) : (
            <div className="flex flex-col items-center gap-2 py-12 text-center" style={{ color: 'var(--text-secondary)' }}>
              <p>Preview isn&apos;t available for {ext ? `.${ext}` : 'this'} files — download it to view.</p>
            </div>
          )}
        </OverlayModal>
      )}
    </div>
  );
}

const PIPELINE = ['REGISTERED', 'SCREENING', 'INTERVIEW', 'DOC_VERIFICATION', 'SELECTED', 'OFFERED', 'JOINED', 'REJECTED'];

const STAGE_TONE: Record<string, BadgeTone> = {
  REGISTERED: 'info',
  SCREENING: 'warning',
  INTERVIEW: 'accent',
  DOC_VERIFICATION: 'warning',
  SELECTED: 'success',
  OFFERED: 'info',
  JOINED: 'success',
  REJECTED: 'danger',
};

const getApplicantStage = (a: Applicant) => a.status;

export default function LegacyApplicantsTab() {
  const [rows, setRows] = useState<Applicant[]>([]);
  // Server-filtered (the list API caps at 200 rows, so filtering locally would hide older stages' rows) — pills carry no counts.
  const tabs = useStatusTabs(rows, getApplicantStage, { statuses: PIPELINE, includeUnknown: false, hideCounts: true });
  // The hook lower-cases its value; the API wants the stage as stored.
  const status = PIPELINE.find((s) => s.toLowerCase() === tabs.value) ?? '';
  const [search, setSearch] = usePersistedState('search', '');
  const [open, setOpen] = useState(false);
  // Held locally — the create POST is JSON (no multipart body), so the
  // resume uploads separately right after the applicant row exists, same
  // endpoint ResumeCell uses for an existing row.
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const resumeInputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (search) params.set('search', search);
    const res = await fetch(`/api/recruitment/applicants?${params}`);
    if (res.ok) setRows((await res.json()).data ?? []);
  }, [status, search]);

  useEffect(() => {
    void load();
  }, [load]);

  const fields: FieldDef[] = [
    { name: 'firstName', label: 'First name', type: 'text', required: true },
    { name: 'lastName', label: 'Last name', type: 'text', required: true },
    { name: 'mobile', label: 'Mobile', type: 'text', required: true },
    { name: 'email', label: 'Email', type: 'text', required: true },
    { name: 'source', label: 'Source / reference', type: 'text' },
  ];

  const columns: Column<Applicant>[] = [
    { key: 'applicationNo', label: 'App no', className: 'font-medium' },
    {
      key: 'name',
      label: 'Name',
      // The dedicated "Open" link column is gone — the name itself is now
      // the way into the applicant detail page.
      render: (r) => (
        <Link href={`/recruitment/applicants/${r.id}`} className="font-medium hover:underline" style={{ color: 'var(--primary)' }}>
          {r.firstName} {r.lastName}
        </Link>
      ),
    },
    { key: 'mobile', label: 'Mobile' },
    { key: 'email', label: 'Email' },
    { key: 'status', label: 'Stage', render: (r) => <StatusBadge tone={STAGE_TONE[r.status] ?? 'neutral'} dot>{r.status}</StatusBadge> },
    { key: 'resume', label: 'Resume', render: (r) => <ResumeCell applicant={r} onChanged={load} /> },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>Applicant List</h2>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Pre-pipeline register with resume upload and a manual stage. New applicants should be registered on the New Applicant tab so they flow into Interviews and Offer &amp; Joining.
          </p>
        </div>
        <Button type="button" variant="primary" onClick={() => setOpen(true)}>
          New applicant
        </Button>
      </div>
      <StatusFilterTabs tabs={tabs} className="mb-0" />
      <DataTable
        variant="card"
        columns={columns}
        data={rows}
        searchValue={search}
        searchPlaceholder="Search name, mobile, app no"
        onSearchChange={setSearch}
        emptyMessage={status ? `No applicants in ${tabs.items.find((i) => i.value === tabs.value)?.label} stage.` : 'No applicants yet.'}
      />
      <FormModal
        isOpen={open}
        title="Register applicant"
        fields={fields}
        dirty={resumeFile !== null}
        onClose={() => {
          setOpen(false);
          setResumeFile(null);
        }}
        onSubmit={async (values) => {
          const res = await fetch('/api/recruitment/applicants', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(values),
          });
          const json = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(json.error ?? 'Create failed');

          // Resume uploads as a second call once the applicant row exists —
          // the create POST above is JSON, it can't carry a file. A failure
          // here doesn't undo the just-created applicant; it's surfaced as a
          // toast so the resume can be added from the list's Upload button.
          if (resumeFile) {
            const formData = new FormData();
            formData.append('file', resumeFile);
            const uploadRes = await fetch(`/api/recruitment/applicants/${json.id}/resume`, { method: 'POST', body: formData });
            if (!uploadRes.ok) {
              const uploadJson = await uploadRes.json().catch(() => ({}));
              toast.error(uploadJson.error ?? 'Applicant registered, but the resume upload failed — try again from the list.');
            }
          }

          setOpen(false);
          setResumeFile(null);
          await load();
        }}
      >
        <div>
          <label className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Resume</label>
          <div className="mt-1.5 flex items-center gap-2">
            {resumeFile ? (
              <span
                className="flex flex-1 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
              >
                <span className="truncate">{resumeFile.name}</span>
                <button
                  type="button"
                  onClick={() => {
                    setResumeFile(null);
                    if (resumeInputRef.current) resumeInputRef.current.value = '';
                  }}
                  className="shrink-0 hover:opacity-70"
                  style={{ color: 'var(--color-danger)' }}
                >
                  <X size={14} />
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => resumeInputRef.current?.click()}
                className="flex items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
              >
                <Upload size={14} />
                Choose file
              </button>
            )}
          </div>
          <span className="form-hint mt-1">PDF, DOC or DOCX, max 10 MB. Optional — can be added later from the list.</span>
          <input
            ref={resumeInputRef}
            type="file"
            accept={RESUME_ACCEPT}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (file.size > RESUME_MAX_BYTES) {
                toast.error('File too large — max 10 MB.');
                e.target.value = '';
                return;
              }
              setResumeFile(file);
            }}
          />
        </div>
      </FormModal>
    </div>
  );
}
