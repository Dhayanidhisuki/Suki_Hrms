'use client';

/**
 * Admin › Audit Log — every change in every module, newest first: who did
 * it, when, from which IP, on which record, and the fields it set.
 * Backed by /api/admin/audit-log (platform.audit.view). Changes are recorded
 * automatically for every module (src/lib/audit/autoAudit.ts), plus sign-in
 * and account-security events.
 */

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, DataTable, DateInput, Drawer, PageHeader, SearchableSelect, StatusBadge } from '@/components/ui';
import type { BadgeTone, Column, Pagination } from '@/components/ui';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { entityLabel, moduleLabel } from '@/lib/audit/modules';

interface AuditRow {
  id: number;
  entityType: string;
  entityId: number | null;
  entityRef: string | null;
  action: string;
  actorUserId: number | null;
  actorSource: string;
  changedFields: string | null;
  remark: string | null;
  ipAddress: string | null;
  beforeJson: string | null;
  afterJson: string | null;
  correlationId: string | null;
  createdAt: string;
  module: string;
  actor: { email: string; name: string | null; code: string | null } | null;
}

const ACTIONS = [
  'CREATE', 'UPDATE', 'DELETE', 'RESTORE', 'CREATE_MANY', 'UPDATE_MANY', 'DELETE_MANY',
  'APPROVE', 'REJECT', 'SUBMIT', 'CANCEL', 'LOGIN', 'LOGIN_FAILED', 'LOGIN_LOCKED', 'LOGOUT',
  'PASSWORD_RESET', 'UNLOCK', 'VIEW',
];

function actionTone(action: string): BadgeTone {
  if (action.startsWith('CREATE') || action === 'APPROVE' || action === 'LOGIN' || action === 'RESTORE') return 'success';
  if (action.startsWith('DELETE') || action === 'REJECT' || action === 'LOGIN_FAILED' || action === 'LOGIN_LOCKED') return 'danger';
  if (action.startsWith('UPDATE') || action === 'SUBMIT') return 'info';
  if (action === 'PASSWORD_RESET' || action === 'UNLOCK') return 'warning';
  return 'neutral';
}

function actionLabel(action: string): string {
  return action.replace(/_MANY$/, ' (bulk)').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });

function actorText(r: AuditRow): string {
  if (r.actor) return r.actor.name ? `${r.actor.name}${r.actor.code ? ` (${r.actor.code})` : ''}` : r.actor.email;
  if (r.actorUserId) return `User #${r.actorUserId}`;
  if (r.action === 'LOGIN_FAILED' || r.action === 'LOGIN_LOCKED') return 'Unknown (see IP)';
  return r.actorSource === 'system' ? 'System' : '—';
}

