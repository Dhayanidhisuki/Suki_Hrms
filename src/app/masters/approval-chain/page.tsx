/**
 * Approval Chain Configuration — one list of every approval flow in the app.
 * For each flow the admin sets Approver 1, Approver 2, … (any number): the
 * Reporting Manager, HR, or a role — and, optionally, one person holding that
 * role. A flow left blank keeps its built-in approvers, shown greyed in the
 * Approver columns; Edit / Add + start from them.
 * Stored in ApprovalChainConfig (module = flow code, one row per approver).
 */

'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import Link from 'next/link';
import { Button, KPICard, KPIGrid, PageHeader, SectionCard, StatusBadge, useToast, RowIconButton } from '@/components/ui';
import { APPROVAL_FLOWS, approvalPageFor, type ApprovalFlowDef } from '@/lib/approvalFlows';
import type { PendingItem } from '@/lib/approvalFlowAccess';

type ApproverType = 'REPORTING_MANAGER' | 'HR' | 'ROLE' | 'SPECIFIC_USER';

interface ChainRow {
  id: number;
  module: string;
  stageOrder: number;
  approverType: ApproverType;
  approverRoleId: number | null;
  approverUserId: number | null;
}

interface RoleOpt { id: number; code: string; name: string }
interface PersonOpt { userId: number; roleId: number | null; label: string; code: string | null; email: string }

/** One approver while editing: "who" = RM | HR | ROLE:<id>; person = userId or '' (anyone with the role). */
interface Draft { who: string; person: string }

const GROUPS = [...new Set(APPROVAL_FLOWS.map((f) => f.group))];

function toDraft(r: ChainRow): Draft {
  if (r.approverType === 'REPORTING_MANAGER') return { who: 'RM', person: '' };
  if (r.approverType === 'HR') return { who: 'HR', person: '' };
  return { who: r.approverRoleId ? `ROLE:${r.approverRoleId}` : 'HR', person: r.approverUserId ? String(r.approverUserId) : '' };
}

