'use client';

/**
 * Workforce › Attendance › Attendance Mail
 *
 * HR sets when the automatic attendance mails go out — no backend constant,
 * no cron to edit. Three mails:
 *   - Employee daily: each employee's punch in / out, worked, OT payable, LOM;
 *   - HR / Admin summary: present / absent / mispunch / leave counts and lists;
 *   - Weekly report: employees, HR / admin and (optionally) each manager's team.
 * The scheduler (src/lib/attendanceMail/scheduler.ts) reads this every minute.
 * Preview renders today's real figures; Send test mails a sample to one address.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, Eye, Mail, Send, Users, UserRound } from 'lucide-react';
import {
  Alert, Button, Checkbox, InlineSelect, MultiSelect, OverlayModal, PageHeader, SectionCard, StatusBadge, useToast,
} from '@/components/ui';
/**
 * Plain time box (type or pick). The shared clock-dial TimeSelect opens a
 * popup that the next card paints over (each .card is its own stacking
 * layer), hiding its OK button — so the time could never be confirmed here.
 */
function TimeInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <div>
      <input
        type="time"
        step={60}
        className="form-control h-9 w-full text-sm tabular-nums"
        value={value}
        onChange={(e) => { if (/^\d{2}:\d{2}$/.test(e.target.value)) onChange(e.target.value); }}
        aria-label={label}
      />
      {/^\d{2}:\d{2}$/.test(value) && (
        <span className="mt-0.5 block text-[11px]" style={{ color: 'var(--text-muted)' }}>{fmt12(value)} IST</span>
      )}
    </div>
  );
}

type Kind = 'EMP_DAILY' | 'HR_DAILY' | 'WEEKLY';

interface Schedule {
  employeeDailyEnabled: boolean;
  employeeDailyTime: string;
  employeeDailyFor: 'TODAY' | 'YESTERDAY';
  employeeDailyDays: string;
  skipNonWorkingDays: boolean;
  hrDailyEnabled: boolean;
  hrDailyTime: string;
  hrDailyFor: 'TODAY' | 'YESTERDAY';
  hrDailyDays: string;
  hrRoleIds: string | null;
  hrExtraEmails: string | null;
  hrAttachExcel: boolean;
  weeklyEnabled: boolean;
  weekStartDay: 0 | 1;
  weeklySendDay: number;
  weeklyTime: string;
  weeklyToEmployees: boolean;
  weeklyToHr: boolean;
  weeklyToManagers: boolean;
}
interface Role { id: number; name: string; users: number; reachable: number; missingOfficeEmail: string[] }
interface Log {
  id: number; kind: Kind; runKey: string; reportFrom: string; reportTo: string; status: string;
  sentCount: number; failedCount: number; noEmailCount: number; error: string | null; isTest: boolean; startedAt: string;
}
interface Preview { from: string; to: string; mails: { subject: string; html: string; hasAttachment: boolean }[] }

const WEEKDAYS = [
  { n: 1, short: 'Mon', long: 'Monday' }, { n: 2, short: 'Tue', long: 'Tuesday' }, { n: 3, short: 'Wed', long: 'Wednesday' },
  { n: 4, short: 'Thu', long: 'Thursday' }, { n: 5, short: 'Fri', long: 'Friday' }, { n: 6, short: 'Sat', long: 'Saturday' },
  { n: 0, short: 'Sun', long: 'Sunday' },
];
const KIND_LABEL: Record<Kind, string> = { EMP_DAILY: 'Employee daily', HR_DAILY: 'HR / Admin summary', WEEKLY: 'Weekly report' };
const FOR_OPTIONS = [{ value: 'TODAY', label: 'Today' }, { value: 'YESTERDAY', label: 'Yesterday' }] as const;

const daySet = (s: string) => new Set(s.split(',').map((x) => x.trim()).filter(Boolean).map(Number));
const fmt12 = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};
const fmtDateTime = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });

function Label({ children }: { children: React.ReactNode }) {
  return <div className="mb-1 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{children}</div>;
}

function DayPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const set = daySet(value);
  const toggle = (n: number) => {
    const next = new Set(set);
    if (next.has(n)) next.delete(n); else next.add(n);
    onChange([...next].sort().join(','));
  };
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Days">
      {WEEKDAYS.map((d) => {
        const on = set.has(d.n);
        return (
          <button
            key={d.n}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(d.n)}
            className="rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors"
            style={on
              ? { background: 'var(--primary)', borderColor: 'var(--primary)', color: '#fff' }
              : { background: 'var(--bg-card)', borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
          >
            {d.short}
          </button>
        );
      })}
    </div>
  );
}

