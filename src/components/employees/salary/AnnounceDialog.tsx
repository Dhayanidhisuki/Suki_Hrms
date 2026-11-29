'use client';

/**
 * Announce one or many salary revisions to the employees: issue the Increment
 * letter and / or CTC break-up (Masters > Document Templates) and raise the
 * "Salary revised" notification (Masters > Mail Templates), whose mail to the
 * employee carries the issued documents. POST /api/salary-announcements.
 */

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, FileText, Mail, Megaphone, XCircle } from 'lucide-react';
import { Button, OverlayModal } from '@/components/ui';

export type AnnounceTarget = { revisionId: number; label: string };
type Doc = 'INCREMENT_LETTER' | 'CTC_BREAKUP';
type Result = {
  revisionId: number;
  name: string;
  code: string;
  ok: boolean;
  error?: string;
  documents: { type: Doc; referenceNo: string | null; platformDocumentId: number | null }[];
  notification: 'QUEUED' | 'OFF' | 'NOT_ASKED' | 'FAILED';
};

const DOC_LABEL: Record<Doc, string> = { INCREMENT_LETTER: 'Increment letter', CTC_BREAKUP: 'CTC break-up (annexure)' };
const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;

function Option({ on, onToggle, title, children }: { on: boolean; onToggle: () => void; title: ReactNode; children?: ReactNode }) {
  return (
    <label
      className="flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3"
      style={{ borderColor: on ? 'var(--primary)' : 'var(--border-main)', backgroundColor: on ? tint('var(--primary)', 5) : 'var(--bg-card)' }}
    >
      <input type="checkbox" checked={on} onChange={onToggle} className="mt-1 h-4 w-4 accent-[var(--primary)]" />
      <span className="text-sm" style={{ color: 'var(--text-primary)' }}>
        <span className="font-medium">{title}</span>
        {children && <span className="mt-0.5 block text-xs" style={{ color: 'var(--text-secondary)' }}>{children}</span>}
      </span>
    </label>
  );
}

