'use client';

/**
 * Approval Center › Unified Approvals — every pending queue in one place.
 *
 * Counts come from GET /api/approvals/pending-counts (one per queue, only the
 * ones the caller may see). Rows come from each module's own existing HR /
 * admin list call, and Approve / Reject go to each module's own endpoint —
 * see src/lib/approvalsHub/sources.ts. Queues that need inputs to approve
 * (salary runs, OT minutes, LOM, F&F...) show as module pills that open their
 * own page.
 */

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Briefcase, CheckCheck, ClipboardList, Eye, GraduationCap, Wallet } from 'lucide-react';
import { ApprovalActions, Checkbox, KPICard, KPIGrid, PageHeader, useToast } from '@/components/ui';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { ApprovalDetailModal } from '@/components/approvals/hub/ApprovalDetailModal';
import { BulkApprovalModal } from '@/components/approvals/hub/BulkApprovalModal';
import {
  HUB_CATEGORIES,
  HUB_SOURCES,
  loadSource,
  runCall,
  sourceById,
  type HubCategory,
  type HubRow,
} from '@/lib/approvalsHub/sources';

type SortKey = 'newest' | 'oldest' | 'highest' | 'az';

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'newest', label: 'Newest' },
  { key: 'oldest', label: 'Oldest' },
  { key: 'highest', label: 'Highest value' },
  { key: 'az', label: 'A–Z' },
];

const submittedText = (iso: string | null) => {
  if (!iso) return { date: '—', time: '' };
  const d = new Date(iso);
  return {
    date: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }),
    time: d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }),
  };
};