export default function AuditLogPage() {
  const [moduleKey, setModuleRaw] = usePersistedState('module', '');
  const [action, setActionRaw] = usePersistedState('action', '');
  const [from, setFromRaw] = usePersistedState('from', '');
  const [to, setToRaw] = usePersistedState('to', '');
  const [search, setSearchRaw] = usePersistedState('q', '');
  const [page, setPage] = useState(1);
  const pager = usePageSize(50);
  // Any filter change starts again at page 1.
  const setModule = (v: string) => { setModuleRaw(v); setPage(1); };
  const setAction = (v: string) => { setActionRaw(v); setPage(1); };
  const setFrom = (v: string) => { setFromRaw(v); setPage(1); };
  const setTo = (v: string) => { setToRaw(v); setPage(1); };
  const setSearch = (v: string) => { setSearchRaw(v); setPage(1); };
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [pagination, setPagination] = useState<Pagination | undefined>();
  const [modules, setModules] = useState<Array<{ key: string; label: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<AuditRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const p = new URLSearchParams({ page: String(page), pageSize: String(pager.limit) });
      if (moduleKey) p.set('module', moduleKey);
      if (action) p.set('action', action);
      if (from) p.set('from', from);
      if (to) p.set('to', to);
      if (search.trim()) p.set('q', search.trim());
      const res = await fetch(`/api/admin/audit-log?${p}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not load the audit log');
      setRows(json.data ?? []);
      setPagination(json.pagination);
      if (json.modules) setModules(json.modules);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the audit log');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [page, pager.limit, moduleKey, action, from, to, search]);

  // Debounce typing in the search box; everything else reloads at once.
  useEffect(() => {
    const t = setTimeout(() => void load(), search ? 350 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  const reset = () => { setModule(''); setAction(''); setFrom(''); setTo(''); setSearch(''); };
  const anyFilter = !!(moduleKey || action || from || to || search);

  const columns: Column<AuditRow>[] = [
    { key: 'createdAt', label: 'When', render: (r) => <span className="whitespace-nowrap tabular-nums">{when(r.createdAt)}</span> },
    { key: 'module', label: 'Module', render: (r) => moduleLabel(r.module) },
    {
      key: 'entityType', label: 'Record', render: (r) => (
        <div className="min-w-0">
          <div className="font-medium" style={{ color: 'var(--text-primary)' }}>{entityLabel(r.entityType)}</div>
          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {[r.entityRef, r.entityId != null ? `#${r.entityId}` : null].filter(Boolean).join(' · ') || '—'}
          </div>
        </div>
      ),
    },
    { key: 'action', label: 'Action', render: (r) => <StatusBadge tone={actionTone(r.action)}>{actionLabel(r.action)}</StatusBadge> },
    {
      key: 'actor', label: 'By', render: (r) => (
        <div className="min-w-0">
          <div style={{ color: 'var(--text-primary)' }}>{actorText(r)}</div>
          {r.actor?.name && <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{r.actor.email}</div>}
        </div>
      ),
    },
    {
      key: 'changedFields', label: 'Details', render: (r) => (
        <span className="line-clamp-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
          {r.remark ?? (r.changedFields ? r.changedFields.split(',').join(', ') : '—')}
        </span>
      ),
    },
    { key: 'ipAddress', label: 'IP', render: (r) => <span className="text-xs tabular-nums">{r.ipAddress ?? '—'}</span> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="Audit Log"
        description="Every change in every module — who made it, when, from where, and what changed. Sign-ins and account-security events are included."
      />

      {error && <Alert tone="danger">{error}</Alert>}

      <DataTable
        variant="card"
        columns={columns}
        data={rows}
        loading={loading}
        pagination={pagination}
        onPageChange={setPage}
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search record, remark, field or IP"
        onRowClick={(r) => setOpen(r)}
        emptyMessage={anyFilter ? 'No entries match these filters.' : 'No audit entries yet.'}
        filters={
          <>
            <div className="w-48">
              <SearchableSelect
                value={moduleKey}
                options={[{ value: '', label: 'All modules' }, ...modules.map((m) => ({ value: m.key, label: m.label }))]}
                onChange={(v) => setModule(String(v ?? ''))}
                placeholder="All modules"
              />
            </div>
            <div className="w-44">
              <SearchableSelect
                value={action}
                options={[{ value: '', label: 'All actions' }, ...ACTIONS.map((a) => ({ value: a, label: actionLabel(a) }))]}
                onChange={(v) => setAction(String(v ?? ''))}
                placeholder="All actions"
              />
            </div>
            <div className="w-40"><DateInput value={from} onChange={(e) => setFrom(e.target.value)} placeholder="From date" /></div>
            <div className="w-40"><DateInput value={to} onChange={(e) => setTo(e.target.value)} placeholder="To date" /></div>
            {anyFilter && (
              <Button size="sm" variant="secondary" onClick={reset} data-filter-reset>
                Reset
              </Button>
            )}
          </>
        }
      />

      <Drawer
        open={open != null}
        onClose={() => setOpen(null)}
        title={open ? `${actionLabel(open.action)} · ${entityLabel(open.entityType)}` : ''}
        subtitle={open ? when(open.createdAt) : undefined}
        width="lg"
      >
        {open && <EntryDetail row={open} />}
      </Drawer>
    </div>
  );
}

function parse(json: string | null): Record<string, unknown> {
  if (!json) return {};
  try {
    const v = JSON.parse(json);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : { value: v };
  } catch {
    return {};
  }
}

function show(v: unknown): string {
  if (v === undefined) return '';
  if (v === null) return '—';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function EntryDetail({ row }: { row: AuditRow }) {
  const before = parse(row.beforeJson);
  const after = parse(row.afterJson);
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const meta: Array<[string, string]> = [
    ['Module', moduleLabel(row.module)],
    ['Record', [entityLabel(row.entityType), row.entityRef, row.entityId != null ? `#${row.entityId}` : null].filter(Boolean).join(' · ')],
    ['By', actorText(row) + (row.actor?.name ? ` — ${row.actor.email}` : '')],
    ['IP address', row.ipAddress ?? '—'],
    ['Remark', row.remark ?? '—'],
    ['Request', row.correlationId ?? '—'],
  ];
  return (
    <div className="space-y-5 text-sm">
      <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5">
        {meta.map(([k, v]) => (
          <div key={k} className="contents">
            <dt style={{ color: 'var(--text-muted)' }}>{k}</dt>
            <dd className="break-words" style={{ color: 'var(--text-primary)' }}>{v}</dd>
          </div>
        ))}
      </dl>
      {keys.length === 0 ? (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>No field-level detail recorded for this entry.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
          <table className="w-full text-left text-xs">
            <thead>
              <tr style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-subtle)' }}>
                <th className="px-3 py-2 font-medium">Field</th>
                {row.beforeJson && <th className="px-3 py-2 font-medium">Before</th>}
                {row.afterJson && <th className="px-3 py-2 font-medium">{row.beforeJson ? 'After' : 'Value'}</th>}
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k} className="border-t align-top" style={{ borderColor: 'var(--border-main)' }}>
                  <td className="px-3 py-1.5 font-medium" style={{ color: 'var(--text-secondary)' }}>{k}</td>
                  {row.beforeJson && <td className="max-w-56 break-words px-3 py-1.5" style={{ color: 'var(--text-primary)' }}>{show(before[k])}</td>}
                  {row.afterJson && <td className="max-w-56 break-words px-3 py-1.5" style={{ color: 'var(--text-primary)' }}>{show(after[k])}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {row.action === 'UPDATE' && !row.beforeJson && (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Shows the new values. The earlier value of a field is in the previous entry for this record.
        </p>
      )}
    </div>
  );
}
