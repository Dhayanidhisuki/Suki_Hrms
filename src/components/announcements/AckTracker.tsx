'use client';

/**
 * Acknowledgement tracker for one announcement (2026-12-12): X of Y agreed,
 * who agreed (when, language, desktop / mobile / in person, listened in full,
 * PDF), who has not, Send reminder, Excel export, and "Record in person" for
 * an employee without a login or phone — with who explained it and a witness.
 */

import { useCallback, useEffect, useState } from 'react';
import { BellRing, CheckCircle2, Download, Headphones, UserCheck } from 'lucide-react';
import {
  Button,
  Checkbox,
  ExportExcelButton,
  OverlayModal,
  SearchableSelect,
  StatusBadge,
  Tabs,
  useConfirm,
  useToast,
} from '@/components/ui';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';

interface AckRow {
  id: number;
  employeeId: number;
  employeeCode: string;
  oldEmployeeCode?: string | null;
  name: string;
  acknowledgedAt: string;
  language: string;
  listenedInFull: boolean;
  listenSource: string | null;
  channel: string;
  secondsSpent: number | null;
  assistedByName: string | null;
  witnessName: string | null;
}
interface Person { employeeId: number; employeeCode: string; oldEmployeeCode?: string | null; name: string; readAt?: string }
interface Detail {
  acknowledgements: AckRow[];
  notAcknowledged: Person[];
  reads: Person[];
  notRead: Person[];
}

export interface TrackerAnnouncement {
  id: number;
  title: string;
  ackMode?: string;
  ackDueAt?: string | null;
  audienceSize: number;
  status: string;
}

const LANG: Record<string, string> = { en: 'English', ta: 'Tamil', hi: 'Hindi' };
const CHANNEL: Record<string, string> = { DESKTOP: 'Desktop', MOBILE: 'Mobile', ASSISTED: 'In person' };

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const day = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const howHeard = (r: AckRow) => (r.listenedInFull ? (r.listenSource === 'VOICE_NOTE' ? 'Voice note' : r.listenSource === 'TTS' ? 'Read aloud' : 'Yes') : 'No');