function OnOff({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors"
      style={{ background: on ? 'var(--primary)' : 'var(--text-muted)' }}
    >
      <span className="inline-block h-5 w-5 rounded-full bg-white shadow transition-transform" style={{ transform: on ? 'translateX(22px)' : 'translateX(2px)' }} />
    </button>
  );
}

export default function AttendanceMailPage() {
  const toast = useToast();
  const [s, setS] = useState<Schedule | null>(null);
  const [saved, setSaved] = useState<string>('');
  const [roles, setRoles] = useState<Role[]>([]);
  const [logs, setLogs] = useState<Log[]>([]);
  const [mailConfigured, setMailConfigured] = useState(true);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [officeEmail, setOfficeEmail] = useState<{ activeEmployees: number; withOfficeEmail: number } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testTo, setTestTo] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ kind: Kind; data: Preview; tab: number } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/workforce/attendance/mail-schedule');
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { setLoadError(json.error ?? 'Could not load the schedule'); return; }
    setS(json.schedule);
    setSaved(JSON.stringify(json.schedule));
    setRoles(json.roles ?? []);
    setLogs(json.logs ?? []);
    setMailConfigured(json.mailConfigured !== false);
    setNeedsMigration(json.needsMigration === true);
    setOfficeEmail(json.officeEmail ?? null);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const dirty = useMemo(() => !!s && JSON.stringify(s) !== saved, [s, saved]);
  const set = <K extends keyof Schedule>(k: K, v: Schedule[K]) => setS((prev) => (prev ? { ...prev, [k]: v } : prev));

  const roleIds = useMemo(() => (s?.hrRoleIds ?? '').split(',').map((x) => x.trim()).filter(Boolean), [s?.hrRoleIds]);
  const chosenRoles = useMemo(() => roles.filter((r) => roleIds.includes(String(r.id))), [roles, roleIds]);
  const hrRecipientCount = useMemo(() => {
    const fromRoles = chosenRoles.reduce((a, r) => a + r.reachable, 0);
    const extra = (s?.hrExtraEmails ?? '').split(/[,;\s]+/).filter(Boolean).length;
    return fromRoles + extra;
  }, [chosenRoles, s?.hrExtraEmails]);
  const hrMissing = useMemo(() => [...new Set(chosenRoles.flatMap((r) => r.missingOfficeEmail))], [chosenRoles]);

  const save = async () => {
    if (!s) return;
    if (s.employeeDailyEnabled && !s.employeeDailyDays) { toast.error('Pick at least one day for the employee mail'); return; }
    if (s.hrDailyEnabled && !s.hrDailyDays) { toast.error('Pick at least one day for the HR summary'); return; }
    if ((s.hrDailyEnabled || (s.weeklyEnabled && s.weeklyToHr)) && hrRecipientCount === 0) {
      toast.error('Choose a role or add an email for the HR / Admin summary');
      return;
    }
    setSaving(true);
    const body = Object.fromEntries(Object.entries(s).filter(([k]) => !['id', 'companyId', 'updatedByUserId', 'createdAt', 'updatedAt'].includes(k)));
    const res = await fetch('/api/workforce/attendance/mail-schedule', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) { toast.error(json.error ?? 'Could not save'); return; }
    toast.success('Schedule saved');
    await load();
  };

  const openPreview = async (kind: Kind) => {
    setBusy(`preview-${kind}`);
    const res = await fetch('/api/workforce/attendance/mail-schedule/preview', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind }),
    });
    const json = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) { toast.error(json.error ?? 'Could not build the preview'); return; }
    if (!json.mails?.length) { toast.error('Nothing to preview — no employees or recipients yet'); return; }
    setPreview({ kind, data: json, tab: 0 });
  };

  const sendTest = async (kind: Kind) => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testTo.trim())) { toast.error('Enter the address to send the test to'); return; }
    if (dirty) toast.info('Test uses the saved schedule — save first to test your changes');
    setBusy(`test-${kind}`);
    const res = await fetch('/api/workforce/attendance/mail-schedule/test', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, to: testTo.trim() }),
    });
    const json = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) { toast.error(json.error ?? 'Test failed'); return; }
    toast.success(`Test sent to ${testTo.trim()}`);
    void load();
  };

  if (loadError) {
    return (
      <div className="space-y-4">
        <PageHeader eyebrow="Workforce" title="Attendance Mail" />
        <Alert tone="danger">{loadError}</Alert>
      </div>
    );
  }
  if (!s) {
    return (
      <div className="space-y-4">
        <PageHeader eyebrow="Workforce" title="Attendance Mail" />
        <div className="h-64 animate-pulse rounded-xl" style={{ background: 'var(--bg-subtle)' }} />
      </div>
    );
  }

  const cardFooter = (kind: Kind) => (
    <div className="mt-4 flex flex-wrap gap-2 border-t pt-3" style={{ borderColor: 'var(--border-main)' }}>
      <Button variant="secondary" size="sm" leftIcon={<Eye size={14} />} loading={busy === `preview-${kind}`} onClick={() => openPreview(kind)}>Preview</Button>
      <Button variant="ghost" size="sm" leftIcon={<Send size={14} />} loading={busy === `test-${kind}`} onClick={() => sendTest(kind)}>Send test</Button>
    </div>
  );

  const statusTone = (l: Log) => (l.status === 'SENT' ? 'success' : l.status === 'PARTIAL' ? 'warning' : l.status === 'FAILED' ? 'danger' : 'neutral');

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Workforce"
        title="Attendance Mail"
        description="Choose when the automatic attendance mails go out. Times are Indian time; a change applies from the next minute."
        actions={
          <Button variant="primary" loading={saving} disabled={!dirty || needsMigration} onClick={save}>
            {dirty ? 'Save schedule' : 'Saved'}
          </Button>
        }
      />

      {needsMigration && (
        <Alert tone="warning">
          This database hasn&apos;t had the attendance-mail update yet, so the schedule can&apos;t be saved and no mails go out.
          Preview still works. Ask IT to apply migration 20261111200000_attendance_mail.
        </Alert>
      )}

      {!mailConfigured && (
        <Alert tone="warning">
          No mail server is set up yet, so nothing will actually be delivered. Set it up in Admin → Email Configuration.
        </Alert>
      )}

      <div className="flex flex-wrap items-end gap-3 rounded-xl border p-3" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-card)' }}>
        <div className="min-w-[240px] flex-1">
          <Label>Send test mails to</Label>
          <input
            type="email"
            className="form-control h-9 w-full text-sm"
            placeholder="you@company.com"
            value={testTo}
            onChange={(e) => setTestTo(e.target.value)}
            aria-label="Address for test mails"
          />
        </div>
        <p className="max-w-md text-xs" style={{ color: 'var(--text-muted)' }}>
          Preview and Send test use today&apos;s real attendance. A test goes only to this address — employees and HR get nothing.
        </p>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        {/* Employee daily */}
        <SectionCard
          title={<span className="inline-flex items-center gap-2"><UserRound size={16} /> Employee daily mail</span>}
          description="Each employee's own day: punch in, punch out, worked, OT payable and LOM, with the month so far."
          actions={<OnOff on={s.employeeDailyEnabled} onChange={(v) => set('employeeDailyEnabled', v)} label="Employee daily mail on" />}
        >
          <div className={`space-y-3 ${s.employeeDailyEnabled ? '' : 'opacity-60'}`}>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Send at</Label><TimeInput value={s.employeeDailyTime} onChange={(v) => set('employeeDailyTime', v)} label="Employee mail send time" /></div>
              <div>
                <Label>Report for</Label>
                <InlineSelect fullWidth value={s.employeeDailyFor} options={FOR_OPTIONS} onChange={(v) => set('employeeDailyFor', v)} ariaLabel="Employee mail reports" />
              </div>
            </div>
            <div><Label>Send on</Label><DayPicker value={s.employeeDailyDays} onChange={(v) => set('employeeDailyDays', v)} /></div>
            <Checkbox checked={s.skipNonWorkingDays} onChange={(v) => set('skipNonWorkingDays', v)} label="Skip employees on weekly off or a holiday" />
            {officeEmail && (
              <p className="text-xs" style={{ color: officeEmail.withOfficeEmail < officeEmail.activeEmployees ? 'var(--text-secondary)' : 'var(--text-muted)' }}>
                Goes to each employee&apos;s official email, HR and admins included.{' '}
                <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                  {officeEmail.withOfficeEmail} of {officeEmail.activeEmployees}
                </span>{' '}
                employees have one
                {officeEmail.withOfficeEmail < officeEmail.activeEmployees
                  ? ` — the other ${officeEmail.activeEmployees - officeEmail.withOfficeEmail} get no mail until an official email is added to their profile.`
                  : '.'}
              </p>
            )}
            {s.employeeDailyFor === 'TODAY' && toMinutes(s.employeeDailyTime) < 20 * 60 && (
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Sent before most people punch out, the mail will show the out-punch as not done yet. Night shifts are better served by &ldquo;Yesterday&rdquo;.
              </p>
            )}
          </div>
          {cardFooter('EMP_DAILY')}
        </SectionCard>

        {/* HR / Admin summary */}
        <SectionCard
          title={<span className="inline-flex items-center gap-2"><Users size={16} /> HR / Admin summary</span>}
          description="Headcount, present, absent, on leave and mispunch, with the absent, mispunch and leave lists."
          actions={<OnOff on={s.hrDailyEnabled} onChange={(v) => set('hrDailyEnabled', v)} label="HR summary on" />}
        >
          <div className={`space-y-3 ${s.hrDailyEnabled ? '' : 'opacity-60'}`}>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Send at</Label><TimeInput value={s.hrDailyTime} onChange={(v) => set('hrDailyTime', v)} label="HR summary send time" /></div>
              <div>
                <Label>Report for</Label>
                <InlineSelect fullWidth value={s.hrDailyFor} options={FOR_OPTIONS} onChange={(v) => set('hrDailyFor', v)} ariaLabel="HR summary reports" />
              </div>
            </div>
            <div><Label>Send on</Label><DayPicker value={s.hrDailyDays} onChange={(v) => set('hrDailyDays', v)} /></div>
            <div>
              <Label>Send to roles</Label>
              <MultiSelect
                values={roleIds}
                options={roles.map((r) => ({ value: String(r.id), label: `${r.name} (${r.reachable} of ${r.users} with official email)` }))}
                onChange={(v) => set('hrRoleIds', v.join(',') || null)}
                placeholder="Choose roles"
              />
            </div>
            <div>
              <Label>Extra emails</Label>
              <input
                className="form-control h-9 w-full text-sm"
                placeholder="md@company.com, ops@company.com"
                value={s.hrExtraEmails ?? ''}
                onChange={(e) => set('hrExtraEmails', e.target.value || null)}
                aria-label="Extra emails"
              />
            </div>
            <Checkbox checked={s.hrAttachExcel} onChange={(v) => set('hrAttachExcel', v)} label="Attach the full list as Excel" />
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {hrRecipientCount} recipient{hrRecipientCount === 1 ? '' : 's'}, at their official email — the whole company&apos;s figures, on top of their own daily mail.
              Absent = no punch and no approved leave on a working day; employees whose shift hasn&apos;t started yet aren&apos;t counted.
            </p>
            {hrMissing.length > 0 && (
              <Alert tone="warning">
                No official email, so they won&apos;t get the summary: {hrMissing.slice(0, 6).join(', ')}
                {hrMissing.length > 6 ? ` and ${hrMissing.length - 6} more` : ''}. Add it on their employee profile.
              </Alert>
            )}
          </div>
          {cardFooter('HR_DAILY')}
        </SectionCard>

        {/* Weekly */}
        <SectionCard
          title={<span className="inline-flex items-center gap-2"><CalendarClock size={16} /> Weekly report</span>}
          description="The week day by day for each employee, and a summary with trends, follow-ups and departments."
          actions={<OnOff on={s.weeklyEnabled} onChange={(v) => set('weeklyEnabled', v)} label="Weekly report on" />}
        >
          <div className={`space-y-3 ${s.weeklyEnabled ? '' : 'opacity-60'}`}>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Week runs</Label>
                <InlineSelect
                  fullWidth
                  value={String(s.weekStartDay)}
                  options={[{ value: '1', label: 'Mon – Sun' }, { value: '0', label: 'Sun – Sat' }]}
                  onChange={(v) => set('weekStartDay', Number(v) as 0 | 1)}
                  ariaLabel="Week runs"
                />
              </div>
              <div>
                <Label>Send on</Label>
                <InlineSelect
                  fullWidth
                  value={String(s.weeklySendDay)}
                  options={WEEKDAYS.map((d) => ({ value: String(d.n), label: d.long }))}
                  onChange={(v) => set('weeklySendDay', Number(v))}
                  ariaLabel="Weekly send day"
                />
              </div>
            </div>
            <div><Label>Send at</Label><TimeInput value={s.weeklyTime} onChange={(v) => set('weeklyTime', v)} label="Weekly report send time" /></div>
            <div className="flex flex-col items-start gap-2">
              <Label>Send to</Label>
              <Checkbox checked={s.weeklyToEmployees} onChange={(v) => set('weeklyToEmployees', v)} label="Each employee (their own week)" />
              <Checkbox checked={s.weeklyToHr} onChange={(v) => set('weeklyToHr', v)} label="HR / Admin (same recipients as the summary)" />
              <Checkbox checked={s.weeklyToManagers} onChange={(v) => set('weeklyToManagers', v)} label="Reporting managers (their team only)" />
            </div>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {s.weeklySendDay === s.weekStartDay
                ? `Sent ${WEEKDAYS.find((d) => d.n === s.weeklySendDay)?.long} ${fmt12(s.weeklyTime)} for the week that just ended.`
                : `Sent ${WEEKDAYS.find((d) => d.n === s.weeklySendDay)?.long} ${fmt12(s.weeklyTime)} for the week so far; later days show as not yet.`}
            </p>
          </div>
          {cardFooter('WEEKLY')}
        </SectionCard>
      </div>

      <SectionCard title={<span className="inline-flex items-center gap-2"><Mail size={16} /> Recent sends</span>} count={logs.length} flush>
        {logs.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
            Nothing sent yet. Mails appear here once a scheduled time passes or you send a test.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide" style={{ color: 'var(--text-muted)', background: 'var(--bg-subtle)' }}>
                  <th className="px-4 py-2 font-medium">When</th>
                  <th className="px-4 py-2 font-medium">Mail</th>
                  <th className="px-4 py-2 font-medium">Covers</th>
                  <th className="px-4 py-2 font-medium">Sent</th>
                  <th className="px-4 py-2 font-medium">No email</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id} className="border-t" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                    <td className="whitespace-nowrap px-4 py-2">{fmtDateTime(l.startedAt)}</td>
                    <td className="px-4 py-2">
                      {KIND_LABEL[l.kind] ?? l.kind}
                      {l.isTest && <StatusBadge tone="neutral" size="xs" className="ml-2">Test</StatusBadge>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2" style={{ color: 'var(--text-secondary)' }}>
                      {l.reportFrom.slice(0, 10) === l.reportTo.slice(0, 10) ? fmtDay(l.reportFrom) : `${fmtDay(l.reportFrom)} – ${fmtDay(l.reportTo)}`}
                    </td>
                    <td className="px-4 py-2">{l.sentCount}{l.failedCount ? <span style={{ color: 'var(--text-muted)' }}> · {l.failedCount} failed</span> : null}</td>
                    <td className="px-4 py-2" style={{ color: l.noEmailCount ? 'var(--text-primary)' : 'var(--text-muted)' }}>{l.noEmailCount}</td>
                    <td className="px-4 py-2">
                      <StatusBadge tone={statusTone(l)} size="xs" title={l.error ?? undefined}>
                        {l.status === 'SENT' ? 'Sent' : l.status === 'PARTIAL' ? 'Partly sent' : l.status === 'FAILED' ? 'Failed' : 'Sending'}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {dirty && (
        <div
          className="fixed bottom-4 left-4 right-4 z-40 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 shadow-lg md:left-auto md:max-w-xl"
          style={{ borderColor: 'var(--primary)', background: 'var(--bg-card)' }}
          role="status"
        >
          <span className="text-sm" style={{ color: 'var(--text-primary)' }}>
            You have unsaved changes — mails follow the saved schedule only.
          </span>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => setS(JSON.parse(saved))}>Discard</Button>
            <Button variant="primary" size="sm" loading={saving} disabled={needsMigration} onClick={save}>Save schedule</Button>
          </div>
        </div>
      )}

      <OverlayModal
        open={!!preview}
        onClose={() => setPreview(null)}
        title={preview ? `Preview — ${KIND_LABEL[preview.kind]}` : ''}
        subtitle={preview ? (preview.data.from === preview.data.to ? fmtDay(preview.data.from) : `${fmtDay(preview.data.from)} – ${fmtDay(preview.data.to)}`) : undefined}
        size="xl"
      >
        {preview && (
          <div className="space-y-3">
            {preview.data.mails.length > 1 && (
              <div className="flex gap-2">
                {preview.data.mails.map((m, i) => (
                  <Button key={i} size="sm" variant={preview.tab === i ? 'primary' : 'secondary'} onClick={() => setPreview({ ...preview, tab: i })}>
                    {i === 0 && preview.kind === 'WEEKLY' ? 'Employee mail' : 'HR / Admin summary'}
                  </Button>
                ))}
              </div>
            )}
            <div className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              <span className="font-medium" style={{ color: 'var(--text-primary)' }}>Subject:</span> {preview.data.mails[preview.tab].subject}
              {preview.data.mails[preview.tab].hasAttachment && <StatusBadge tone="info" size="xs" className="ml-2">+ Excel attachment</StatusBadge>}
            </div>
            <iframe
              title="Mail preview"
              srcDoc={preview.data.mails[preview.tab].html}
              sandbox=""
              className="h-[65vh] w-full rounded-lg border bg-white"
              style={{ borderColor: 'var(--border-main)' }}
            />
          </div>
        )}
      </OverlayModal>
    </div>
  );
}

function toMinutes(t: string) {
  const [h, m] = t.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}