export default function ApprovalChainConfigPage() {
  const toast = useToast();
  const [rows, setRows] = useState<ChainRow[]>([]);
  const [roles, setRoles] = useState<RoleOpt[]>([]);
  const [people, setPeople] = useState<PersonOpt[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<ApprovalFlowDef | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = usePersistedState('search', '');
  // Live / Hold per flow, requests pending per flow, and the flows ticked for a bulk action.
  const [statuses, setStatuses] = useState<Record<string, 'LIVE' | 'HOLD'>>({});
  const [pending, setPending] = useState<Record<string, number>>({});
  // The flow whose "N pending" list is open, and that list.
  const [openPending, setOpenPending] = useState<string | null>(null);
  const [pendingList, setPendingList] = useState<{ code: string; total: number; data: PendingItem[] } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [switching, setSwitching] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [chainRes, peopleRes, statusRes] = await Promise.all([
        fetch('/api/masters/approval-chain'),
        fetch('/api/masters/approval-chain/people'),
        fetch('/api/masters/approval-chain/status'),
      ]);
      if (!chainRes.ok) throw new Error((await chainRes.json().catch(() => ({}))).error ?? 'Failed to load approval flows');
      setRows((await chainRes.json()).data ?? []);
      if (peopleRes.ok) {
        const j = await peopleRes.json();
        setRoles(j.roles ?? []);
        setPeople(j.people ?? []);
      }
      if (statusRes.ok) {
        const j = await statusRes.json();
        setStatuses(j.statuses ?? {});
        setPending(j.pending ?? {});
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load approval flows');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const roleName = useMemo(() => new Map(roles.map((r) => [r.id, r.name])), [roles]);
  const personName = useMemo(() => new Map(people.map((p) => [p.userId, p.code ? `${p.label} (${p.code})` : p.label])), [people]);
  const byFlow = useMemo(() => {
    const m = new Map<string, ChainRow[]>();
    for (const r of rows) m.set(r.module, [...(m.get(r.module) ?? []), r]);
    for (const list of m.values()) list.sort((a, b) => a.stageOrder - b.stageOrder);
    return m;
  }, [rows]);

  const describe = (r: ChainRow): string => {
    if (r.approverType === 'REPORTING_MANAGER') return 'Reporting Manager';
    if (r.approverType === 'HR') return 'HR';
    const role = r.approverRoleId ? roleName.get(r.approverRoleId) ?? 'Role' : null;
    if (r.approverType === 'SPECIFIC_USER') {
      const who = r.approverUserId ? personName.get(r.approverUserId) ?? `User #${r.approverUserId}` : '—';
      return role ? `${role} · ${who}` : who;
    }
    return role ? `${role} · anyone` : 'Role';
  };

  /** A built-in approver name → an editor row ('Reporting Manager', 'HR', or a role name). */
  const draftFromDefault = (name: string): Draft => {
    if (name === 'Reporting Manager') return { who: 'RM', person: '' };
    const role = roles.find((r) => r.name.toLowerCase() === name.toLowerCase());
    return role ? { who: `ROLE:${role.id}`, person: '' } : { who: 'HR', person: '' };
  };

  /** Open the editor on the flow's approvers — its built-in ones when none are set. `addOne` appends a new approver. */
  const openEdit = (flow: ApprovalFlowDef, addOne = false) => {
    const current = byFlow.get(flow.code) ?? [];
    const base = current.length ? current.map(toDraft) : flow.waitsUntilSet ? [] : flow.defaults.map(draftFromDefault);
    setDrafts(addOne ? [...base, { who: 'HR', person: '' }] : base);
    setEditing(flow);
  };

  const save = async (list: Draft[]) => {
    if (!editing) return;
    for (const [i, d] of list.entries()) {
      if (!d.who) {
        toast.error(`Approver ${i + 1}: choose who approves`);
        return;
      }
    }
    setSaving(true);
    try {
      const approvers = list.map((d) => {
        if (d.who === 'RM') return { approverType: 'REPORTING_MANAGER' as const };
        if (d.who === 'HR') return { approverType: 'HR' as const };
        const roleId = Number(d.who.slice(5));
        return d.person
          ? { approverType: 'SPECIFIC_USER' as const, approverRoleId: roleId, approverUserId: Number(d.person) }
          : { approverType: 'ROLE' as const, approverRoleId: roleId };
      });
      const res = await fetch('/api/masters/approval-chain', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ module: editing.code, approvers }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Save failed');
      toast.success(list.length ? `${editing.label}: ${list.length} approver${list.length === 1 ? '' : 's'} saved` : `${editing.label}: ${editing.waitsUntilSet ? 'no approvers — requests will wait' : 'back to built-in approvers'}`);
      setEditing(null);
      await fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  // Headcount Extension can't be Connected without an approver — with none it behaves as Blocked
  // (no approval needed; the headcount change applies at once).
  const statusOf = (code: string) =>
    code === 'RECRUIT_HEADCOUNT' && !(byFlow.get(code)?.length) ? 'HOLD' : (statuses[code] ?? 'LIVE');
  const toggle = (code: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });

  const setStatus = async (status: 'LIVE' | 'HOLD', codes: string[] = [...selected]) => {
    if (codes.length === 0) return;
    setSwitching(true);
    try {
      const res = await fetch('/api/masters/approval-chain/status', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ modules: codes, status }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Could not change the status');
      const updated: string[] = j.updated ?? [];
      const blocked: { label: string; pending: number }[] = j.blocked ?? [];
      if (updated.length) toast.success(`${updated.length} flow${updated.length === 1 ? '' : 's'} ${status === 'LIVE' ? 'connected' : 'blocked'}`);
      if (blocked.length) {
        toast.error(`Not blocked — requests still pending: ${blocked.map((b) => `${b.label} (${b.pending})`).join(', ')}. Clear them first.`);
      }
      const skipped: { label: string; reason: string }[] = j.skipped ?? [];
      if (skipped.length) toast.error(`Not connected — ${skipped.map((x) => `${x.label} ${x.reason}`).join(', ')}.`);
      setSelected((prev) => {
        const next = new Set(prev);
        for (const c of updated) next.delete(c);
        return next;
      });
      await fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not change the status');
    } finally {
      setSwitching(false);
    }
  };

  const q = search.trim().toLowerCase();
  const visibleFlows = (group: string) =>
    APPROVAL_FLOWS.filter((f) => f.group === group && (!q || f.label.toLowerCase().includes(q) || f.group.toLowerCase().includes(q)));
  const configuredCount = APPROVAL_FLOWS.filter((f) => (byFlow.get(f.code) ?? []).length > 0).length;
  const holdCount = APPROVAL_FLOWS.filter((f) => statusOf(f.code) === 'HOLD').length;
  const togglePending = async (code: string) => {
    if (openPending === code) {
      setOpenPending(null);
      return;
    }
    setOpenPending(code);
    setPendingList(null);
    try {
      const res = await fetch(`/api/masters/approval-chain/pending?module=${code}`);
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? 'Could not load pending requests');
      setPendingList({ code, total: j.total ?? 0, data: j.data ?? [] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not load pending requests');
      setOpenPending(null);
    }
  };

  const pendingTotal = Object.values(pending).reduce((a, n) => a + n, 0);
  const flowsWithPending = APPROVAL_FLOWS.filter((f) => (pending[f.code] ?? 0) > 0).length;
  const shownCodes = GROUPS.flatMap((g) => visibleFlows(g).map((f) => f.code));
  const allShownSelected = shownCodes.length > 0 && shownCodes.every((c) => selected.has(c));
  const approverCols = Math.max(2, ...APPROVAL_FLOWS.map((f) => (byFlow.get(f.code) ?? []).length || f.defaults.length));

  const cell = 'px-3 py-2.5 text-sm align-middle';
  const head = 'px-3 py-2.5 text-left text-xs font-semibold';

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Masters"
        title="Approval Chain Configuration"
        description="Every approval flow in one list. Set Approver 1, Approver 2 and more for a flow — Reporting Manager, HR, or a role (optionally one person in that role). Leave a flow blank to keep how it works today."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              <input
                type="checkbox"
                checked={allShownSelected}
                onChange={() => setSelected(allShownSelected ? new Set() : new Set(shownCodes))}
                aria-label="Select all approval flows"
              />
              Select all
            </label>
            <Button size="sm" variant="success" disabled={selected.size === 0 || switching} onClick={() => void setStatus('LIVE')}>
              Connect{selected.size ? ` (${selected.size})` : ''}
            </Button>
            <Button size="sm" variant="danger" disabled={selected.size === 0 || switching} onClick={() => void setStatus('HOLD')}>
              Block{selected.size ? ` (${selected.size})` : ''}
            </Button>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search flows…"
            aria-label="Search approval flows"
            className="form-control h-9 w-56 text-sm"
          />
          </div>
        }
      />

      <KPIGrid columns={4}>
        <KPICard label="Approval flows" value={String(APPROVAL_FLOWS.length)} subtitle={`${configuredCount} with approvers set`} tone="info" />
        <KPICard label="Connected" value={String(APPROVAL_FLOWS.length - holdCount)} subtitle="Approval page shown to approvers and admin" tone="success" />
        <KPICard label="Blocked" value={String(holdCount)} subtitle="Hidden from everyone · no new requests" tone="danger" />
        <KPICard label="Pending requests" value={String(pendingTotal)} subtitle={`Across ${flowsWithPending} flow${flowsWithPending === 1 ? '' : 's'} · block needs 0 pending`} tone="warning" />
      </KPIGrid>

      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
        <StatusBadge tone="success">Connected</StatusBadge> the approval page shows to that flow's approvers and admin.{' '}
        <StatusBadge tone="danger">Blocked</StatusBadge> the approval page is hidden from everyone (admin too), the employee entry is hidden and no new requests can be raised; a flow with pending requests can't be blocked.{' '}
        <span className="italic">Greyed</span> approvers are the built-in ones a flow uses until you set it. <strong>Overtime</strong> has none: it waits until you set its approvers, and changing them sends waiting days back to Approver 1.{' '}
        <strong>Headcount Extension</strong> is different: Connected = the extension waits for its approvers; Blocked (or no approvers) = no approval needed, it applies at once. It can only be connected once it has an approver.
      </p>

      {loading ? (
        <p className="py-10 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Loading approval flows…</p>
      ) : (
        GROUPS.map((group) => {
          const flows = visibleFlows(group);
          if (flows.length === 0) return null;
          return (
            <SectionCard
              key={group}
              title={group}
              count={flows.length}
              flush
              actions={(() => {
                // Module buttons act on the ticked flows of this module, or the whole module when none are ticked.
                const ticked = flows.filter((f) => selected.has(f.code)).map((f) => f.code);
                const target = ticked.length ? ticked : flows.map((f) => f.code);
                const suffix = ticked.length ? ` (${ticked.length})` : ' all';
                return (
                  <div className="flex gap-2">
                    <Button size="xs" variant="success" disabled={switching} onClick={() => void setStatus('LIVE', target)}>Connect{suffix}</Button>
                    <Button size="xs" variant="danger" disabled={switching} onClick={() => void setStatus('HOLD', target)}>Block{suffix}</Button>
                  </div>
                );
              })()}
            >
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b" style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)', backgroundColor: 'var(--bg-subtle)' }}>
                      <th className={`${head} w-10`}>
                        <input
                          type="checkbox"
                          aria-label={`Select all ${group} flows`}
                          checked={flows.every((f) => selected.has(f.code))}
                          onChange={() =>
                            setSelected((prev) => {
                              const next = new Set(prev);
                              const all = flows.every((f) => next.has(f.code));
                              for (const f of flows) {
                                if (all) next.delete(f.code);
                                else next.add(f.code);
                              }
                              return next;
                            })
                          }
                        />
                      </th>
                      <th className={head}>Approval flow</th>
                      <th className={head}>Status</th>
                      {Array.from({ length: approverCols }, (_, i) => (
                        <th key={i} className={head}>Approver {i + 1}</th>
                      ))}
                      <th className={head}>Add</th>
                      <th className={`${head} text-right`}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {flows.map((f) => {
                      const chain = byFlow.get(f.code) ?? [];
                      const blank = <span style={{ color: 'var(--text-muted)' }}>—</span>;
                      return (
                        <Fragment key={f.code}>
                        <tr
                          className="border-b last:border-b-0"
                          style={{ borderColor: 'var(--border-main)', backgroundColor: statusOf(f.code) === 'HOLD' ? 'color-mix(in srgb, var(--color-danger) 5%, transparent)' : undefined }}
                        >
                          <td className={`${cell} w-10`}>
                            <input type="checkbox" checked={selected.has(f.code)} onChange={() => toggle(f.code)} aria-label={`Select ${f.label}`} />
                          </td>
                          <td className={cell}>
                            {/* The flow name opens the page where its approvers act. */}
                            {approvalPageFor(f.code) ? (
                              <Link href={approvalPageFor(f.code)!} className="font-medium hover:underline" style={{ color: 'var(--primary)' }} title={`Open the ${f.label} approval page`}>
                                {f.label}
                              </Link>
                            ) : (
                              <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{f.label}</span>
                            )}
                          </td>
                          <td className={cell}>
                            {statusOf(f.code) === 'HOLD' ? <StatusBadge tone="danger">Blocked</StatusBadge> : <StatusBadge tone="success">Connected</StatusBadge>}
                            {/* Every flow whose requests are counted shows its pending total, 0 included. */}
                            {pending[f.code] != null &&
                              (pending[f.code] > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => togglePending(f.code)}
                                  aria-expanded={openPending === f.code}
                                  className="ml-2 text-[11px] font-semibold underline-offset-2 hover:underline"
                                  style={{ color: 'var(--color-warning)' }}
                                  title="Show the requests waiting for a decision — the flow can't be blocked until they are cleared"
                                >
                                  {pending[f.code].toLocaleString('en-IN')} pending {openPending === f.code ? '▴' : '▾'}
                                </button>
                              ) : (
                                <span className="ml-2 text-[11px]" style={{ color: 'var(--text-muted)' }} title="Nothing waiting for a decision">
                                  0 pending
                                </span>
                              ))}
                          </td>
                          {Array.from({ length: approverCols }, (_, i) =>
                            chain.length ? (
                              <td key={i} className={cell}>{chain[i] ? describe(chain[i]) : blank}</td>
                            ) : f.waitsUntilSet ? (
                              <td key={i} className={cell} style={{ color: 'var(--color-warning)' }}>{i === 0 ? 'Not set — waits' : blank}</td>
                            ) : (
                              <td key={i} className={`${cell} italic`} style={{ color: 'var(--text-muted)' }} title="Built-in approver — not set on this page yet">
                                {f.defaults[i] ?? '—'}
                              </td>
                            )
                          )}
                          <td className={cell}>
                            <button
                              type="button"
                              onClick={() => openEdit(f, true)}
                              className="rounded-md border px-2.5 py-1 text-xs font-semibold transition hover:bg-[var(--bg-hover)]"
                              style={{ borderColor: 'var(--border-main)', color: 'var(--primary)' }}
                              title={`Add Approver ${(chain.length || (f.waitsUntilSet ? 0 : f.defaults.length)) + 1}`}
                            >
                              Add +
                            </button>
                          </td>
                          <td className={`${cell} text-right`}>
                            <RowIconButton kind="edit" onClick={() => openEdit(f)} />
                          </td>
                        </tr>
                        {openPending === f.code && (
                          <tr className="border-b" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                            <td colSpan={approverCols + 5} className="px-4 py-3">
                              <PendingList flow={f} list={pendingList?.code === f.code ? pendingList : null} />
                            </td>
                          </tr>
                        )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          );
        })
      )}

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.45)' }} onClick={() => !saving && setEditing(null)}>
          <div
            className="w-full max-w-2xl space-y-4 rounded-xl border p-5 shadow-xl"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>{editing.label} — approvers</h2>
              <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                Approvals go in order: Approver 1, then Approver 2, and so on. Pick a role and leave the person empty to let anyone in that role approve. {editing.waitsUntilSet ? 'There are no built-in approvers: requests wait until you add one.' : `Built-in: ${editing.defaults.join(' → ')}.`}{' '}
                {editing.wired
                  ? 'This flow uses the approvers you save here straight away.'
                  : 'This flow keeps its built-in approvers for now; what you save here is kept and used once the flow is wired to this page.'}
              </p>
            </div>

            <div className="space-y-2">
              {drafts.map((d, i) => {
                const roleId = d.who.startsWith('ROLE:') ? Number(d.who.slice(5)) : null;
                const inRole = roleId ? people.filter((p) => p.roleId === roleId) : [];
                return (
                  <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg border p-2.5" style={{ borderColor: 'var(--border-main)' }}>
                    <span className="w-24 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Approver {i + 1}</span>
                    <select
                      value={d.who}
                      onChange={(e) => setDrafts((prev) => prev.map((x, j) => (j === i ? { who: e.target.value, person: '' } : x)))}
                      aria-label={`Approver ${i + 1} role`}
                      className="form-control h-9 w-56 text-sm"
                    >
                      <option value="RM">Reporting Manager</option>
                      <option value="HR">HR (anyone who can approve)</option>
                      <optgroup label="Role">
                        {roles.map((r) => (
                          <option key={r.id} value={`ROLE:${r.id}`}>{r.name}</option>
                        ))}
                      </optgroup>
                    </select>
                    {roleId ? (
                      <select
                        value={d.person}
                        onChange={(e) => setDrafts((prev) => prev.map((x, j) => (j === i ? { ...x, person: e.target.value } : x)))}
                        aria-label={`Approver ${i + 1} employee`}
                        className="form-control h-9 w-64 text-sm"
                      >
                        <option value="">Anyone with this role</option>
                        {inRole.map((p) => (
                          <option key={p.userId} value={p.userId}>{p.code ? `${p.label} (${p.code})` : p.label}</option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        {d.who === 'RM' ? "The employee's own reporting manager" : 'Anyone holding the approve permission'}
                      </span>
                    )}
                    {roleId && inRole.length === 0 && (
                      <span className="text-[11px]" style={{ color: 'var(--color-warning)' }}>No active login has this role yet</span>
                    )}
                    <button
                      type="button"
                      onClick={() => setDrafts((prev) => prev.filter((_, j) => j !== i))}
                      aria-label={`Remove approver ${i + 1}`}
                      className="ml-auto rounded-md px-2 py-1 text-xs font-semibold hover:bg-[var(--bg-hover)]"
                      style={{ color: 'var(--color-danger)' }}
                    >
                      Remove
                    </button>
                  </div>
                );
              })}
              {drafts.length === 0 && (
                <p className="rounded-lg border border-dashed p-3 text-xs" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
                  {editing.waitsUntilSet
                    ? 'No approvers — requests will wait until you add one.'
                    : `No approvers — this flow will keep its built-in approvers (${editing.defaults.join(' → ')}).`}
                </p>
              )}
              <Button size="sm" variant="secondary" onClick={() => setDrafts((prev) => [...prev, { who: 'HR', person: '' }])} disabled={drafts.length >= 10}>
                + Add approver
              </Button>
            </div>

            <div className="flex flex-wrap justify-between gap-2 border-t pt-3" style={{ borderColor: 'var(--border-main)' }}>
              <Button variant="ghost" onClick={() => void save([])} disabled={saving}>{editing.waitsUntilSet ? 'Clear (requests wait)' : 'Clear (use built-in)'}</Button>
              <div className="flex gap-2">
                <Button onClick={() => setEditing(null)} disabled={saving}>Cancel</Button>
                <Button variant="primary" onClick={() => void save(drafts)} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** The requests waiting in one flow, opened from its "N pending". */
function PendingList({ flow, list }: { flow: ApprovalFlowDef; list: { total: number; data: PendingItem[] } | null }) {
  if (!list) return <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Loading pending requests…</p>;
  const page = approvalPageFor(flow.code);
  const th = 'px-3 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide';
  const td = 'px-3 py-1.5 text-xs';
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
          {flow.label} — {list.total.toLocaleString('en-IN')} waiting
          {list.data.length < list.total && (
            <span className="font-normal" style={{ color: 'var(--text-muted)' }}> · newest {list.data.length} shown</span>
          )}
        </p>
        {page && (
          <Link href={page} className="text-xs font-semibold hover:underline" style={{ color: 'var(--primary)' }}>
            Open approval page →
          </Link>
        )}
      </div>
      <div className="max-h-72 overflow-auto rounded-md border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
        <table className="w-full">
          <thead className="sticky top-0" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
            <tr>
              <th className={th}>#</th>
              <th className={th}>Employee / request</th>
              <th className={th}>For</th>
              <th className={th}>Status</th>
              <th className={th}>Details</th>
              <th className={th}>Raised on</th>
            </tr>
          </thead>
          <tbody>
            {list.data.map((r, i) => (
              <tr key={`${r.id}-${i}`} className="border-t" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                <td className={td} style={{ color: 'var(--text-muted)' }}>{i + 1}</td>
                <td className={td}>{r.who ?? `#${r.id}`}</td>
                <td className={td}>{r.date ?? '—'}</td>
                <td className={td}>{r.status ? <StatusBadge tone="warning">{r.status.replace(/_/g, ' ')}</StatusBadge> : '—'}</td>
                <td className={`${td} max-w-xs truncate`} title={r.detail ?? undefined}>{r.detail ?? '—'}</td>
                <td className={td}>{r.raisedAt ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
