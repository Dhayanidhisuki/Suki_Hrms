/**
 * Employees > Lifecycle > Increment > Announce Revisions — salary revisions
 * saved on Employee > Salary Details, with whether each was announced. Tick
 * any number and announce them in one go: Increment letter and / or CTC
 * break-up issued per employee and the "Salary revised" mail sent with them
 * (AnnounceDialog → POST /api/salary-announcements).
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Download, Megaphone, Search } from 'lucide-react';
import { Button, DataTable, PageHeader, type Column } from '@/components/ui';
import DateInput from '@/components/ui/DateInput';
import AnnounceDialog, { type AnnounceTarget } from '@/components/employees/salary/AnnounceDialog';
import { downloadUrl } from '@/lib/downloadUrl';

type Row = {
  revisionId: number;
  employeeId: number;
  name: string;
  code: string;
  department: string;
  designation: string;
  effectiveFrom: string;
  current: boolean;
  financialYear: string | null;
  grossSalary: number;
  monthlyCtc: number | null;
  annualCtc: number | null;
  announcedAt: string | null;
  announcedSummary: string | null;
};

const iso = (d: Date) => d.toISOString().slice(0, 10);
const showDate = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
const money = (n: number | null) => (n == null ? '—' : n.toLocaleString('en-IN', { maximumFractionDigits: 0 }));
const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;
const inputStyle = { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' };

export default function AnnounceRevisionsPage() {
  const [from, setFrom] = useState(() => iso(new Date(Date.now() - 90 * 86400000)));
  const [to, setTo] = useState(() => iso(new Date(Date.now() + 365 * 86400000)));
  const [status, setStatus] = useState<'pending' | 'announced' | 'all'>('pending');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [mailActive, setMailActive] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [targets, setTargets] = useState<AnnounceTarget[] | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ from, to, status, ...(search.trim() ? { search: search.trim() } : {}) });
      const res = await fetch(`/api/salary-announcements?${qs}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Could not load salary revisions');
      setRows(j.rows ?? []);
      setMailActive(Boolean(j.mailActive));
      setSelected(new Set());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load salary revisions');
    } finally {
      setLoading(false);
    }
  }, [from, to, status, search]);

  useEffect(() => {
    const t = setTimeout(load, search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  const allTicked = rows.length > 0 && rows.every((r) => selected.has(r.revisionId));
  const toggle = (id: number) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const labelOf = (r: Row) => `${r.name}${r.code ? ` (${r.code})` : ''} · from ${showDate(r.effectiveFrom)}`;
  const selectedRows = useMemo(() => rows.filter((r) => selected.has(r.revisionId)), [rows, selected]);

  const columns: Column<Row>[] = [
    {
      key: 'pick',
      label: (
        <input
          type="checkbox"
          aria-label="Select all"
          checked={allTicked}
          onChange={() => setSelected(allTicked ? new Set() : new Set(rows.map((r) => r.revisionId)))}
          className="h-4 w-4 accent-[var(--primary)]"
        />
      ),
      render: (r) => (
        <input type="checkbox" aria-label={`Select ${r.name}`} checked={selected.has(r.revisionId)} onChange={() => toggle(r.revisionId)} className="h-4 w-4 accent-[var(--primary)]" />
      ),
    },
    {
      key: 'name',
      label: 'Employee',
      render: (r) => (
        <Link href={`/employees/${r.employeeId}?tab=salary`} className="hover:underline" style={{ color: 'var(--text-primary)' }}>
          <span className="font-medium">{r.name}</span> {r.code && <span style={{ color: 'var(--text-muted)' }}>· {r.code}</span>}
        </Link>
      ),
    },
    { key: 'department', label: 'Department', render: (r) => r.department || '—' },
    { key: 'designation', label: 'Designation', render: (r) => r.designation || '—' },
    {
      key: 'effectiveFrom',
      label: 'Effective From',
      render: (r) => (
        <span className="inline-flex items-center gap-1.5">
          {showDate(r.effectiveFrom)}
          {r.current && <span className="rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ backgroundColor: tint('var(--primary)', 14), color: 'var(--primary)' }}>Current</span>}
        </span>
      ),
    },
    { key: 'gross', label: 'Gross / month', numeric: true, render: (r) => money(r.grossSalary) },
    { key: 'ctc', label: 'CTC / year', numeric: true, render: (r) => money(r.annualCtc) },
    {
      key: 'announced',
      label: 'Announced',
      render: (r) =>
        r.announcedAt ? (
          <span title={r.announcedSummary ?? ''} className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ backgroundColor: tint('var(--color-success)', 14), color: 'var(--color-success)' }}>
            <CheckCircle2 size={11} /> {showDate(r.announcedAt)}
          </span>
        ) : (
          <span className="rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ backgroundColor: tint('var(--color-warning)', 16), color: 'var(--color-warning)' }}>Not announced</span>
        ),
    },
    {
      key: 'actions',
      label: <span className="block text-right">Actions</span>,
      render: (r) => (
        <div className="flex justify-end gap-1.5">
          <Button variant="secondary" size="xs" leftIcon={<Download size={13} />} onClick={() => downloadUrl(`/api/employees/${r.employeeId}/salary/breakup?revisionId=${r.revisionId}`)}>
            CTC
          </Button>
          <Button variant="secondary" size="xs" leftIcon={<Megaphone size={13} />} onClick={() => setTargets([{ revisionId: r.revisionId, label: labelOf(r) }])}>
            {r.announcedAt ? 'Resend' : 'Announce'}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Employees · Lifecycle"
        title="Announce Salary Revisions"
        description="Salary revisions saved on Employee → Salary Details. Tick the employees and send each their Increment letter and CTC break-up with the “Salary revised” mail."
        actions={
          <Button
            variant="primary"
            leftIcon={<Megaphone size={16} />}
            disabled={selectedRows.length === 0}
            onClick={() => setTargets(selectedRows.map((r) => ({ revisionId: r.revisionId, label: labelOf(r) })))}
          >
            Announce selected{selectedRows.length ? ` (${selectedRows.length})` : ''}
          </Button>
        }
      />

      {mailActive === false && (
        <div className="rounded-xl px-4 py-3 text-sm" style={{ backgroundColor: tint('var(--color-warning)', 14), color: 'var(--text-primary)' }}>
          The &quot;Salary revised&quot; mail is not set up, so announcing issues the documents (ESS → My Documents) but sends no email.{' '}
          <Link href="/masters/mail-templates" className="font-medium underline" style={{ color: 'var(--primary)' }}>Set it up in Mail Templates</Link>.
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3 rounded-xl border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
        <div>
          <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Effective from</label>
          <DateInput value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 rounded-lg border px-3 py-2 text-sm" style={inputStyle} />
        </div>
        <div>
          <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>to</label>
          <DateInput value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 rounded-lg border px-3 py-2 text-sm" style={inputStyle} />
        </div>
        <div className="flex rounded-lg border p-0.5" style={{ borderColor: 'var(--border-main)' }}>
          {(['pending', 'announced', 'all'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatus(s)}
              className="rounded-md px-3 py-1.5 text-xs font-medium"
              style={status === s ? { backgroundColor: tint('var(--primary)', 14), color: 'var(--primary)' } : { color: 'var(--text-secondary)' }}
            >
              {s === 'pending' ? 'Not announced' : s === 'announced' ? 'Announced' : 'All'}
            </button>
          ))}
        </div>
        <div className="relative ml-auto min-w-[240px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or Emp ID" className="w-full rounded-lg border py-2 pl-8 pr-3 text-sm" style={inputStyle} />
        </div>
      </div>

      {error && <p className="text-sm" style={{ color: 'var(--color-danger)' }}>{error}</p>}
      <DataTable columns={columns} data={rows} loading={loading} rowKey={(r) => r.revisionId} emptyMessage="No salary revisions in this period." />

      {targets && <AnnounceDialog targets={targets} onClose={() => setTargets(null)} onDone={() => load()} />}
    </div>
  );
}
