'use client';

/**
 * Workforce › Face Enrollment › Fingerprint (workforce.face.manage)
 *
 * Fingerprints employees set up from the mobile app (src/lib/fingerprintEnrollment.ts).
 * The fingerprint stays on the phone, so HR checks the setup itself: is this the
 * employee's own phone, set up by them?
 *  - To check: in use already; confirm, or reject (stops working, employee sets up again).
 *  - Requests: asking to change it (new phone). Allow once (7 days) or decline.
 *  - Enrolled: every fingerprint in use. Allow a change, or remove.
 */

import { useCallback, useEffect, useState } from 'react';
import { Check, X, Trash2, Unlock, Lock, Smartphone } from 'lucide-react';
import { Button, EmptyState, MasterSearchInput, SectionCard, Spinner, StatusBadge, Tabs, useConfirm, useToast } from '@/components/ui';
import { UPDATE_ALLOW_DAYS } from '@/lib/faceScoring';

type View = 'check' | 'requests' | 'enrolled';

interface Row {
  id: number; employeeId: number; code: string; name: string; department: string | null; designation: string | null;
  hasFace: boolean; origin: string; deviceName: string | null; platform: string | null;
  since: string; hrChecked: boolean; isUpdate: boolean;
  allowedUntil: string | null;
  request: { at: string; note: string | null } | null;
}

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const PLATFORM_LABEL: Record<string, string> = { android: 'Android', ios: 'iPhone' };
const phone = (r: Row) => [r.deviceName, r.platform ? PLATFORM_LABEL[r.platform] ?? r.platform : null].filter(Boolean).join(' · ') || 'Phone';

const EMPTY: Record<View, { title: string; description: string }> = {
  check: { title: 'Nothing to check', description: 'Fingerprints employees set up from the mobile app appear here for a quick look.' },
  requests: { title: 'No requests', description: 'Employees who ask to change their fingerprint (for example, a new phone) appear here.' },
  enrolled: { title: 'No fingerprints yet', description: 'Employees set up fingerprint from the mobile app, next to their face photos.' },
};