export default function AnnounceDialog({ targets, onClose, onDone }: { targets: AnnounceTarget[]; onClose: () => void; onDone?: (results: Result[]) => void }) {
  const [docs, setDocs] = useState<Doc[]>(['INCREMENT_LETTER', 'CTC_BREAKUP']);
  const [sendNotification, setSendNotification] = useState(true);
  const [notifyManager, setNotifyManager] = useState(false);
  const [mailActive, setMailActive] = useState<boolean | null>(null);
  const [previewDoc, setPreviewDoc] = useState<Doc>('INCREMENT_LETTER');
  // The loaded preview and which revision + document it is for; a different key = still loading.
  const [preview, setPreview] = useState<{ key: string; url: string | null; error: string | null } | null>(null);
  const [sending, setSending] = useState(false);
  const [results, setResults] = useState<Result[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const first = targets[0];
  const many = targets.length > 1;
  const firstId = first?.revisionId ?? null;

  useEffect(() => {
    fetch('/api/salary-announcements?meta=1')
      .then((r) => (r.ok ? r.json() : { mailActive: false }))
      .then((j) => setMailActive(Boolean(j.mailActive)))
      .catch(() => setMailActive(false));
  }, []);

  // Preview the chosen document for the first (or only) employee.
  useEffect(() => {
    if (!firstId) return;
    let url: string | null = null;
    let cancelled = false;
    const key = `${firstId}-${previewDoc}`;
    fetch(`/api/salary-announcements/preview?revisionId=${firstId}&doc=${previewDoc}`)
      .then(async (r) => {
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? 'Preview failed');
        return r.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
        setPreview({ key, url, error: null });
      })
      .catch((e) => !cancelled && setPreview({ key, url: null, error: e instanceof Error ? e.message : 'Preview failed' }));
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [firstId, previewDoc]);

  const current = preview && preview.key === `${firstId}-${previewDoc}` ? preview : null;
  const previewUrl = current?.url ?? null;
  const previewError = current?.error ?? null;

  const toggleDoc = (d: Doc) => setDocs((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]));

  const send = async () => {
    if (!docs.length && !sendNotification) return setError('Choose a document to send or tick "Notify".');
    setSending(true);
    setError(null);
    try {
      const res = await fetch('/api/salary-announcements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revisionIds: targets.map((t) => t.revisionId), documents: docs, sendNotification, notifyManager }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Announce failed');
      setResults(j.results ?? []);
      onDone?.(j.results ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Announce failed');
    } finally {
      setSending(false);
    }
  };

  const okCount = results?.filter((r) => r.ok).length ?? 0;

  return (
    <OverlayModal
      open
      size="7xl"
      onClose={onClose}
      title={results ? 'Announcement sent' : 'Announce salary revision'}
      subtitle={many ? `${targets.length} employees` : first?.label}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <span className="text-xs" style={{ color: error ? 'var(--color-danger)' : 'var(--text-muted)' }}>
            {error ?? 'Each letter gets a reference number and is saved in the employee\'s documents (ESS → My Documents). The Activity log records what was sent.'}
          </span>
          {results ? (
            <Button variant="primary" onClick={onClose}>Done</Button>
          ) : (
            <div className="flex gap-2">
              <Button variant="secondary" onClick={onClose}>Cancel</Button>
              <Button variant="primary" onClick={send} loading={sending} leftIcon={<Megaphone size={15} />}>
                {many ? `Send to ${targets.length} employees` : 'Send to employee'}
              </Button>
            </div>
          )}
        </div>
      }
    >
      {results ? (
        <div className="space-y-3 pb-2">
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            {okCount} of {results.length} announced.
          </p>
          <div className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--border-main)' }}>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
                  <th className="px-3 py-2 text-left font-medium">Employee</th>
                  <th className="px-3 py-2 text-left font-medium">Documents issued</th>
                  <th className="px-3 py-2 text-left font-medium">Notification</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r) => (
                  <tr key={r.revisionId} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                    <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>
                      <span className="inline-flex items-center gap-1.5">
                        {r.ok ? <CheckCircle2 size={15} style={{ color: 'var(--color-success)' }} /> : <XCircle size={15} style={{ color: 'var(--color-danger)' }} />}
                        {r.name || `Revision ${r.revisionId}`} {r.code && <span style={{ color: 'var(--text-muted)' }}>· {r.code}</span>}
                      </span>
                    </td>
                    <td className="px-3 py-2" style={{ color: 'var(--text-secondary)' }}>
                      {r.error ? <span style={{ color: 'var(--color-danger)' }}>{r.error}</span> : r.documents.length ? r.documents.map((d) => (d.type === 'INCREMENT_LETTER' ? `Increment letter ${d.referenceNo ?? ''}` : 'CTC break-up')).join(', ') : '—'}
                    </td>
                    <td className="px-3 py-2" style={{ color: 'var(--text-secondary)' }}>
                      {{ QUEUED: 'Email + ESS notification queued', OFF: '"Salary revised" mail not set up — not sent', NOT_ASKED: 'Not notified', FAILED: 'Notification failed' }[r.notification]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 pb-2 xl:grid-cols-[minmax(0,1fr)_480px]">
          <div className="space-y-4 min-w-0">
            <div>
              <div className="mb-2 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Documents to send (Masters → Document Templates)</div>
              <div className="space-y-2">
                <Option on={docs.includes('INCREMENT_LETTER')} onToggle={() => toggleDoc('INCREMENT_LETTER')} title="Increment letter">
                  Filled from this revision: previous CTC, revised CTC, increase %, effective date — in your Increment letter wording or design.
                </Option>
                <Option on={docs.includes('CTC_BREAKUP')} onToggle={() => toggleDoc('CTC_BREAKUP')} title="CTC break-up (annexure)">
                  Component-wise earnings, deductions, employer contribution and total CTC, per month and per annum.
                </Option>
              </div>
            </div>

            <div>
              <div className="mb-2 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Notify</div>
              <div className="space-y-2">
                <Option on={sendNotification} onToggle={() => setSendNotification((v) => !v)} title={<span className="inline-flex items-center gap-1.5"><Mail size={14} /> Notify the employee</span>}>
                  Email with the documents attached, plus the ESS notification — as set up in Masters → Mail Templates → &quot;Salary revised&quot;.
                </Option>
                {sendNotification && (
                  <Option on={notifyManager} onToggle={() => setNotifyManager((v) => !v)} title="Also inform the reporting manager">
                    The manager gets the same message without the attachments.
                  </Option>
                )}
              </div>
              {sendNotification && mailActive === false && (
                <div className="mt-2 flex gap-2 rounded-lg px-3 py-2.5 text-xs" style={{ backgroundColor: tint('var(--color-warning)', 14), color: 'var(--text-primary)' }}>
                  <AlertTriangle size={14} className="mt-0.5 shrink-0" style={{ color: 'var(--color-warning)' }} />
                  <span>
                    The &quot;Salary revised&quot; mail is not set up yet, so no email or ESS notification will go. The documents are still issued and the employee sees them in ESS → My Documents.{' '}
                    <Link href="/masters/mail-templates" className="font-medium underline" style={{ color: 'var(--primary)' }}>Set it up in Mail Templates</Link>
                    {' '}— use {'{{Salary.EffectiveFrom}}'}, {'{{Salary.AnnualCtc}}'}, {'{{Salary.PreviousAnnualCtc}}'}, {'{{Salary.Increase}}'}, {'{{Salary.IncreasePercent}}'}, {'{{Salary.MonthlyCtc}}'}.
                  </span>
                </div>
              )}
            </div>

            {many && (
              <div className="rounded-lg px-3 py-2.5 text-xs" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
                {targets.length} employees: {targets.slice(0, 6).map((t) => t.label).join(', ')}
                {targets.length > 6 ? ` and ${targets.length - 6} more` : ''}. Each gets their own documents and mail.
              </div>
            )}
          </div>

          <div className="flex min-h-[560px] flex-col rounded-xl border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
            <div className="mb-2 flex items-center gap-2">
              {(['INCREMENT_LETTER', 'CTC_BREAKUP'] as Doc[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setPreviewDoc(d)}
                  className="rounded-full px-3 py-1 text-xs font-medium"
                  style={previewDoc === d ? { backgroundColor: tint('var(--primary)', 14), color: 'var(--primary)' } : { color: 'var(--text-secondary)' }}
                >
                  {DOC_LABEL[d]}
                </button>
              ))}
              <span className="ml-auto inline-flex items-center gap-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                <FileText size={13} /> Preview{many ? ` · ${first?.label}` : ''}
              </span>
            </div>
            {previewError ? (
              <p className="m-auto text-sm" style={{ color: 'var(--color-danger)' }}>{previewError}</p>
            ) : previewUrl ? (
              <iframe src={previewUrl} title="Document preview" className="w-full flex-1 rounded-lg border" style={{ borderColor: 'var(--border-main)', minHeight: 520 }} />
            ) : (
              <p className="m-auto text-sm" style={{ color: 'var(--text-muted)' }}>Loading preview…</p>
            )}
          </div>
        </div>
      )}
    </OverlayModal>
  );
}
