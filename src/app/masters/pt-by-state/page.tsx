'use client';

/**
 * Professional Tax › By state (Masters redesign 2026-11-28). A view over the
 * two existing masters, joined the way payroll joins them: a current State PT
 * Config row links a state to a PT slab code (config.slabCode → slab.code).
 *
 * Writes go only through the existing APIs, as the same records HR would make
 * by hand on the "All PT slabs" and "State PT Configs" tabs:
 *  - "+ Add state": POST a PT slab, then POST a state link to its code with the
 *    same Effective From. If the link fails, the new slab is turned off again
 *    with the slab API's own DELETE (a soft deactivate).
 *  - "Remove from state": DELETE the state link (soft deactivate, kept as history).
 * There is no "add another slab to this state": payroll uses one link per
 * state, and a slab code can only have one row at a time, so a second link
 * would not add a band — it would make the state's PT ambiguous.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { FormModal, ConfirmDialog, useToast, type FieldDef } from '@/components/ui';
import { codeField } from '@/components/ui/codeField';
import { getSlabStatus, type SlabRecord } from '@/components/SlabPage';
import { useMastersPermissions } from '@/hooks/useMastersPermissions';
import { WithSide, PlainWords, Bands, Card, inr } from '@/components/masters-ui/SideCards';

type PtSlab = SlabRecord & { minSalary: number | string; maxSalary: number | string | null; monthlyAmount: number | string };
type StateLink = SlabRecord & { state: string; slabCode: string };

const SLAB_API = '/api/masters/professional-tax-slabs';
const LINK_API = '/api/masters/state-pt-configs';

const STATUS_STYLE: Record<ReturnType<typeof getSlabStatus>, { bg: string; fg: string; label: string }> = {
  current: { bg: 'var(--color-success-bg)', fg: 'var(--color-success-text)', label: 'Current' },
  upcoming: { bg: 'var(--primary-light)', fg: 'var(--primary)', label: 'Upcoming' },
  expired: { bg: 'var(--bg-subtle)', fg: 'var(--text-muted)', label: 'Expired' },
  inactive: { bg: 'var(--color-danger-bg)', fg: 'var(--color-danger-text)', label: 'Inactive' },
};

function fmtDay(v: unknown): string {
  const s = String(v ?? '').slice(0, 10);
  if (!s) return '—';
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

const money = (v: unknown) => Number(v).toLocaleString('en-IN');
const sameState = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** A state may only get a new link when nothing is in force or coming for it. */
function hasLiveLink(links: StateLink[], state: string) {
  return links.some((c) => sameState(c.state, state) && ['current', 'upcoming'].includes(getSlabStatus(c)));
}

const ADD_STATE_FIELDS: FieldDef[] = [
  { name: 'state', label: 'State', type: 'text', required: true, placeholder: 'e.g. Karnataka', helpText: 'Spell it exactly as on the Units master — payroll matches the unit’s state.' },
  codeField({ label: 'Slab code' }),
  { name: 'minSalary', label: 'Salary from', type: 'number', required: true, step: '0.01', min: 0 },
  { name: 'maxSalary', label: 'Salary to', type: 'number', step: '0.01', min: 0, helpText: 'Leave blank for no upper limit' },
  { name: 'monthlyAmount', label: 'Monthly PT', type: 'number', required: true, step: '0.01', min: 0 },
  { name: 'effectiveFrom', label: 'Effective From', type: 'date', required: true },
];

async function errorOf(res: Response, fallback: string): Promise<string> {
  const j = await res.json().catch(() => null);
  return j?.error ?? fallback;
}

