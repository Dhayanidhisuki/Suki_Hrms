/**
 * "Used in mails": which mail triggers attach this document. Letters attach
 * the person's latest issued copy; a payslip is made for the payroll run the
 * mail is about. If the document can't be found, the mail either waits
 * (Don't send) or goes without it (Send anyway).
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Spinner, useToast } from '@/components/ui';
import { Toggle } from './shared';

type Trigger = { code: string; name: string; group: string; person: string; attached: boolean; onFailure: 'BLOCK' | 'SEND' };

export default function MailUsageTab({ docType, label, onSaved }: { docType: string; label: string; onSaved?: () => void }) {
  const toast = useToast();
  const [triggers, setTriggers] = useState<Trigger[] | null>(null);
  const [saved, setSaved] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/masters/document-templates/${docType}/mail`);
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return setError(j.error ?? 'Could not load the mail list');
    setTriggers(j.triggers);
    setSaved(JSON.stringify(j.triggers));
    setError(null);
  }, [docType]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = triggers ?? [];
    // Attached first, then by name.
    return [...list]
      .filter((t) => !q || t.name.toLowerCase().includes(q) || t.code.toLowerCase().includes(q))
      .sort((a, b) => Number(b.attached) - Number(a.attached) || a.name.localeCompare(b.name));
  }, [triggers, filter]);

  const set = (code: string, patch: Partial<Trigger>) => setTriggers((ts) => (ts ?? []).map((t) => (t.code === code ? { ...t, ...patch } : t)));
  const dirty = triggers != null && JSON.stringify(triggers) !== saved;

  const save = async () => {
    if (!triggers) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/masters/document-templates/${docType}/mail`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ attach: triggers.filter((t) => t.attached).map((t) => ({ code: t.code, onFailure: t.onFailure })) }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(j.error ?? 'Could not save');
      toast.success('Saved — these mails now attach the document');
      await load();
      onSaved?.();
    } finally {
      setSaving(false);
    }
  };

  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!triggers) return <div className="flex h-40 items-center justify-center"><Spinner /></div>;
  if (!triggers.length) return <Alert tone="info">{label} isn’t sent by mail. Payslips attach to payroll notifications; letters to recruitment and employee mails.</Alert>;

  return (
    <div className="space-y-3">
      <p className="text-xs" style={{ color: 'var(--text-secondary, var(--text-primary))' }}>
        Switch on the mails that should carry the <span className="font-medium">{label.toLowerCase()}</span> as a PDF. Letters attach the copy last issued to that person;
        issue the letter before the mail goes out.
      </p>
      <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter mails…" className="w-full rounded-lg border px-3 py-2 text-sm outline-none" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-card)', color: 'var(--text-primary)' }} />
      <div className="divide-y rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
        {shown.map((t) => (
          <div key={t.code} className="flex flex-wrap items-center gap-3 px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
            <Toggle on={t.attached} onChange={(v) => set(t.code, { attached: v })} />
            <div className="min-w-0 flex-1">
              <div className="text-sm" style={{ color: 'var(--text-primary)' }}>{t.name}</div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{t.group} · to: {t.person} · {t.code}</div>
            </div>
            {t.attached && (
              <select
                value={t.onFailure}
                onChange={(e) => set(t.code, { onFailure: e.target.value === 'SEND' ? 'SEND' : 'BLOCK' })}
                className="rounded-lg border px-2 py-1 text-xs" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-card)', color: 'var(--text-primary)' }}
                title="When the document can't be found"
              >
                <option value="BLOCK">If missing: don’t send</option>
                <option value="SEND">If missing: send without it</option>
              </select>
            )}
          </div>
        ))}
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" disabled={!dirty || saving} onClick={() => setTriggers(JSON.parse(saved))}>Undo</Button>
        <Button variant="primary" disabled={!dirty || saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save'}</Button>
      </div>
    </div>
  );
}