export default function FingerprintEnrollmentPanel() {
  const toast = useToast();
  const { confirm, prompt } = useConfirm();
  const [view, setView] = useState<View>('check');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [counts, setCounts] = useState<Record<View, number>>({ check: 0, requests: 0, enrolled: 0 });
  const [busy, setBusy] = useState<number | null>(null);

  const load = useCallback(async (v: View, s: string) => {
    const res = await fetch(`/api/workforce/fingerprint-enrollment?view=${v}&search=${encodeURIComponent(s)}`);
    const json = await res.json().catch(() => ({ data: [] }));
    setRows(res.ok ? json.data ?? [] : []);
    if (json.counts) setCounts(json.counts);
  }, []);
  const reload = () => void load(view, search);

  useEffect(() => {
    const t = setTimeout(() => void load(view, search), search ? 300 : 0);
    return () => clearTimeout(t);
  }, [view, search, load]);

  const decide = async (r: Row, action: 'confirm' | 'reject') => {
    let note: string | null = null;
    if (action === 'reject') {
      note = await prompt({ title: `Reject ${r.name}'s fingerprint`, message: 'It stops working at once and the employee sets it up again. Tell them what to fix — they see this note.', placeholder: "e.g. Set up on someone else's phone", confirmLabel: 'Reject', required: true, multiline: true });
      if (note == null) return;
    }
    setBusy(r.id);
    try {
      const res = await fetch(`/api/workforce/fingerprint-enrollment/${r.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, note }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(json.error ?? 'Could not save'); return; }
      toast.success(action === 'confirm' ? 'Marked as checked.' : 'Fingerprint rejected.');
      reload();
    } finally {
      setBusy(null);
    }
  };

  const setAllow = async (r: Row, allowUpdate: boolean) => {
    const res = await fetch(`/api/workforce/fingerprint-enrollment/employees/${r.employeeId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ allowUpdate }) });
    if (!res.ok) { toast.error('Could not save'); return; }
    toast.success(allowUpdate ? `${r.name} can change their fingerprint once (open ${UPDATE_ALLOW_DAYS} days).` : r.request ? 'Request declined.' : 'Change taken back.');
    reload();
  };

  const remove = async (r: Row) => {
    const ok = await confirm({
      title: `Remove ${r.name}'s fingerprint?`,
      message: r.hasFace ? 'Fingerprint punches stop working. They punch with their face until they set fingerprint up again.' : 'Fingerprint punches stop working. They have no face photos either, so their punch selfies are compared with the profile photo.',
      confirmLabel: 'Remove fingerprint',
      tone: 'danger',
    });
    if (!ok) return;
    const res = await fetch(`/api/workforce/fingerprint-enrollment/employees/${r.employeeId}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (!res.ok) { toast.error('Could not remove the fingerprint'); return; }
    toast.success('Fingerprint removed.');
    reload();
  };

  const allowButtons = (r: Row) => (r.allowedUntil ? (
    <>
      <StatusBadge tone="success" size="xs"><Unlock className="h-3 w-3" /> Allowed until {day(r.allowedUntil)}</StatusBadge>
      <Button variant="ghost" size="sm" onClick={() => void setAllow(r, false)}><Lock className="mr-1 h-3.5 w-3.5" /> Take back</Button>
    </>
  ) : (
    <Button variant={r.request ? 'primary' : 'secondary'} size="sm" onClick={() => void setAllow(r, true)}><Unlock className="mr-1 h-3.5 w-3.5" /> Allow once</Button>
  ));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs<View>
          tabs={[
            { key: 'check', label: 'To check', count: counts.check },
            { key: 'requests', label: 'Requests', count: counts.requests },
            { key: 'enrolled', label: 'Enrolled', count: counts.enrolled },
          ]}
          active={view}
          onChange={(v) => { setRows(null); setView(v); }}
        />
        <MasterSearchInput value={search} onChange={setSearch} placeholder="Search name or code" widthClass="w-56" />
      </div>

      <SectionCard flush>
        {rows === null ? (
          <div className="flex justify-center p-8"><Spinner /></div>
        ) : rows.length === 0 ? (
          <EmptyState compact title={EMPTY[view].title} description={EMPTY[view].description} />
        ) : (
          <ul className="divide-y divide-[var(--border-main)]">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{r.name} <span className="font-normal text-[var(--text-muted)]">· {r.code}</span></p>
                  <p className="truncate text-xs text-[var(--text-muted)]">{[r.designation, r.department].filter(Boolean).join(' · ') || '—'}</p>
                  <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                    <Smartphone className="h-3 w-3" /> {phone(r)} · set up {day(r.since)}
                  </p>
                  {view === 'requests' && r.request && (
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">Asked {day(r.request.at)}{r.request.note ? ` — “${r.request.note}”` : ''}</p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {!r.hasFace && <StatusBadge tone="neutral" size="xs">No face photos</StatusBadge>}
                  {view === 'check' && (
                    <>
                      <StatusBadge tone={r.isUpdate ? 'info' : 'neutral'} size="xs">{r.isUpdate ? 'Change' : 'First setup'}</StatusBadge>
                      <Button variant="secondary" size="sm" disabled={busy === r.id} onClick={() => void decide(r, 'reject')}><X className="mr-1 h-3.5 w-3.5" /> Reject</Button>
                      <Button size="sm" disabled={busy === r.id} onClick={() => void decide(r, 'confirm')}><Check className="mr-1 h-3.5 w-3.5" /> Looks right</Button>
                    </>
                  )}
                  {view === 'requests' && (
                    <>
                      {allowButtons(r)}
                      {r.request && !r.allowedUntil && (
                        <Button variant="ghost" size="sm" onClick={() => void setAllow(r, false)}><X className="mr-1 h-3.5 w-3.5" /> Decline</Button>
                      )}
                    </>
                  )}
                  {view === 'enrolled' && (
                    <>
                      {!r.hrChecked && <StatusBadge tone="warning" size="xs">To check</StatusBadge>}
                      {allowButtons(r)}
                      <Button variant="ghost" size="sm" onClick={() => void remove(r)} aria-label={`Remove ${r.name}'s fingerprint`}><Trash2 className="h-3.5 w-3.5" /></Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      {view === 'check' && rows && rows.length > 0 && (
        <p className="text-xs text-[var(--text-muted)]">
          These fingerprints are already in use. The fingerprint itself stays on the employee&apos;s phone — confirm if the phone is theirs and they set it up themselves. Reject stops it working at once.
        </p>
      )}
    </div>
  );
}