export function AckTracker({ item, onClose, onChanged }: { item: TrackerAnnouncement | null; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const { confirm } = useConfirm();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [tab, setTab] = useState<'done' | 'pending' | 'reads'>('pending');
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState<{ employeeId: string; language: string; listened: boolean; assistedByName: string; witnessName: string; remarks: string } | null>(null);

  const load = useCallback(async (id: number) => {
    try {
      const res = await fetch(`/api/platform/announcement/${id}`);
      if (!res.ok) throw new Error('Could not load the acknowledgements');
      const json = await res.json();
      setDetail({ acknowledgements: json.acknowledgements ?? [], notAcknowledged: json.notAcknowledged ?? [], reads: json.reads ?? [], notRead: json.notRead ?? [] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not load the acknowledgements');
      onClose();
    }
  }, [toast, onClose]);

  useEffect(() => {
    if (!item) return;
    let live = true;
    void (async () => { if (live) await load(item.id); })();
    return () => { live = false; };
  }, [item, load]);

  const close = () => { setDetail(null); setRecording(null); setTab('pending'); onClose(); };

  const done = detail?.acknowledgements ?? [];
  const pending = detail?.notAcknowledged ?? [];
  const total = done.length + pending.length;
  const pct = total ? Math.round((done.length / total) * 100) : 0;
  const listened = done.filter((r) => r.listenedInFull).length;
  const overdue = !!item?.ackDueAt && new Date(item.ackDueAt) < new Date() && pending.length > 0;

  const remind = async () => {
    if (!item) return;
    if (!(await confirm({
      title: 'Send a reminder?',
      message: `The ${pending.length} employee(s) who have not acknowledged "${item.title}" get a reminder notification. Employees without a login are skipped — record theirs in person.`,
      confirmLabel: 'Send reminder',
    }))) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/platform/announcement/${item.id}/remind`, { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not send the reminder');
      toast.success(`Reminder sent to ${json.reminded} employee(s)${json.withoutLogin ? ` · ${json.withoutLogin} without a login` : ''}.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not send the reminder');
    } finally {
      setBusy(false);
    }
  };

  const saveRecord = async () => {
    if (!item || !recording) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/platform/announcement/${item.id}/acknowledge-for`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeId: Number(recording.employeeId),
          language: recording.language,
          listenedInFull: recording.listened,
          assistedByName: recording.assistedByName,
          witnessName: recording.witnessName,
          remarks: recording.remarks,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not record it');
      toast.success('Acknowledgement recorded.');
      setRecording(null);
      await load(item.id);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not record it');
    } finally {
      setBusy(false);
    }
  };

  const exportSource = () => {
    const headers = [EMP_ID_LABEL, 'Employee', 'Status', 'Acknowledged on', 'Language', 'Given from', 'Listened in full', 'Time spent (s)', 'Explained by', 'Witness'];
    const rows = [
      ...done.map((r) => [empId(r), r.name, 'Acknowledged', when(r.acknowledgedAt), LANG[r.language] ?? r.language, CHANNEL[r.channel] ?? r.channel, howHeard(r), r.secondsSpent ?? '', r.assistedByName ?? '', r.witnessName ?? '']),
      ...pending.map((p) => [empId(p), p.name, 'Pending', '', '', '', '', '', '', '']),
    ];
    return [headers, rows] as const;
  };

  return (
    <OverlayModal
      open={item !== null}
      title={`Acknowledgements — ${item?.title ?? ''}`}
      subtitle={detail ? `${done.length} of ${total} acknowledged${item?.ackDueAt ? ` · due ${day(item.ackDueAt)}` : ''}` : undefined}
      onClose={close}
      size="xl"
      headerAction={detail && item ? (
        <ExportExcelButton
          source={exportSource}
          title={`Acknowledgements — ${item.title}`}
          fileName={`acknowledgements-${item.id}`}
          variant="secondary"
          size="sm"
        />
      ) : undefined}
    >
      {!detail ? (
        <div className="py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</div>
      ) : (
        <div className="space-y-4">
          {/* Summary */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Acknowledged" value={`${done.length} / ${total}`} hint={`${pct}%`} tone="success" />
            <Stat label="Pending" value={String(pending.length)} hint={overdue ? 'Past the due date' : item?.ackDueAt ? `Due ${day(item.ackDueAt)}` : 'No due date'} tone={overdue ? 'danger' : 'warning'} />
            <Stat label="Listened in full" value={String(listened)} hint={done.length ? `${Math.round((listened / done.length) * 100)}% of agreed` : '—'} tone="info" />
            <Stat label="Recorded in person" value={String(done.filter((r) => r.channel === 'ASSISTED').length)} hint="With a witness" tone="neutral" />
          </div>
          <div className="h-2 overflow-hidden rounded-full" style={{ background: 'var(--border-light)' }}>
            <div className="h-full rounded-full" style={{ width: `${pct}%`, background: 'var(--color-success)' }} />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Tabs
              tabs={[
                { key: 'pending', label: 'Pending', count: pending.length },
                { key: 'done', label: 'Acknowledged', count: done.length },
                { key: 'reads', label: 'Read receipts', count: detail.reads.length },
              ]}
              active={tab}
              onChange={setTab}
              variant="segmented"
            />
            {item?.status === 'PUBLISHED' && pending.length > 0 && (
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" leftIcon={<UserCheck size={14} />} disabled={busy} onClick={() => setRecording({ employeeId: '', language: 'en', listened: false, assistedByName: '', witnessName: '', remarks: '' })}>
                  Record in person
                </Button>
                <Button size="sm" variant="primary" leftIcon={<BellRing size={14} />} disabled={busy} onClick={() => void remind()}>
                  Send reminder
                </Button>
              </div>
            )}
          </div>

          {recording && (
            <div className="space-y-3 rounded-xl border p-4" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-subtle)' }}>
              <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Record an acknowledgement given in person</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Employee
                  <SearchableSelect
                    value={recording.employeeId}
                    placeholder="Choose from those pending…"
                    options={pending.map((p) => ({ value: String(p.employeeId), label: `${empId(p)} — ${p.name}` }))}
                    onChange={(v) => setRecording({ ...recording, employeeId: String(v) })}
                  />
                </label>
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Explained in
                  <SearchableSelect
                    value={recording.language}
                    options={Object.entries(LANG).map(([value, label]) => ({ value, label }))}
                    onChange={(v) => v !== '' && setRecording({ ...recording, language: String(v) })}
                  />
                </label>
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Explained by
                  <input className="form-control mt-1" value={recording.assistedByName} maxLength={150} placeholder="Supervisor / HR name" onChange={(e) => setRecording({ ...recording, assistedByName: e.target.value })} />
                </label>
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Witness (optional)
                  <input className="form-control mt-1" value={recording.witnessName} maxLength={150} placeholder="Witness name" onChange={(e) => setRecording({ ...recording, witnessName: e.target.value })} />
                </label>
              </div>
              <input className="form-control" value={recording.remarks} maxLength={500} placeholder="Remarks (optional), e.g. read out at the shift meeting" onChange={(e) => setRecording({ ...recording, remarks: e.target.value })} />
              <Checkbox checked={recording.listened} onChange={(v) => setRecording({ ...recording, listened: v })} label="The whole announcement was read out to the employee" />
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="secondary" onClick={() => setRecording(null)}>Cancel</Button>
                <Button size="sm" variant="primary" loading={busy} disabled={!recording.employeeId || !recording.assistedByName.trim()} onClick={() => void saveRecord()}>
                  Save acknowledgement
                </Button>
              </div>
            </div>
          )}

          {tab === 'pending' && (
            <PeopleTable
              empty="Everyone has acknowledged this."
              rows={pending.map((p) => [empId(p), p.name, detail.reads.some((r) => r.employeeId === p.employeeId) ? 'Read, not agreed' : 'Not opened'])}
              headers={[EMP_ID_LABEL, 'Employee', 'Status']}
            />
          )}

          {tab === 'done' && (
            <div className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--border-main)' }}>
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="text-left text-xs" style={{ color: 'var(--text-muted)', background: 'var(--bg-subtle)' }}>
                    {[EMP_ID_LABEL, 'Employee', 'Acknowledged on', 'Language', 'Given from', 'Listened', ''].map((h) => <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {done.length === 0 && (
                    <tr><td colSpan={7} className="px-3 py-6 text-center" style={{ color: 'var(--text-muted)' }}>No one yet.</td></tr>
                  )}
                  {done.map((r) => (
                    <tr key={r.id} className="border-t" style={{ borderColor: 'var(--border-light)' }}>
                      <td className="px-3 py-2 tabular-nums">{empId(r)}</td>
                      <td className="px-3 py-2 font-medium">{r.name}</td>
                      <td className="px-3 py-2">{when(r.acknowledgedAt)}</td>
                      <td className="px-3 py-2">{LANG[r.language] ?? r.language}</td>
                      <td className="px-3 py-2">
                        {r.channel === 'ASSISTED'
                          ? <span title={[r.assistedByName && `Explained by ${r.assistedByName}`, r.witnessName && `Witness ${r.witnessName}`].filter(Boolean).join(' · ')}><StatusBadge tone="info">In person</StatusBadge></span>
                          : CHANNEL[r.channel] ?? r.channel}
                      </td>
                      <td className="px-3 py-2">
                        {r.listenedInFull
                          ? <span className="inline-flex items-center gap-1" style={{ color: 'var(--color-success-text)' }}><Headphones size={13} /> {howHeard(r)}</span>
                          : <span style={{ color: 'var(--text-muted)' }}>No</span>}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <a href={`/api/platform/announcement-acknowledgements/${r.id}/pdf`} className="inline-flex items-center gap-1 text-xs font-semibold" style={{ color: 'var(--primary)' }}>
                          <Download size={13} /> PDF
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'reads' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <PeopleTable empty="No one yet." headers={[EMP_ID_LABEL, 'Read']} rows={detail.reads.map((p) => [empId(p), p.name])} />
              <PeopleTable empty="Everyone has read this." headers={[EMP_ID_LABEL, 'Not yet read']} rows={detail.notRead.map((p) => [empId(p), p.name])} />
            </div>
          )}
        </div>
      )}
    </OverlayModal>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint: string; tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral' }) {
  const fg = tone === 'neutral' ? 'var(--text-primary)' : `var(--color-${tone}-text)`;
  return (
    <div className="rounded-xl border px-3 py-2.5" style={{ borderColor: 'var(--border-main)' }}>
      <p className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>{label}</p>
      <p className="mt-0.5 text-xl font-bold tabular-nums" style={{ color: fg }}>
        {tone === 'success' && <CheckCircle2 size={16} className="mr-1 inline -translate-y-0.5" />}{value}
      </p>
      <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{hint}</p>
    </div>
  );
}

function PeopleTable({ headers, rows, empty }: { headers: string[]; rows: string[][]; empty: string }) {
  return (
    <div className="max-h-80 overflow-y-auto rounded-xl border" style={{ borderColor: 'var(--border-main)' }}>
      <table className="w-full text-sm">
        <thead className="sticky top-0" style={{ background: 'var(--bg-subtle)' }}>
          <tr className="text-left text-xs" style={{ color: 'var(--text-muted)' }}>
            {headers.map((h, i) => <th key={i} className="px-3 py-2 font-semibold">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={headers.length} className="px-3 py-6 text-center" style={{ color: 'var(--text-muted)' }}>{empty}</td></tr>}
          {rows.map((r, i) => (
            <tr key={i} className="border-t" style={{ borderColor: 'var(--border-light)' }}>
              {r.map((c, j) => <td key={j} className={`px-3 py-2 ${j === 0 ? 'tabular-nums' : ''}`}>{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