export default function PtByStatePage() {
  const toast = useToast();
  const { masters, loading: permsLoading, error: permsError } = useMastersPermissions();
  const canEdit = permsLoading || permsError ? false : (masters?.statutory ?? false);

  const [slabs, setSlabs] = useState<PtSlab[]>([]);
  const [links, setLinks] = useState<StateLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [partial, setPartial] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<{ link: StateLink; slabCode: string } | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [rs, rl] = await Promise.all([fetch(`${SLAB_API}?page=1&limit=500`), fetch(`${LINK_API}?page=1&limit=500`)]);
      if (!rs.ok || !rl.ok) throw new Error('Failed to fetch');
      const js = await rs.json();
      const jl = await rl.json();
      setSlabs(js.data ?? []);
      setLinks(jl.data ?? []);
      setPartial((js.pagination?.totalPages ?? 1) > 1 || (jl.pagination?.totalPages ?? 1) > 1);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { fetchData(); }, [fetchData]);

  // States with a link in force today, and their links.
  const states = useMemo(() => {
    const map = new Map<string, StateLink[]>();
    for (const c of links) {
      if (getSlabStatus(c) !== 'current') continue;
      map.set(c.state, [...(map.get(c.state) ?? []), c]);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([state, ls]) => ({ state, links: ls }));
  }, [links]);

  const selected = states.find((s) => s.state === picked) ?? states[0];
  const codes = useMemo(() => new Set(selected?.links.map((l) => l.slabCode) ?? []), [selected]);
  const rows = useMemo(
    () =>
      slabs
        .filter((s) => codes.has(s.code))
        .sort((a, b) => Number(a.minSalary) - Number(b.minSalary) || String(b.effectiveFrom).localeCompare(String(a.effectiveFrom))),
    [slabs, codes],
  );
  const currentRows = rows.filter((s) => getSlabStatus(s) === 'current');
  const slabCount = (ls: StateLink[]) => slabs.filter((s) => ls.some((l) => l.slabCode === s.code) && getSlabStatus(s) === 'current').length;

  const addState = async (values: Record<string, string | number | boolean>) => {
    if (!canEdit) throw new Error('You do not have permission to edit this.');
    const state = String(values.state ?? '').trim();
    const effectiveFrom = String(values.effectiveFrom ?? '').slice(0, 10);
    if (!state) throw new Error('Type the state.');
    if (hasLiveLink(links, state)) {
      throw new Error(`${state} already has a PT slab in force or coming up. Change it on the State PT Configs tab.`);
    }
    // 1) the slab — the same body the "All PT slabs" form sends.
    const slabBody = {
      code: values.code === '' ? null : values.code,
      minSalary: values.minSalary,
      maxSalary: values.maxSalary === '' ? null : values.maxSalary,
      monthlyAmount: values.monthlyAmount,
      effectiveFrom,
      effectiveTo: null,
      isActive: true,
    };
    const r1 = await fetch(SLAB_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(slabBody) });
    if (!r1.ok) throw new Error(await errorOf(r1, 'Could not save the slab'));
    const slab: PtSlab = await r1.json();
    // 2) the state link — the same body the "State PT Configs" form sends.
    const linkBody = { code: null, state, slabCode: slab.code, effectiveFrom, effectiveTo: null, isActive: true };
    const r2 = await fetch(LINK_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(linkBody) });
    if (!r2.ok) {
      const why = await errorOf(r2, 'Could not link the slab to the state');
      const back = await fetch(`${SLAB_API}/${slab.id}`, { method: 'DELETE' });
      fetchData();
      throw new Error(
        back.ok
          ? `${why}. The new slab ${slab.code} was turned off again (it shows as Inactive on All PT slabs).`
          : `${why}. The new slab ${slab.code} could not be turned off — please deactivate it on All PT slabs.`,
      );
    }
    setPicked(state);
    fetchData();
    toast.success(`${state} added with slab ${slab.code}.`);
  };

  const removeLink = async () => {
    if (!canEdit || !removing) return;
    const res = await fetch(`${LINK_API}/${removing.link.id}`, { method: 'DELETE' });
    setRemoving(null);
    if (!res.ok) {
      toast.error(await errorOf(res, 'Could not remove'));
      return;
    }
    fetchData();
    toast.success(`${removing.slabCode} removed from ${removing.link.state}.`);
  };

  const openWidth = (() => {
    const w = currentRows.filter((s) => s.maxSalary != null).map((s) => Number(s.maxSalary) - Number(s.minSalary));
    return w.length ? w.reduce((a, b) => a + b, 0) / w.length : 1;
  })();

  const side = selected ? (
    <PlainWords
      title={`${selected.state} in plain words`}
      items={[
        ...currentRows.map((s) => {
          const from = inr(Number(s.minSalary));
          const range = s.maxSalary == null ? `above ${from}` : `from ${from} to ${inr(Number(s.maxSalary))}`;
          return Number(s.monthlyAmount) === 0 ? `No PT ${range}.` : `${inr(Number(s.monthlyAmount))} a month ${range}.`;
        }),
        'Picked by the month’s gross pay, for employees marked PT applicable whose unit is in this state.',
      ]}
    />
  ) : (
    <PlainWords items={['A state with no link here uses all PT slabs.']} />
  );

  const addButton = canEdit && (
    <button
      type="button"
      onClick={() => setAdding(true)}
      className="rounded-lg px-4 py-2 text-sm font-medium text-white transition hover:opacity-90"
      style={{ backgroundColor: 'var(--primary)' }}
    >
      + Add state
    </button>
  );

  return (
    <WithSide side={side}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>Professional Tax by state</h1>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Pick a state to see its slabs.</p>
          </div>
          {addButton}
        </div>

        {partial && (
          <p className="text-xs" style={{ color: 'var(--color-warning-text)' }}>Only the first 500 slabs and links are shown here; see the other two tabs for all of them.</p>
        )}

        {loading && states.length === 0 ? (
          <Card><p className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</p></Card>
        ) : states.length === 0 ? (
          <Card>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              No state has a PT slab linked today, so payroll uses all PT slabs for everyone.
            </p>
          </Card>
        ) : (
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
            <div className="min-w-0 rounded-xl border p-2" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
              {states.map((s) => {
                const on = s.state === selected?.state;
                const n = slabCount(s.links);
                return (
                  <button
                    key={s.state}
                    type="button"
                    onClick={() => setPicked(s.state)}
                    className="block w-full rounded-lg px-3 py-2 text-left"
                    style={{ backgroundColor: on ? 'var(--primary-light)' : 'transparent' }}
                  >
                    <span className="block truncate text-sm font-medium" style={{ color: on ? 'var(--primary)' : 'var(--text-primary)' }}>{s.state}</span>
                    <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>{n} slab{n === 1 ? '' : 's'}</span>
                  </button>
                );
              })}
            </div>

            {selected && (
              <Card
                className="min-w-0"
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-base">{selected.state}</span>
                    <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success-text)' }}>
                      Current · from {fmtDay([...selected.links].sort((a, b) => String(a.effectiveFrom).localeCompare(String(b.effectiveFrom)))[0]?.effectiveFrom)}
                    </span>
                  </span>
                }
              >
                {selected.links.length > 1 && (
                  <p className="mb-3 rounded-lg px-3 py-2 text-xs" style={{ backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning-text)' }}>
                    {selected.state} has {selected.links.length} links in force ({selected.links.map((l) => l.code).join(', ')}). Payroll uses only one link per state — keep one and remove the others.
                  </p>
                )}
                <Bands
                  bands={currentRows.map((s) => ({
                    label: `${s.maxSalary == null ? `${money(s.minSalary)} +` : `${money(s.minSalary)}–${money(s.maxSalary)}`} · ${inr(Number(s.monthlyAmount))}`,
                    weight: (s.maxSalary == null ? openWidth : Number(s.maxSalary) - Number(s.minSalary)) / 1000,
                  }))}
                />
                {rows.length === 0 ? (
                  <p className="mt-3 text-sm" style={{ color: 'var(--text-muted)' }}>
                    The linked slab code ({[...codes].join(', ')}) has no slab row. Add it on All PT slabs.
                  </p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[640px] text-sm">
                      <thead>
                        <tr className="text-left text-xs" style={{ color: 'var(--text-muted)' }}>
                          {['Slab', 'Salary from', 'Salary to', 'Monthly PT', 'From', 'To', 'Status', ''].map((h, i) => (
                            <th key={i} className="border-b px-2 py-2 font-medium" style={{ borderColor: 'var(--border-main)' }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((s) => {
                          const st = STATUS_STYLE[getSlabStatus(s)];
                          const link = selected.links.find((l) => l.slabCode === s.code);
                          return (
                            <tr key={s.id} style={{ color: 'var(--text-primary)' }}>
                              <td className="border-b px-2 py-2 font-medium" style={{ borderColor: 'var(--border-main)' }}>{s.code}</td>
                              <td className="border-b px-2 py-2" style={{ borderColor: 'var(--border-main)' }}>{money(s.minSalary)}</td>
                              <td className="border-b px-2 py-2" style={{ borderColor: 'var(--border-main)' }}>{s.maxSalary == null ? 'No limit' : money(s.maxSalary)}</td>
                              <td className="border-b px-2 py-2" style={{ borderColor: 'var(--border-main)' }}>{inr(Number(s.monthlyAmount))}</td>
                              <td className="whitespace-nowrap border-b px-2 py-2" style={{ borderColor: 'var(--border-main)' }}>{fmtDay(s.effectiveFrom)}</td>
                              <td className="whitespace-nowrap border-b px-2 py-2" style={{ borderColor: 'var(--border-main)' }}>{s.effectiveTo ? fmtDay(s.effectiveTo) : 'Current'}</td>
                              <td className="border-b px-2 py-2" style={{ borderColor: 'var(--border-main)' }}>
                                <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: st.bg, color: st.fg }}>{st.label}</span>
                              </td>
                              <td className="whitespace-nowrap border-b px-2 py-2 text-right text-xs" style={{ borderColor: 'var(--border-main)' }}>
                                {canEdit && (
                                  <>
                                    <Link href="/masters/professional-tax-slabs" className="mr-3 hover:underline" style={{ color: 'var(--primary)' }}>Edit</Link>
                                    {link && (
                                      <button type="button" onClick={() => setRemoving({ link, slabCode: s.code })} className="hover:underline" style={{ color: 'var(--color-danger-text)' }}>
                                        Remove from state
                                      </button>
                                    )}
                                  </>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                <p className="mt-3 text-xs" style={{ color: 'var(--text-muted)' }}>
                  A state uses one PT slab code at a time. To point {selected.state} at a different slab, change its link on the{' '}
                  <Link href="/masters/state-pt-configs" className="underline" style={{ color: 'var(--primary)' }}>State PT Configs</Link> tab.
                </p>
              </Card>
            )}
          </div>
        )}
      </div>

      <FormModal
        title="Add state"
        fields={ADD_STATE_FIELDS}
        initialValues={{}}
        isOpen={adding}
        onClose={() => setAdding(false)}
        onSubmit={addState}
        submitLabel="Add state"
        layout="two-column"
      />
      <ConfirmDialog
        title="Remove from state"
        message={
          removing
            ? `Remove ${removing.slabCode} from ${removing.link.state}? This turns off the link ${removing.link.code} (it stays on State PT Configs as Inactive). The slab itself is kept.`
            : ''
        }
        confirmLabel="Remove"
        isOpen={removing !== null}
        onConfirm={removeLink}
        onClose={() => setRemoving(null)}
      />
    </WithSide>
  );
}