function UnifiedApprovalsInner() {
  const toast = useToast();
  const dir = useEmployeeDirectory();
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [rows, setRows] = useState<HubRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState<'all' | HubCategory>('all');
  const [moduleId, setModuleId] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('');
  const [sort, setSort] = useState<SortKey>('newest');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [detail, setDetail] = useState<HubRow | null>(null);
  const [rejectFor, setRejectFor] = useState<HubRow | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [countRes, lists] = await Promise.all([
        fetch('/api/approvals/pending-counts')
          .then((r) => (r.ok ? r.json() : { counts: {} }))
          .catch(() => ({ counts: {} })),
        Promise.all(HUB_SOURCES.map(loadSource)),
      ]);
      setCounts(countRes.counts ?? {});
      setRows(lists.flat());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  /** Rows enriched with name / code / department from the employee directory. */
  const enriched = useMemo(
    () =>
      rows.map((r) => {
        const o = r.employeeId != null ? dir.byId.get(r.employeeId) : undefined;
        return {
          ...r,
          employeeName: r.employeeName || o?.name || (r.employeeId != null ? `#${r.employeeId}` : '—'),
          // Directory code first, so every module shows the same ID for a person.
          employeeCode: o?.oldEmployeeCode || o?.employeeCode || r.employeeCode || '',
          department: o?.department ?? '',
        };
      }),
    [rows, dir]
  );

  /** Pending per source: rows we loaded, else the queue's count. */
  const pendingOf = useCallback(
    (id: string) => {
      const src = sourceById.get(id);
      if (!src) return 0;
      const loaded = enriched.filter((r) => r.sourceId === id).length;
      return loaded > 0 ? loaded : (counts[src.href] ?? 0);
    },
    [enriched, counts]
  );

  const visibleSources = useMemo(
    () => HUB_SOURCES.filter((s) => (s.list ? enriched.some((r) => r.sourceId === s.id) || (counts[s.href] ?? 0) > 0 : (counts[s.href] ?? 0) > 0)),
    [enriched, counts]
  );

  const catCount = useCallback(
    (c: HubCategory) => visibleSources.filter((s) => s.category === c).reduce((n, s) => n + pendingOf(s.id), 0),
    [visibleSources, pendingOf]
  );
  const total = useMemo(() => visibleSources.reduce((n, s) => n + pendingOf(s.id), 0), [visibleSources, pendingOf]);

  const pills = useMemo(
    () => visibleSources.filter((s) => category === 'all' || s.category === category),
    [visibleSources, category]
  );

  /** Count-only modules (no list here) with requests waiting, for the current category. */
  const countOnlyWaiting = useMemo(() => pills.filter((s) => !s.list && pendingOf(s.id) > 0), [pills, pendingOf]);

  const departments = useMemo(
    () => [...new Set(enriched.map((r) => r.department).filter(Boolean))].sort(),
    [enriched]
  );

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = enriched.filter((r) => {
      const src = sourceById.get(r.sourceId)!;
      if (category !== 'all' && src.category !== category) return false;
      if (moduleId !== 'all' && r.sourceId !== moduleId) return false;
      if (department && r.department !== department) return false;
      if (q && !`${r.employeeName} ${r.employeeCode} ${r.summary} ${r.detail} ${src.module}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const t = (r: HubRow) => (r.submittedAt ? new Date(r.submittedAt).getTime() : 0);
    list.sort((a, b) =>
      sort === 'newest' ? t(b) - t(a)
      : sort === 'oldest' ? t(a) - t(b)
      : sort === 'highest' ? (b.amount ?? -1) - (a.amount ?? -1)
      : a.employeeName.localeCompare(b.employeeName)
    );
    return list;
  }, [enriched, category, moduleId, department, search, sort]);

  const moduleSrc = moduleId !== 'all' ? sourceById.get(moduleId) : undefined;
  const actionableShown = shown.filter((r) => sourceById.get(r.sourceId)?.actions);
  const allChecked = actionableShown.length > 0 && actionableShown.every((r) => selected.has(r.key));
  const selectedRows = enriched.filter((r) => selected.has(r.key));

  const toggle = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const dropRows = (keys: string[]) => {
    const gone = new Set(keys);
    setRows((prev) => prev.filter((r) => !gone.has(r.key)));
    setSelected((prev) => new Set([...prev].filter((k) => !gone.has(k))));
  };

  const refreshCounts = () =>
    fetch('/api/approvals/pending-counts')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j && setCounts(j.counts ?? {}))
      .catch(() => undefined);

  const quickApprove = async (row: HubRow) => {
    const actions = sourceById.get(row.sourceId)?.actions;
    if (!actions) return;
    setBusyKey(row.key);
    try {
      await runCall(actions.approve(row));
      toast.success(`${row.employeeName}: approved`);
      dropRows([row.key]);
      refreshCounts();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to approve');
    } finally {
      setBusyKey(null);
    }
  };

  const kpiWorkforce = ['leave', 'overtime', 'lom', 'on-duty', 'permission', 'mispunch'].map((id) => [id, pendingOf(id)] as const);
  const kpiPayroll = ['salary-processing', 'loans', 'petrol-claims', 'salary-revision'].map((id) => [id, pendingOf(id)] as const);
  const breakdown = (pairs: readonly (readonly [string, number])[]) =>
    pairs
      .filter(([, n]) => n > 0)
      .slice(0, 3)
      .map(([id, n]) => `${sourceById.get(id)?.module}: ${n}`)
      .join(' · ') || 'Nothing waiting';
  const otherCats: HubCategory[] = ['recruitment', 'learning', 'documents', 'visitor', 'employees'];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Approvals Hub"
        title="Unified Approvals"
        description="All pending approvals in one workspace. Switch categories, or open any module's own page to review that queue on its own."
        actions={
          <button
            type="button"
            onClick={() => setBulkOpen(true)}
            disabled={selected.size === 0}
            className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
            style={{ background: 'var(--color-success)' }}
          >
            <CheckCheck size={16} aria-hidden="true" />
            Approve Selected ({selected.size})
          </button>
        }
      />

      <KPIGrid columns={4}>
        <KPICard label="Total Pending" count={total} value={total} subtitle={`Across ${new Set(visibleSources.map((s) => s.category)).size} categories`} tone="success" icon={<ClipboardList size={18} />} />
        <KPICard label="Workforce & LOM" count={catCount('workforce')} value={catCount('workforce')} subtitle={breakdown(kpiWorkforce)} tone="info" icon={<Briefcase size={18} />} />
        <KPICard label="Payroll & Claims" count={catCount('payroll')} value={catCount('payroll')} subtitle={breakdown(kpiPayroll)} tone="danger" icon={<Wallet size={18} />} />
        <KPICard
          label="Hiring, Learning & Docs"
          count={otherCats.reduce((n, c) => n + catCount(c), 0)}
          value={otherCats.reduce((n, c) => n + catCount(c), 0)}
          subtitle={otherCats.filter((c) => catCount(c) > 0).map((c) => `${HUB_CATEGORIES.find((x) => x.key === c)?.label}: ${catCount(c)}`).slice(0, 3).join(' · ') || 'Nothing waiting'}
          tone="warning"
          icon={<GraduationCap size={18} />}
        />
      </KPIGrid>

      <div className="rounded-2xl border" style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}>
        {/* Category tabs */}
        <div className="flex gap-1 overflow-x-auto border-b px-4" style={{ borderColor: 'var(--border)' }} role="tablist" aria-label="Approval categories">
          {[{ key: 'all' as const, label: 'All Approvals', n: total }, ...HUB_CATEGORIES.map((c) => ({ ...c, n: catCount(c.key) }))].map((c) => {
            const active = category === c.key;
            return (
              <button
                key={c.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setCategory(c.key);
                  setModuleId('all');
                }}
                className="-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-3 text-sm font-semibold transition-colors"
                style={{ borderColor: active ? 'var(--color-success)' : 'transparent', color: active ? 'var(--text-primary)' : 'var(--text-muted)' }}
              >
                {c.label}
                <span
                  className="rounded-full px-1.5 py-0.5 text-[11px] font-bold"
                  style={{ background: active ? 'var(--color-success-bg)' : 'var(--bg-subtle)', color: active ? 'var(--color-success)' : 'var(--text-secondary)' }}
                >
                  {c.n > 99 ? '99+' : c.n}
                </span>
              </button>
            );
          })}
        </div>

        {/* Module pills */}
        <div className="space-y-2 px-4 pt-4">
          <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Module page</div>
          <div className="flex flex-wrap gap-2">
            {[{ id: 'all', module: 'All Pending Modules' }, ...pills].map((p) => {
              const active = moduleId === p.id;
              const n = p.id === 'all' ? null : pendingOf(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setModuleId(p.id)}
                  aria-pressed={active}
                  className="inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition-colors"
                  style={
                    active
                      ? { background: 'var(--color-success)', borderColor: 'var(--color-success)', color: '#fff' }
                      : { borderColor: 'var(--border)', color: 'var(--text-secondary)', background: 'var(--bg-card)' }
                  }
                >
                  {p.module}
                  {n != null && <span>({n > 99 ? '99+' : n})</span>}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3 px-4 pt-4">
          <div>
            <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>{moduleSrc ? moduleSrc.module : 'All Pending Modules'}</div>
            <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {moduleSrc ? (
                <Link href={moduleSrc.href} className="inline-flex items-center gap-0.5 font-medium" style={{ color: 'var(--primary)' }}>
                  Open the {moduleSrc.module} page <ArrowUpRight size={12} aria-hidden="true" />
                </Link>
              ) : (
                'Pending requests from every module you approve. Pick a module above to see only its queue.'
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              className="form-control w-64"
              placeholder="Search employee, ID or details"
              aria-label="Search approvals"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {departments.length > 0 && (
              <select className="form-control w-44" aria-label="Department" value={department} onChange={(e) => setDepartment(e.target.value)}>
                <option value="">All Departments</option>
                {departments.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            )}
            <div className="inline-flex rounded-full border p-0.5" style={{ borderColor: 'var(--border)' }} role="group" aria-label="Sort">
              {SORTS.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  aria-pressed={sort === s.key}
                  onClick={() => setSort(s.key)}
                  className="rounded-full px-2.5 py-1 text-xs font-semibold"
                  style={sort === s.key ? { background: 'var(--color-success)', color: '#fff' } : { color: 'var(--text-secondary)' }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Count-only module: its approvals need inputs, so they stay on its own page */}
        {moduleSrc && !moduleSrc.actions && (
          <div className="mx-4 my-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3" style={{ borderColor: 'var(--border)', background: 'var(--bg-subtle)' }}>
            <div className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              <strong style={{ color: 'var(--text-primary)' }}>{pendingOf(moduleSrc.id)} pending.</strong> {moduleSrc.module} approvals need details you enter on its own page.
            </div>
            <Link href={moduleSrc.href} className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-sm font-semibold text-white" style={{ background: 'var(--primary)' }}>
              Open {moduleSrc.module} <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          </div>
        )}

        {/* Table (not for a count-only queue: its card above links to its page) */}
        {!(moduleSrc && !moduleSrc.list) && (<>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr className="border-y text-left text-xs font-semibold uppercase tracking-wide" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)', background: 'var(--bg-subtle)' }}>
                <th className="w-10 px-4 py-2.5">
                  <Checkbox
                    checked={allChecked}
                    onChange={(on) => {
                      setSelected((prev) => {
                        const next = new Set(prev);
                        for (const r of actionableShown) {
                          if (on) next.add(r.key);
                          else next.delete(r.key);
                        }
                        return next;
                      });
                    }}
                    aria-label="Select all shown"
                  />
                </th>
                <th className="px-3 py-2.5">Employee</th>
                <th className="px-3 py-2.5">Module</th>
                <th className="px-3 py-2.5">Summary</th>
                <th className="px-3 py-2.5">Submitted</th>
                <th className="px-3 py-2.5 text-right">Amount</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} className="border-b" style={{ borderColor: 'var(--border)' }}>
                    <td colSpan={8} className="px-4 py-3">
                      <div className="h-5 animate-pulse rounded" style={{ background: 'var(--bg-subtle)' }} />
                    </td>
                  </tr>
                ))
              ) : shown.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center" style={{ color: 'var(--text-muted)' }}>
                    {moduleSrc && !moduleSrc.list
                      ? `Open the ${moduleSrc.module} page to review these requests.`
                      : search || department
                        ? 'No requests match the filters.'
                        : countOnlyWaiting.length > 0 && !moduleSrc
                          ? 'Nothing to approve in this list — the requests below are handled on their own pages.'
                          : 'Nothing is waiting for your approval here.'}
                  </td>
                </tr>
              ) : (
                shown.map((r) => {
                  const src = sourceById.get(r.sourceId)!;
                  const when = submittedText(r.submittedAt);
                  return (
                    <tr key={r.key} className="border-b align-top transition-colors hover:bg-[var(--bg-hover)]" style={{ borderColor: 'var(--border)' }}>
                      <td className="px-4 py-3">
                        {src.actions ? (
                          <Checkbox checked={selected.has(r.key)} onChange={() => toggle(r.key)} aria-label={`Select ${r.employeeName}`} />
                        ) : null}
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>{r.employeeName}</div>
                        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{[r.employeeCode, r.department].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td className="px-3 py-3">
                        <span className="whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}>
                          {src.module}
                        </span>
                      </td>
                      <td className="max-w-[260px] px-3 py-3">
                        <div style={{ color: 'var(--text-primary)' }}>{r.summary}</div>
                        {r.detail && <div className="truncate text-xs" style={{ color: 'var(--text-muted)' }} title={r.detail}>{r.detail}</div>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <div style={{ color: 'var(--text-primary)' }}>{when.date}</div>
                        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{when.time}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-semibold" style={{ color: 'var(--text-primary)' }}>{r.amountText || '—'}</td>
                      <td className="px-3 py-3">
                        <span className="whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ background: 'var(--color-warning-bg)', color: 'var(--color-warning)' }}>
                          {r.stage}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          {src.actions ? (
                            <ApprovalActions
                              onApprove={() => quickApprove(r)}
                              onReject={() => setRejectFor(r)}
                              approving={busyKey === r.key}
                              disabled={busyKey !== null}
                            />
                          ) : (
                            <Link href={`${src.href}?open=${r.id}`} className="text-xs font-semibold" style={{ color: 'var(--primary)' }}>
                              Open
                            </Link>
                          )}
                          <button
                            type="button"
                            onClick={() => setDetail(r)}
                            aria-label={`View ${r.employeeName}'s request`}
                            className="rounded-lg p-1.5 hover:bg-[var(--bg-subtle)]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <Eye size={16} aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap justify-between gap-2 px-4 py-3 text-xs" style={{ color: 'var(--text-muted)' }}>
          <span>
            Showing {shown.length} request{shown.length === 1 ? '' : 's'} in {moduleSrc ? moduleSrc.module : 'All Pending Modules'}
          </span>
          <span>Click the eye button to open a request’s details.</span>
        </div>
        {!moduleSrc && countOnlyWaiting.length > 0 && (
          <div className="mx-4 mb-4 rounded-xl border px-4 py-3" style={{ borderColor: 'var(--border)', background: 'var(--bg-subtle)' }}>
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
              Also waiting — approved on their own pages
            </div>
            <div className="flex flex-wrap gap-2">
              {countOnlyWaiting.map((s) => (
                <Link
                  key={s.id}
                  href={s.href}
                  className="inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold"
                  style={{ borderColor: 'var(--border)', background: 'var(--bg-card)', color: 'var(--primary)' }}
                >
                  {s.module} ({pendingOf(s.id)}) <ArrowUpRight size={12} aria-hidden="true" />
                </Link>
              ))}
            </div>
          </div>
        )}
        </>)}
      </div>

      <ApprovalDetailModal
        row={detail ?? rejectFor}
        source={sourceById.get((detail ?? rejectFor)?.sourceId ?? '') ?? null}
        department={(detail ?? rejectFor) ? enriched.find((r) => r.key === (detail ?? rejectFor)!.key)?.department : undefined}
        onClose={() => {
          setDetail(null);
          setRejectFor(null);
        }}
        onDone={(row, outcome) => {
          toast.success(`${row.employeeName}: ${outcome}`);
          setDetail(null);
          setRejectFor(null);
          dropRows([row.key]);
          refreshCounts();
        }}
      />
      <BulkApprovalModal
        open={bulkOpen}
        rows={selectedRows}
        onRemove={(key) => toggle(key)}
        onClose={() => setBulkOpen(false)}
        onDone={(done, mode) => {
          if (done.length) toast.success(`${done.length} request${done.length === 1 ? '' : 's'} ${mode === 'approve' ? 'approved' : 'rejected'}`);
          dropRows(done);
          refreshCounts();
        }}
      />
    </div>
  );
}

export default function UnifiedApprovalsPage() {
  return (
    <Suspense>
      <UnifiedApprovalsInner />
    </Suspense>
  );
}
