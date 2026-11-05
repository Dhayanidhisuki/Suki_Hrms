'use client';

/**
 * The Documents tab of ESS My Profile: what HR needs from the employee and
 * where each stands, with one-click upload on each row, the employee's own
 * files, and a pointer to the full Documents page (HR-issued letters,
 * payslips, withdraw and filters).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Button, PreviewButton, SectionCard, Spinner, StatusBadge, useToast, type BadgeTone } from '@/components/ui';
import { downloadFile } from '@/lib/downloadUrl';
import {
  REQUIRED_STATE_LABEL,
  REQUIRED_STATE_TONE,
  essStatusLabel,
  isIssuedByHr,
  requiredDocumentStates,
  visibleEssDocuments,
  type RequiredDocState,
} from '@/lib/essDocuments';
import DateInput from '@/components/ui/DateInput';

interface DocType {
  code: string;
  name: string;
  category: string;
  mandatoryFlag: boolean;
  expiryRequired: boolean;
  allowedFileTypes: string;
  maxFileSizeMb: number;
  uploadMode?: string;
}

interface DocRow {
  id: number;
  documentTypeCode: string;
  documentTypeName: string;
  uploadMode?: string;
  originalFileName: string;
  fileSizeBytes: number;
  expiryDate: string | null;
  verificationStatus: string;
  rejectionReasonCode: string | null;
  uploadedAt: string;
}

const STATUS_TONE: Record<string, BadgeTone> = {
  Uploaded: 'warning', UnderVerification: 'info', Verified: 'success', Rejected: 'danger',
  ReuploadRequired: 'danger', Expired: 'danger', Superseded: 'neutral', Withdrawn: 'neutral', Revoked: 'neutral',
};

const fileSize = (b: number) => (b < 1024 ? `${b} B` : `${(b / 1024).toFixed(0)} KB`);
const fmtDate = (s: string) => new Date(s).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

export default function ProfileDocumentsPanel() {
  const toast = useToast();
  const [employeeId, setEmployeeId] = useState<number | null>(null);
  const [types, setTypes] = useState<DocType[]>([]);
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [expiry, setExpiry] = useState<Record<string, string>>({});
  const [showOptional, setShowOptional] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const pendingCode = useRef<string>('');

  const load = useCallback(async () => {
    try {
      const me = await fetch('/api/workforce/me');
      const meJson = await me.json().catch(() => ({}));
      if (!me.ok || !meJson.employeeId) throw new Error(meJson.error ?? 'This login has no linked employee record');
      setEmployeeId(meJson.employeeId);
      const [typesRes, docsRes] = await Promise.all([
        fetch('/api/workforce/my-document-types'),
        fetch(`/api/platform/document?ownerEntityType=EMPLOYEE&ownerEntityId=${meJson.employeeId}&includeSuperseded=1`),
      ]);
      if (typesRes.ok) setTypes((await typesRes.json()).data ?? []);
      if (docsRes.ok) setDocs(visibleEssDocuments(((await docsRes.json()).data ?? []) as DocRow[]));
      else toast.error('Failed to load your documents');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load your documents');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { void load(); }, [load]);

  const required = useMemo(() => requiredDocumentStates(types, docs), [types, docs]);
  const doneCount = required.filter((r) => r.state === 'done').length;
  const pct = required.length ? Math.round((doneCount / required.length) * 100) : 100;
  const optional = useMemo(
    () => types.filter((t) => !t.mandatoryFlag && t.uploadMode !== 'HR_ONLY'),
    [types],
  );
  const mine = docs.filter((d) => !isIssuedByHr(d));
  const issuedCount = docs.filter((d) => isIssuedByHr(d)).length;

  const choose = (code: string) => {
    const t = types.find((x) => x.code === code);
    if (t?.expiryRequired && !expiry[code]) {
      toast.error(`Enter the expiry date for ${t.name} first.`);
      return;
    }
    pendingCode.current = code;
    if (fileRef.current) {
      // Only offer the file kinds this document type allows.
      fileRef.current.accept = t ? t.allowedFileTypes.split(',').map((x) => `.${x.trim()}`).join(',') : '';
      fileRef.current.click();
    }
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const code = pendingCode.current;
    e.target.value = '';
    if (!file || !code || !employeeId) return;
    setBusyCode(code);
    try {
      const form = new FormData();
      form.set('file', file);
      form.set('documentTypeCode', code);
      form.set('ownerEntityType', 'EMPLOYEE');
      form.set('ownerEntityId', String(employeeId));
      if (expiry[code]) form.set('expiryDate', expiry[code]);
      const res = await fetch('/api/platform/document', { method: 'POST', body: form });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Upload failed');
      const saved = await res.json().catch(() => null);
      toast.success(saved?.verificationStatus === 'Verified' ? 'Document uploaded and saved to your record.' : 'Document uploaded. HR will verify it.');
      setExpiry((x) => ({ ...x, [code]: '' }));
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setBusyCode(null);
    }
  };

  if (loading) {
    return (
      <SectionCard title="Documents">
        <div className="flex items-center gap-2 text-sm" style={{ color: 'var(--text-muted)' }}><Spinner /> Loading your documents…</div>
      </SectionCard>
    );
  }

  const row = (t: DocType, state?: RequiredDocState) => (
    <li key={t.code} className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{t.name}</p>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          {t.allowedFileTypes.toUpperCase()} · max {t.maxFileSizeMb}MB
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {state && <StatusBadge tone={REQUIRED_STATE_TONE[state]}>{REQUIRED_STATE_LABEL[state]}</StatusBadge>}
        {t.expiryRequired && state !== 'done' && state !== 'review' && (
          <DateInput
            aria-label={`Expiry date for ${t.name}`}
            value={expiry[t.code] ?? ''}
            onChange={(e) => setExpiry((x) => ({ ...x, [t.code]: e.target.value }))}
            className="rounded-lg border px-2 py-1 text-xs"
            style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
          />
        )}
        {state !== 'done' && state !== 'review' && (
          <Button size="sm" variant="primary" disabled={busyCode === t.code} onClick={() => choose(t.code)}>
            {busyCode === t.code ? 'Uploading…' : state === 'action' ? 'Upload again' : 'Upload'}
          </Button>
        )}
      </div>
    </li>
  );

  return (
    <div className="space-y-4">
      <input ref={fileRef} type="file" className="hidden" onChange={onFile} />

      <SectionCard
        title="Documents HR needs from you"
        description={required.length === 0 ? 'HR has not asked for any documents.' : `${doneCount} of ${required.length} verified`}
      >
        {required.length > 0 && (
          <>
            <div
              className="mb-2 h-2 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: 'var(--bg-hover)' }}
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Required documents verified"
            >
              <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: 'var(--primary)' }} />
            </div>
            <ul className="divide-y" style={{ borderColor: 'var(--border-main)' }}>
              {required.map(({ type, state }) => row(type, state))}
            </ul>
          </>
        )}
      </SectionCard>

      {optional.length > 0 && (
        <SectionCard
          title="Other documents you can add"
          description="Optional certificates and proofs. They are filed against your employee record."
          actions={<Button size="sm" variant="secondary" onClick={() => setShowOptional((s) => !s)}>{showOptional ? 'Hide' : `Show ${optional.length}`}</Button>}
        >
          {showOptional && <ul className="divide-y" style={{ borderColor: 'var(--border-main)' }}>{optional.map((t) => row(t))}</ul>}
        </SectionCard>
      )}

      <SectionCard
        title="My uploads"
        description={issuedCount > 0 ? `${issuedCount} letters and payslips issued by HR are on the full Documents page.` : undefined}
        actions={<Link href="/ess/documents"><Button size="sm" variant="secondary">Open full Documents page</Button></Link>}
      >
        {mine.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>You have not uploaded any documents yet.</p>
        ) : (
          <ul className="divide-y" style={{ borderColor: 'var(--border-main)' }}>
            {mine.slice(0, 8).map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{d.documentTypeName}</p>
                  <p className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                    {d.originalFileName} · {fileSize(d.fileSizeBytes)} · {fmtDate(d.uploadedAt)}
                    {d.expiryDate ? ` · expires ${fmtDate(d.expiryDate)}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge tone={STATUS_TONE[d.verificationStatus] ?? 'neutral'}>{essStatusLabel(d.verificationStatus)}</StatusBadge>
                  {d.rejectionReasonCode && <span className="text-xs" style={{ color: 'var(--color-danger)' }}>({d.rejectionReasonCode})</span>}
                  <PreviewButton
                    source={`/api/platform/document/${d.id}/download`}
                    title={`${d.documentTypeName} — ${d.originalFileName}`}
                    fileName={d.originalFileName}
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => downloadFile(`/api/platform/document/${d.id}/download`, d.originalFileName).catch((err) => toast.error(err instanceof Error ? err.message : 'Download failed'))}
                  >
                    Download
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}
