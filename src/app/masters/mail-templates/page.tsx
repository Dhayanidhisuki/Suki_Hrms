'use client';

/**
 * Masters → Communication → Mail Templates.
 *
 * Every mail the system sends, in one place, for the company to edit:
 *   - left:   every mail trigger, grouped by module, with search and
 *             Customised / Default / Off filters;
 *   - middle: the selected mail — Content (subject, heading, message),
 *             Trigger & Recipients, Preview (exactly as it lands), History;
 *   - right:  fields to insert, checks before saving, a test send.
 * "Company Branding" switches to the logo / colours / footer every mail uses.
 *
 * Each mail starts with ready-made wording; the company changes it and saves.
 * Parts the system draws itself (details table, QR, buttons) are [[BLOCK]]s
 * that must stay in the message.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, History, Mail, Monitor, Palette, RotateCcw, Search, Send, Smartphone } from 'lucide-react';
import { Alert, Button, PageHeader, SectionCard, Spinner, StatusBadge, Tabs, useConfirm, useToast } from '@/components/ui';
import MailBrandingPanel from '@/components/masters/MailBrandingPanel';
import MailAttachedDocuments from '@/components/masters/doc-templates/MailAttachedDocuments';

/* ------------------------------------------------------------------ types */

type Summary = {
  code: string; kind: 'system' | 'event'; group: string; name: string; firesWhen: string; recipients: string;
  enabled: boolean; canToggle: boolean; customised: boolean; missingContent: boolean; updatedAt: string | null;
};
type Emp = { id: number; name: string; code: string; email: string | null; designation?: string | null };
type Detail = Summary & {
  subject: string; heading: string; body: string; cc: string; bcc: string; ccAllowed: boolean;
  ccEmployees: Emp[]; bccEmployees: Emp[];
  placeholders: { group: string; keys: string[] }[];
  syntax: 'simple' | 'dotted';
  locked: { key: string; label: string }[];
  cycle: { code: string; name: string; recipients: string }[];
  history: { version: number; at: string; byUserId: number | null; current: boolean; note: string }[];
};
type Stats = { total: number; groups: number; customised: number; defaults: number; off: number; sent24h: number; failed24h: number };
type Draft = { subject: string; heading: string; body: string; cc: string; bcc: string; ccEmployees: Emp[]; bccEmployees: Emp[] };
type Filter = 'all' | 'customised' | 'default' | 'off';
type TabKey = 'content' | 'trigger' | 'preview' | 'history';

const toDraft = (d: Detail): Draft => ({
  subject: d.subject, heading: d.heading, body: d.body, cc: d.cc, bcc: d.bcc, ccEmployees: d.ccEmployees, bccEmployees: d.bccEmployees,
});
/** What the API takes: employees as ids (their official email is read at send time). */
const toPayload = (d: Draft) => ({
  subject: d.subject, heading: d.heading, body: d.body, cc: d.cc, bcc: d.bcc,
  ccEmployeeIds: d.ccEmployees.map((e) => e.id), bccEmployeeIds: d.bccEmployees.map((e) => e.id),
});
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

const inputCls = 'w-full rounded-lg border px-3 py-2 text-sm outline-none transition focus:ring-2';
const inputStyle = { borderColor: 'var(--border-main)', background: 'var(--bg-card)', color: 'var(--text-primary)' } as const;

/* ------------------------------------------------------------------ small pieces */

function Toggle({ on, disabled, onChange, title }: { on: boolean; disabled?: boolean; onChange: (v: boolean) => void; title?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      title={title}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-50"
      style={{ background: on ? 'var(--color-success)' : 'var(--border-strong, #cbd5e1)' }}
    >
      <span className="inline-block h-4 w-4 rounded-full bg-white shadow transition" style={{ transform: `translateX(${on ? 18 : 2}px)` }} />
    </button>
  );
}

/** Pick employees to copy in; each shows the official email the mail will use. */
function EmployeePicker({ value, onChange, label }: { value: Emp[]; onChange: (v: Emp[]) => void; label: string }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Emp[]>([]);
  const [open, setOpen] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // The list loads as soon as the dropdown opens and narrows as you type.
  useEffect(() => {
    if (!open) return;
    const term = q.trim();
    const t = setTimeout(async () => {
      setLoadingList(true);
      const res = await fetch(`/api/masters/mail-templates/employees?q=${encodeURIComponent(term)}`).catch(() => null);
      const j = res && res.ok ? await res.json() : { data: [] };
      setResults(j.data as Emp[]);
      setLoadingList(false);
    }, term ? 250 : 0);
    return () => clearTimeout(t);
  }, [q, open]);

  const shown = results.filter((e) => !value.some((v) => v.id === e.id));

  return (
    <div className="relative">
      <div
        className="flex min-h-[38px] cursor-text flex-wrap items-center gap-1.5 rounded-lg border px-2 py-1.5"
        style={inputStyle}
        onClick={() => { inputRef.current?.focus(); setOpen(true); }}
      >
        {value.map((e) => (
          <span
            key={e.id}
            className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs"
            style={e.email ? { background: '#eef2ff', color: '#4338ca' } : { background: 'var(--color-warning-bg, #fef3c7)', color: '#92400e' }}
            title={e.email ? `Mail goes to ${e.email}` : 'No official email on this employee — they will be skipped'}
          >
            {e.name} <span className="opacity-70">· {e.email ?? 'no official email'}</span>
            <button type="button" aria-label={`Remove ${e.name}`} onClick={() => onChange(value.filter((v) => v.id !== e.id))} className="ml-0.5 opacity-60 hover:opacity-100">×</button>
          </span>
        ))}
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
            if (e.key === 'Backspace' && !q && value.length) onChange(value.slice(0, -1));
          }}
          placeholder={value.length ? 'Add another employee…' : `Select employees to ${label}…`}
          className="min-w-[160px] flex-1 bg-transparent px-1 py-0.5 text-sm outline-none"
          style={{ color: 'var(--text-primary)' }}
        />
        <ChevronDown className={`h-4 w-4 shrink-0 transition ${open ? 'rotate-180' : ''}`} style={{ color: 'var(--text-muted)' }} />
      </div>
      {open && (
        <div className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border shadow-lg" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-card)' }}>
          {loadingList && !shown.length ? (
            <div className="px-3 py-2.5 text-sm" style={{ color: 'var(--text-muted)' }}>Loading employees…</div>
          ) : !shown.length ? (
            <div className="px-3 py-2.5 text-sm" style={{ color: 'var(--text-muted)' }}>{q.trim() ? `No employee matches “${q.trim()}”` : 'No more employees to add'}</div>
          ) : (
            <div className="sticky top-0 border-b px-3 py-1.5 text-[11px]" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>
              {q.trim() ? `Matching “${q.trim()}”` : 'Type to search by name or employee code'}
              {shown.length >= 50 ? ' · showing first 50' : ''}
            </div>
          )}
          {shown.map((e) => (
            <button
              key={e.id}
              type="button"
              onMouseDown={(ev) => ev.preventDefault()}
              onClick={() => { onChange([...value, e]); setQ(''); inputRef.current?.focus(); }}
              className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-[var(--bg-subtle)]"
              style={{ color: 'var(--text-primary)' }}
            >
              <span className="min-w-0">
                <span className="font-medium">{e.name}</span>
                <span className="ml-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>{e.code}{e.designation ? ` · ${e.designation}` : ''}</span>
              </span>
              <span className="shrink-0 text-xs" style={{ color: e.email ? 'var(--text-muted)' : 'var(--color-warning)' }}>{e.email ?? 'no official email'}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: number | string; sub: string; tone?: string }) {
  return (
    <div className="rounded-xl border px-4 py-3" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-card)' }}>
      <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{label}</div>
      <div className="mt-0.5 text-xl font-semibold" style={{ color: tone ?? 'var(--text-primary)' }}>{value}</div>
      <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{sub}</div>
    </div>
  );
}

function Tag({ t }: { t: Summary }) {
  if (t.missingContent) return <StatusBadge tone="warning" size="xs">No wording</StatusBadge>;
  if (!t.enabled) return <StatusBadge tone="danger" size="xs">Off</StatusBadge>;
  return t.customised ? <StatusBadge tone="info" size="xs">Edited</StatusBadge> : <StatusBadge tone="neutral" size="xs">Default</StatusBadge>;
}

/* ------------------------------------------------------------------ page */

export default function MailTemplatesPage() {
  const toast = useToast();
  const { confirm } = useConfirm();

  const [view, setView] = useState<'templates' | 'branding'>('templates');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [list, setList] = useState<Summary[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());

  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [tab, setTab] = useState<TabKey>('content');
  const [saving, setSaving] = useState(false);
  const [saveProblems, setSaveProblems] = useState<string[]>([]);

  const [preview, setPreview] = useState<{ subject: string; html: string; replyTo: string | null } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [testTo, setTestTo] = useState('');
  const [testCopies, setTestCopies] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);

  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const lastField = useRef<'subject' | 'body'>('body');

  const dirty = Boolean(detail && draft && JSON.stringify(toDraft(detail)) !== JSON.stringify(draft));

  /* -------------------------------------------------- loading */

  const loadList = useCallback(async () => {
    const res = await fetch('/api/masters/mail-templates/triggers');
    const j = await res.json();
    if (!res.ok) throw new Error(j.error ?? `Could not load (${res.status})`);
    setList(j.triggers);
    setStats(j.stats);
    return j.triggers as Summary[];
  }, []);

  const loadDetail = useCallback(async (code: string) => {
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/masters/mail-templates/triggers/${code}`);
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? 'Could not open this mail');
      setDetail(j);
      setDraft(toDraft(j));
      setSaveProblems([]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not open this mail');
    } finally {
      setDetailLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    (async () => {
      try {
        const triggers = await loadList();
        const first = triggers[0];
        if (first) {
          setSelected(first.code);
          setOpenGroups(new Set([first.group]));
          await loadDetail(first.code);
        }
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : 'Could not load the mail templates');
      } finally {
        setLoading(false);
      }
    })();
  }, [loadList, loadDetail]);

  // Warn before leaving the page with unsaved wording.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  // Live preview of the draft (debounced).
  useEffect(() => {
    if (!selected || !draft) return;
    const code = selected;
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/masters/mail-templates/triggers/${code}/preview`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(toPayload(draft)),
        });
        const j = await res.json();
        if (!res.ok) { setPreviewError(j.error ?? 'Preview failed'); return; }
        setPreviewError(null);
        setPreview({ subject: j.subject, html: j.html, replyTo: j.replyTo });
      } catch {
        setPreviewError('Preview failed');
      }
    }, 400);
    return () => clearTimeout(t);
  }, [selected, draft]);

  /* -------------------------------------------------- actions */

  const select = async (code: string) => {
    if (code === selected) return;
    if (dirty) {
      const ok = await confirm({ title: 'Discard unsaved changes?', message: 'Your changes to this mail have not been saved.', confirmLabel: 'Discard', tone: 'danger' });
      if (!ok) return;
    }
    const t = list.find((x) => x.code === code);
    if (t) setOpenGroups((g) => new Set(g).add(t.group));
    setSelected(code);
    setPreview(null);
    await loadDetail(code);
  };

  const save = async () => {
    if (!selected || !draft) return;
    setSaving(true);
    setSaveProblems([]);
    try {
      const res = await fetch(`/api/masters/mail-templates/triggers/${selected}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(toPayload(draft)),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSaveProblems(Array.isArray(j.details) ? j.details.map(String) : []);
        toast.error(j.error ?? 'Could not save');
        return;
      }
      toast.success('Saved — this mail now goes out with your wording');
      await Promise.all([loadList(), loadDetail(selected)]);
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    if (!selected) return;
    const ok = await confirm({
      title: 'Go back to the ready-made wording?',
      message: 'Your company’s wording for this mail will be replaced by the original. The mail stays on or off as it is now.',
      confirmLabel: 'Reset', tone: 'danger',
    });
    if (!ok) return;
    const res = await fetch(`/api/masters/mail-templates/triggers/${selected}`, { method: 'DELETE' });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(j.error ?? 'Could not reset');
    toast.success('Back to the ready-made wording');
    await Promise.all([loadList(), loadDetail(selected)]);
  };

  const toggle = async (enabled: boolean) => {
    if (!selected) return;
    if (!enabled) {
      const ok = await confirm({ title: 'Switch this mail off?', message: 'Nobody will receive this mail until it is switched on again.', confirmLabel: 'Switch off', tone: 'danger' });
      if (!ok) return;
    }
    const res = await fetch(`/api/masters/mail-templates/triggers/${selected}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(j.error ?? 'Could not change it');
    toast.success(enabled ? 'Mail switched on' : 'Mail switched off');
    const triggers = await loadList();
    const s = triggers.find((x) => x.code === selected);
    if (s && detail) setDetail({ ...detail, enabled: s.enabled });
  };

  const sendTest = async () => {
    if (!selected || !draft) return;
    setSendingTest(true);
    try {
      const res = await fetch(`/api/masters/mail-templates/triggers/${selected}/test`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...toPayload(draft), to: testTo, includeCopies: testCopies }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(j.error ?? 'Test mail failed');
      const copies = [j.cc ? `CC ${j.cc}` : '', j.bcc ? `BCC ${j.bcc}` : ''].filter(Boolean).join(' · ');
      toast.success(`Test mail sent to ${testTo}${copies ? ` (${copies})` : testCopies ? ' — no CC / BCC with an email address to copy' : ''}`);
    } finally {
      setSendingTest(false);
    }
  };

  /** Insert a {{field}} or [[BLOCK]] at the cursor of the field last used. */
  const insert = (text: string) => {
    if (!draft) return;
    const target = text.startsWith('[[') ? 'body' : lastField.current;
    const el = target === 'subject' ? subjectRef.current : bodyRef.current;
    const value = draft[target];
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const next = value.slice(0, start) + text + value.slice(end);
    setDraft({ ...draft, [target]: next });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + text.length, start + text.length);
    });
  };

  const fieldToken = (key: string) => `{{${key}}}`;

  /* -------------------------------------------------- derived */

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return list.filter((t) => {
      if (filter === 'customised' && !t.customised) return false;
      if (filter === 'default' && t.customised) return false;
      if (filter === 'off' && t.enabled) return false;
      return !q || `${t.name} ${t.code} ${t.group} ${t.recipients}`.toLowerCase().includes(q);
    });
  }, [list, search, filter]);

  const grouped = useMemo(() => {
    const m = new Map<string, Summary[]>();
    for (const t of filtered) m.set(t.group, [...(m.get(t.group) ?? []), t]);
    return [...m.entries()];
  }, [filtered]);

  const checks = useMemo(() => {
    if (!detail || !draft) return [];
    const out: { ok: boolean; warn?: boolean; text: string }[] = [];
    const tokens = [...draft.body.matchAll(/\[\[([A-Z_]+)\]\]/g)].map((m) => m[1]);
    for (const b of detail.locked) {
      const n = tokens.filter((x) => x === b.key).length;
      out.push(n === 1 ? { ok: true, text: `${b.label} block is in place` } : { ok: false, text: n ? `${b.label} block appears ${n} times — keep one` : `${b.label} block [[${b.key}]] is missing` });
    }
    out.push(draft.subject.trim() ? (draft.subject.length <= 150 ? { ok: true, text: 'Subject is filled in and short enough' } : { ok: true, warn: true, text: `Subject is long (${draft.subject.length} characters) — inboxes cut it off` }) : { ok: false, text: 'Subject is empty' });
    out.push(draft.body.trim() ? { ok: true, text: 'Message is filled in' } : { ok: false, text: 'Message is empty' });
    const known = new Set(detail.placeholders.flatMap((g) => g.keys));
    const used = [...`${draft.subject}\n${draft.body}`.matchAll(/\{\{\s*([\w.]+)(?:\|[^}]*)?\s*\}\}/g)].map((m) => m[1]);
    const unknown = [...new Set(used.filter((u) => !known.has(u)))];
    if (unknown.length) {
      out.push(detail.syntax === 'simple'
        ? { ok: false, text: `Not a field of this mail: ${unknown.map((u) => `{{${u}}}`).join(', ')}` }
        : { ok: true, warn: true, text: `Check these fields — they may come out blank: ${unknown.map((u) => `{{${u}}}`).join(', ')}` });
    } else {
      out.push({ ok: true, text: 'Every field used is valid for this mail' });
    }
    return out;
  }, [detail, draft]);
  const blocked = checks.some((c) => !c.ok);

  /* -------------------------------------------------- render */

  if (loading) return <div className="flex justify-center py-24"><Spinner /></div>;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Masters · Communication"
        title="Mail Templates"
        description="Every email the system sends, in one place. Each one starts with ready-made wording — change it for your company, preview it, then save. Parts the system fills in itself stay protected."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant={view === 'templates' ? 'primary' : 'secondary'} size="sm" onClick={() => setView('templates')}>
              <Mail className="mr-1 h-3.5 w-3.5" /> Mail triggers
            </Button>
            <Button variant={view === 'branding' ? 'primary' : 'secondary'} size="sm" onClick={() => setView('branding')}>
              <Palette className="mr-1 h-3.5 w-3.5" /> Company Branding
            </Button>
          </div>
        }
      />

      {loadError && <Alert tone="danger">{loadError}</Alert>}

      {view === 'branding' ? (
        <MailBrandingPanel />
      ) : (
        <>
          {stats && (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
              <Kpi label="Mail triggers" value={stats.total} sub={`across ${stats.groups} modules`} />
              <Kpi label="Customised" value={stats.customised} sub="your company’s wording" tone="var(--primary)" />
              <Kpi label="Using default" value={stats.defaults} sub="ready-made wording" />
              <Kpi label="Switched off" value={stats.off} sub="no email goes out" tone={stats.off ? 'var(--color-danger)' : undefined} />
              <Kpi label="Sent · last 24 h" value={stats.sent24h} sub={stats.failed24h ? `${stats.failed24h} failed` : 'none failed'} />
            </div>
          )}

          <div className="grid items-start gap-4 xl:grid-cols-[270px_minmax(0,1fr)_260px]">
            {/* ---------------- list ---------------- */}
            <div className="overflow-hidden rounded-xl border" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-card)' }}>
              <div className="border-b p-3" style={{ borderColor: 'var(--border-main)' }}>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                  <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`Search ${list.length} templates…`} className={`${inputCls} pl-8`} style={inputStyle} />
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {([['all', `All ${list.length}`], ['customised', `Customised ${stats?.customised ?? 0}`], ['default', `Default ${stats?.defaults ?? 0}`], ['off', `Off ${stats?.off ?? 0}`]] as [Filter, string][]).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setFilter(k)}
                      className="rounded-full px-2.5 py-0.5 text-xs font-medium"
                      style={filter === k ? { background: 'var(--primary)', color: '#fff' } : { background: 'var(--bg-subtle)', color: 'var(--text-secondary, var(--text-primary))' }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="max-h-[70vh] overflow-y-auto">
                {grouped.length === 0 && <div className="p-4 text-sm" style={{ color: 'var(--text-muted)' }}>No mail matches.</div>}
                {grouped.map(([group, items]) => {
                  const open = openGroups.has(group) || Boolean(search.trim()) || filter !== 'all';
                  return (
                    <div key={group} className="border-b last:border-b-0" style={{ borderColor: 'var(--border-main)' }}>
                      <button
                        type="button"
                        onClick={() => setOpenGroups((g) => { const n = new Set(g); if (n.has(group)) n.delete(group); else n.add(group); return n; })}
                        className="flex w-full items-center justify-between px-3 py-2.5 text-left text-sm font-medium"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <span className="flex items-center gap-1.5">
                          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                          {group}
                        </span>
                        <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>{items.length}</span>
                      </button>
                      {open && items.map((t) => {
                        const isSel = t.code === selected;
                        return (
                          <button
                            key={t.code}
                            type="button"
                            onClick={() => void select(t.code)}
                            className="flex w-full items-center gap-2 py-1.5 pl-8 pr-3 text-left text-xs"
                            style={isSel
                              ? { background: 'var(--primary-light, #e8f3ff)', color: 'var(--primary)', fontWeight: 600, boxShadow: 'inset 3px 0 0 var(--primary)' }
                              : { color: 'var(--text-secondary, var(--text-primary))' }}
                          >
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: t.enabled ? 'var(--color-success)' : 'var(--text-muted)' }} />
                            <span className="min-w-0 flex-1 truncate" title={t.name}>{t.name}</span>
                            <Tag t={t} />
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* ---------------- editor ---------------- */}
            <div className="min-w-0 rounded-xl border" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-card)' }}>
              {!detail || !draft ? (
                <div className="flex h-96 items-center justify-center">{detailLoading ? <Spinner /> : <span className="text-sm" style={{ color: 'var(--text-muted)' }}>Pick a mail on the left.</span>}</div>
              ) : (
                <>
                  <div className="border-b px-5 py-4" style={{ borderColor: 'var(--border-main)' }}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>{detail.name}</h2>
                        <span className="rounded px-1.5 py-0.5 font-mono text-[11px]" style={{ background: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>{detail.code}</span>
                        {detail.customised ? <StatusBadge tone="info" size="xs" dot>Customised</StatusBadge> : <StatusBadge tone="neutral" size="xs">Ready-made wording</StatusBadge>}
                        {dirty && <StatusBadge tone="warning" size="xs">Unsaved changes</StatusBadge>}
                      </div>
                      <label className="flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                        Send this email
                        <Toggle
                          on={detail.enabled}
                          disabled={!detail.canToggle}
                          title={!detail.canToggle ? (detail.missingContent ? 'Write and save the mail first' : 'This mail cannot be switched off') : undefined}
                          onChange={(v) => void toggle(v)}
                        />
                      </label>
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                      <span>Fires when: <b className="font-medium" style={{ color: 'var(--text-primary)' }}>{detail.firesWhen}</b></span>
                      <span>Goes to: <b className="font-medium" style={{ color: 'var(--text-primary)' }}>{detail.recipients}</b></span>
                    </div>
                  </div>

                  <div className="px-4 pt-1">
                    <Tabs<TabKey>
                      tabs={[
                        { key: 'content', label: 'Content' },
                        { key: 'trigger', label: 'Trigger & Recipients' },
                        { key: 'preview', label: 'Preview' },
                        { key: 'history', label: 'History', count: detail.history.length },
                      ]}
                      active={tab}
                      onChange={setTab}
                    />
                  </div>

                  <div className="space-y-4 p-5">
                    {tab === 'content' && (
                      <>
                        {detail.missingContent && (
                          <Alert tone="info">This mail has no email wording yet. Write it below and save — then switch it on.</Alert>
                        )}
                        {saveProblems.length > 0 && (
                          <Alert tone="danger">
                            <ul className="list-disc pl-4">{saveProblems.map((p) => <li key={p}>{p}</li>)}</ul>
                          </Alert>
                        )}
                        <div className="grid gap-4 md:grid-cols-2">
                          <div>
                            <div className="mb-1 flex justify-between text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                              Subject <span className="font-normal" style={{ color: 'var(--text-muted)' }}>{draft.subject.length} / 150</span>
                            </div>
                            <input
                              ref={subjectRef}
                              value={draft.subject}
                              onFocus={() => { lastField.current = 'subject'; }}
                              onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
                              className={inputCls}
                              style={inputStyle}
                            />
                          </div>
                          <div>
                            <div className="mb-1 flex justify-between text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                              Heading in the mail <span className="font-normal" style={{ color: 'var(--text-muted)' }}>top-right of the header</span>
                            </div>
                            <input value={draft.heading} onChange={(e) => setDraft({ ...draft, heading: e.target.value })} className={inputCls} style={inputStyle} />
                          </div>
                        </div>
                        <div>
                          <div className="mb-1 flex flex-wrap justify-between gap-2 text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                            Message
                            <span className="font-normal" style={{ color: 'var(--text-muted)' }}>
                              Blank line = new paragraph · “Label: value” lines become a table · a block starting “Regards,” is the signature
                            </span>
                          </div>
                          <textarea
                            ref={bodyRef}
                            value={draft.body}
                            onFocus={() => { lastField.current = 'body'; }}
                            onChange={(e) => setDraft({ ...draft, body: e.target.value })}
                            rows={16}
                            spellCheck
                            className={`${inputCls} font-mono leading-relaxed`}
                            style={{ ...inputStyle, fontSize: 13 }}
                          />
                        </div>
                        {detail.locked.length > 0 && (
                          <div className="rounded-lg border px-3 py-2.5 text-xs" style={{ borderColor: '#d9cff3', background: '#f6f3fc', color: '#5b3fb5' }}>
                            <div className="mb-1.5 font-semibold">🔒 Filled in by the system — move them, but keep them in the message</div>
                            <div className="flex flex-wrap gap-1.5">
                              {detail.locked.map((b) => {
                                const present = draft.body.includes(`[[${b.key}]]`);
                                return (
                                  <button
                                    key={b.key}
                                    type="button"
                                    disabled={present}
                                    onClick={() => insert(`[[${b.key}]]`)}
                                    className="rounded-md border px-2 py-0.5 font-mono disabled:cursor-default"
                                    style={{ borderColor: '#cdbff0', background: present ? '#fff' : '#fde68a' }}
                                    title={present ? 'In the message' : 'Missing — click to put it back at the cursor'}
                                  >
                                    [[{b.key}]] · {b.label}{present ? '' : ' — insert'}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </>
                    )}

                    {tab === 'trigger' && (
                      <>
                        <MailAttachedDocuments triggerCode={detail.code} />
                        {detail.cycle.length > 0 && (
                          <SectionCard title="Mails in the same cycle" description="Click one to open it.">
                            <div className="flex flex-wrap gap-2">
                              {[{ code: detail.code, name: detail.name, recipients: detail.recipients }, ...detail.cycle.filter((c) => c.code !== detail.code)].map((c) => (
                                <button
                                  key={c.code}
                                  type="button"
                                  onClick={() => void select(c.code)}
                                  className="rounded-lg border px-2.5 py-1.5 text-left text-xs"
                                  style={c.code === detail.code
                                    ? { borderColor: 'var(--primary)', background: 'var(--primary-light, #e8f3ff)', color: 'var(--primary)', fontWeight: 600 }
                                    : { borderColor: 'var(--border-main)', background: 'var(--bg-subtle)', color: 'var(--text-primary)' }}
                                >
                                  ✉ {c.name} <span style={{ color: 'var(--text-muted)' }}>→ {c.recipients}</span>
                                </button>
                              ))}
                            </div>
                          </SectionCard>
                        )}
                        <SectionCard title="Recipients" description="Who gets this mail.">
                          <div className="space-y-4">
                            <div>
                              <div className="mb-1 text-xs font-medium" style={{ color: 'var(--text-primary)' }}>To</div>
                              <div className="rounded-lg border px-3 py-2 text-sm" style={{ ...inputStyle, background: 'var(--bg-subtle)' }}>{detail.recipients}</div>
                              <div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                                {detail.kind === 'event'
                                  ? 'Chosen by the event’s recipient rules — the system finds each person’s address.'
                                  : 'Chosen by the step that sends the mail — the system finds the address each time.'}
                              </div>
                            </div>
                            {(['cc', 'bcc'] as const).map((k) => {
                              const empKey = k === 'cc' ? 'ccEmployees' : 'bccEmployees';
                              const label = k.toUpperCase();
                              return (
                                <div key={k} className="space-y-2">
                                  <div className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                                    {label} <span className="font-normal" style={{ color: 'var(--text-muted)' }}>optional — employees and / or email addresses</span>
                                  </div>
                                  <EmployeePicker label={k === 'cc' ? 'copy in' : 'copy in secretly'} value={draft[empKey]} onChange={(v) => setDraft({ ...draft, [empKey]: v })} />
                                  <input
                                    value={draft[k]}
                                    onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
                                    placeholder={k === 'cc' ? 'Other addresses, comma-separated — e.g. hr@yourcompany.com' : 'Other addresses, comma-separated — e.g. records@yourcompany.com'}
                                    className={inputCls}
                                    style={inputStyle}
                                  />
                                </div>
                              );
                            })}
                            <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                              An employee is copied at their official email from their employee details, read each time the mail is sent — if it changes, mails follow.
                              {detail.kind === 'event' || detail.cycle.length > 0 ? ' When one event mails several people, the copy is sent once, not once per person.' : ''}
                            </div>
                          </div>
                        </SectionCard>
                        <SectionCard title="When it is sent">
                          <div className="text-sm" style={{ color: 'var(--text-primary)' }}>
                            {detail.enabled ? 'Sent as soon as it fires: ' : 'Switched off — nothing is sent. When on, it goes out as soon as it fires: '}
                            <b className="font-medium">{detail.firesWhen.toLowerCase()}</b>.
                          </div>
                        </SectionCard>
                      </>
                    )}

                    {tab === 'preview' && (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                            {dirty ? 'Showing your unsaved changes, with sample values.' : 'Exactly as it lands in the inbox, with sample values.'}
                          </span>
                          <div className="inline-flex overflow-hidden rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
                            {([['desktop', Monitor, 'Desktop'], ['mobile', Smartphone, 'Mobile']] as const).map(([k, Icon, label]) => (
                              <button
                                key={k}
                                type="button"
                                onClick={() => setDevice(k)}
                                className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium"
                                style={device === k ? { background: 'var(--primary)', color: '#fff' } : { color: 'var(--text-muted)' }}
                              >
                                <Icon className="h-3.5 w-3.5" /> {label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="overflow-hidden rounded-xl border" style={{ borderColor: 'var(--border-main)' }}>
                          <div className="border-b px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>
                            <div className="text-base font-medium" style={{ color: 'var(--text-primary)' }}>{preview?.subject ?? '…'}</div>
                            <div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                              To: {detail.recipients}
                              {(() => {
                                const list = (emps: Emp[], typed: string) => [...emps.map((e) => e.email ?? `${e.name} (no email)`), ...typed.split(',').map((s) => s.trim()).filter(Boolean)].join(', ');
                                const cc = list(draft.ccEmployees, draft.cc);
                                const bcc = list(draft.bccEmployees, draft.bcc);
                                return `${cc ? ` · Cc: ${cc}` : ''}${bcc ? ` · Bcc: ${bcc}` : ''}`;
                              })()}
                              {preview?.replyTo ? ` · Replies go to ${preview.replyTo}` : ''}
                            </div>
                          </div>
                          {previewError ? (
                            <div className="p-4"><Alert tone="warning">{previewError}</Alert></div>
                          ) : preview ? (
                            <div className="flex justify-center" style={{ background: '#f4f6fa' }}>
                              <iframe
                                title="Mail preview"
                                srcDoc={preview.html}
                                sandbox=""
                                className="block h-[620px] border-0"
                                style={{ width: device === 'mobile' ? 390 : '100%', background: '#f4f6fa' }}
                              />
                            </div>
                          ) : (
                            <div className="flex h-[620px] items-center justify-center"><Spinner /></div>
                          )}
                        </div>
                      </>
                    )}

                    {tab === 'history' && (
                      <div className="space-y-2">
                        {detail.history.map((h) => (
                          <div key={h.version} className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm" style={{ borderColor: 'var(--border-main)' }}>
                            <div className="flex items-center gap-2">
                              <History className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                              <span style={{ color: 'var(--text-primary)' }}>Version {h.version} · {h.note}</span>
                              {h.current && <StatusBadge tone="success" size="xs">In use</StatusBadge>}
                            </div>
                            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{h.at ? fmt(h.at) : 'Built in'}</span>
                          </div>
                        ))}
                        {detail.kind === 'event' && (
                          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                            Once mails have gone out with a version, an edit becomes a new version from today — sent mails keep their wording.
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-b-xl border-t px-5 py-3" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-subtle)' }}>
                    <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      {detail.updatedAt && detail.customised ? `Last saved ${fmt(detail.updatedAt)}` : 'Using the ready-made wording'}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {detail.customised && (
                        <Button variant="ghost" size="sm" onClick={() => void reset()}>
                          <RotateCcw className="mr-1 h-3.5 w-3.5" /> Reset to default
                        </Button>
                      )}
                      {dirty && <Button variant="secondary" size="sm" onClick={() => setDraft(toDraft(detail))}>Undo changes</Button>}
                      <Button size="sm" onClick={() => void save()} disabled={!dirty || saving || blocked} title={blocked ? 'Fix the checks on the right first' : undefined}>
                        {saving ? 'Saving…' : 'Save'}
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* ---------------- right panel ---------------- */}
            {detail && draft && (
              <div className="space-y-4">
                {tab === 'content' && (
                  <SectionCard title="Insert a field" description="Click to add it where the cursor is. Only fields this mail can fill are shown.">
                    <div className="space-y-3">
                      {detail.placeholders.filter((g) => g.keys.length).map((g) => (
                        <div key={g.group}>
                          <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>{g.group}</div>
                          <div className="flex flex-wrap gap-1">
                            {g.keys.map((k) => (
                              <button
                                key={k}
                                type="button"
                                onClick={() => insert(fieldToken(k))}
                                className="rounded border px-1.5 py-0.5 text-[11px] font-medium"
                                style={{ borderColor: '#cfe5ff', background: 'var(--primary-light, #e8f3ff)', color: 'var(--primary)' }}
                              >
                                {k}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </SectionCard>
                )}

                <SectionCard title="Checks before saving">
                  <div className="space-y-2">
                    {checks.map((c) => (
                      <div key={c.text} className="flex items-start gap-2 text-xs" style={{ color: 'var(--text-primary)' }}>
                        <span
                          className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full text-[9px] text-white"
                          style={{ background: !c.ok ? 'var(--color-danger)' : c.warn ? 'var(--color-warning)' : 'var(--color-success)' }}
                        >
                          {!c.ok ? '✕' : c.warn ? '!' : '✓'}
                        </span>
                        <span>{c.text}</span>
                      </div>
                    ))}
                  </div>
                </SectionCard>

                <SectionCard title="Send a test" description="Sends what is on screen, with sample values, to one inbox.">
                  <div className="space-y-2">
                    <input value={testTo} onChange={(e) => setTestTo(e.target.value)} type="email" placeholder="you@yourcompany.com" className={inputCls} style={inputStyle} />
                    {(() => {
                      const n = draft.ccEmployees.length + draft.bccEmployees.length
                        + [draft.cc, draft.bcc].join(',').split(',').map((s) => s.trim()).filter(Boolean).length;
                      return (
                        <label className="flex cursor-pointer items-start gap-2 text-xs" style={{ color: n ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                          <input type="checkbox" className="mt-0.5" checked={testCopies && n > 0} disabled={!n} onChange={(e) => setTestCopies(e.target.checked)} />
                          <span>
                            Also send to CC / BCC
                            <span className="block" style={{ color: 'var(--text-muted)' }}>
                              {n ? `${n} ${n === 1 ? 'person' : 'people'} on the Trigger & Recipients tab — they will receive this test too` : 'Add CC / BCC on the Trigger & Recipients tab first'}
                            </span>
                          </span>
                        </label>
                      );
                    })()}
                    <Button size="sm" variant="secondary" onClick={() => void sendTest()} disabled={!testTo.trim() || sendingTest}>
                      <Send className="mr-1 h-3.5 w-3.5" /> {sendingTest ? 'Sending…' : 'Send test'}
                    </Button>
                  </div>
                </SectionCard>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
