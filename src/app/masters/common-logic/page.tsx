/**
 * Masters > Common Logic — Gross % Split (KUN BRD review, 2026-09-10).
 *
 * One row per active `earning` component in this company's Salary
 * Components catalog, each with a fixed "% of Gross" and an Active toggle.
 * Edited inline and saved as one batch (PUT /api/masters/gross-split-rules)
 * rather than per-row modals — this is a small settings table, not a
 * repeatable master list.
 *
 * Salary Revision, offers and appointment letters split the gross by these
 * percentages, so the active ones must add up to 100% to be saved.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { Checkbox, PageHeader, useToast } from '@/components/ui';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { WithSide, PlainWords, inr } from '@/components/masters-ui/SideCards';

/** Split bar segment colours — theme tokens, so it follows the company colour. */
const SPLIT_COLOURS = ['var(--primary)', 'var(--color-success)', 'var(--color-warning)', 'var(--color-info, var(--primary))', 'var(--color-danger)', 'var(--text-muted)'];

interface Row {
  salaryComponentId: number;
  code: string;
  name: string;
  percentOfGross: string | null; // Decimal serializes as a string
  isActive: boolean;
  ruleId: number | null;
}

interface ApiResponse {
  data: Row[];
  totalPercent: number;
}

export default function CommonLogicPage() {
  const toast = useToast();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Local edit state — keyed by salaryComponentId so unsaved edits survive a
  // re-render without needing to touch `rows` until Save succeeds.
  const [percents, setPercents] = useState<Record<number, string>>({});
  const [actives, setActives] = useState<Record<number, boolean>>({});

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/masters/gross-split-rules');
      if (!res.ok) throw new Error('Failed to fetch');
      const json: ApiResponse = await res.json();
      setRows(json.data);
      setPercents(Object.fromEntries(json.data.map((r) => [r.salaryComponentId, r.percentOfGross ?? ''])));
      setActives(Object.fromEntries(json.data.map((r) => [r.salaryComponentId, r.isActive])));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchData();
  }, [fetchData]);

  const totalPercent = useMemo(
    () =>
      Math.round(
        rows.reduce((sum, r) => sum + (actives[r.salaryComponentId] ? Number(percents[r.salaryComponentId] || 0) : 0), 0) * 100
      ) / 100,
    [rows, percents, actives]
  );

  // All blank is allowed: a company that does not use the split.
  const balanced = totalPercent === 100 || totalPercent === 0;

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/masters/gross-split-rules', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rules: rows.map((r) => ({
            salaryComponentId: r.salaryComponentId,
            percentOfGross: percents[r.salaryComponentId] === '' ? 0 : Number(percents[r.salaryComponentId]),
            isActive: actives[r.salaryComponentId] ?? true,
          })),
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error ?? 'Save failed');
      }
      toast.success('Saved.');
      fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  // Look only (Masters redesign 2026-11-28): the split bar and the side card
  // read the same unsaved edit state the Total line uses.
  const activeSplit = rows
    .filter((r) => actives[r.salaryComponentId] !== false && Number(percents[r.salaryComponentId] || 0) > 0)
    .map((r) => ({ id: r.salaryComponentId, name: r.name, pct: Number(percents[r.salaryComponentId] || 0) }));
  const sample = 30000;
  const side = rows.length === 0 ? undefined : (
    <PlainWords
      items={[
        activeSplit.length > 0
          ? `${inr(sample)} gross → ${activeSplit.map((s) => `${s.name} ${inr((sample * s.pct) / 100)}`).join(', ')}.`
          : 'No split set: every earning is entered per employee.',
        totalPercent === 0
          ? 'All at 0% switches the split off.'
          : balanced
            ? 'The active rows add up to 100%, so this can be saved.'
            : `The active rows add up to ${totalPercent}%. Make it 100% (or 0% to switch off) to save.`,
        'Salary Revision, offers and appointment letters split the gross by these %.',
        'An unticked row is left out of the split.',
      ]}
    />
  );

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Payroll & Statutory" />
      <PageHeader
        title="Common Logic"
        description="Gross % Split — the fixed percentage of Gross Salary each earning component is entitled to (e.g. Basic 40%, HRA 20%)."
      />

      {loading ? (
        <div className="card p-6 text-sm" style={{ color: 'var(--text-muted)' }}>
          Loading...
        </div>
      ) : rows.length === 0 ? (
        <div className="card p-6 text-sm" style={{ color: 'var(--text-muted)' }}>
          No active earning components found in{' '}
          <Link href="/masters/salary-components" className="hover:underline" style={{ color: 'var(--primary)' }}>
            Salary Components
          </Link>
          . Add earning components there first, then come back here to set their Gross % split.
        </div>
      ) : (
        <WithSide side={side}>
        <div className="card overflow-hidden">
          <div className="space-y-2 p-4">
            <div>
              <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>How gross is split</div>
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                One row per active earning. The total must be 100% (or 0% to switch off).
              </div>
            </div>
            {activeSplit.length > 0 && (
              <div className="flex h-9 overflow-hidden rounded-lg text-[11px] font-medium text-white" aria-label="Gross split">
                {activeSplit.map((s, i) => (
                  <div
                    key={s.id}
                    className="flex min-w-0 items-center justify-center px-1.5"
                    style={{ flex: s.pct, backgroundColor: SPLIT_COLOURS[i % SPLIT_COLOURS.length], borderRight: '2px solid var(--bg-card)' }}
                    title={`${s.name} ${s.pct}%`}
                  >
                    <span className="truncate">{s.name} {s.pct}%</span>
                  </div>
                ))}
                {totalPercent < 100 && (
                  <div
                    className="flex min-w-0 items-center justify-center px-1.5"
                    style={{ flex: 100 - totalPercent, backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
                    title={`Not split ${Math.round((100 - totalPercent) * 100) / 100}%`}
                  >
                    <span className="truncate">Not split {Math.round((100 - totalPercent) * 100) / 100}%</span>
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                  {['Code', 'Component', '% of Gross', 'Active'].map((h) => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.salaryComponentId} style={{ borderTop: '1px solid var(--border-main)' }}>
                    <td className="px-4 py-3 font-medium" style={{ color: 'var(--text-primary)' }}>
                      {r.code}
                    </td>
                    <td className="px-4 py-3" style={{ color: 'var(--text-primary)' }}>
                      {r.name}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="0.01"
                          value={percents[r.salaryComponentId] ?? ''}
                          onChange={(e) => setPercents((p) => ({ ...p, [r.salaryComponentId]: e.target.value }))}
                          disabled={actives[r.salaryComponentId] === false}
                          className="w-24 rounded-lg border px-2 py-1.5 text-sm disabled:opacity-50"
                          style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
                        />
                        <span style={{ color: 'var(--text-muted)' }}>%</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Checkbox
                        checked={actives[r.salaryComponentId] ?? true}
                        onChange={(c) => setActives((a) => ({ ...a, [r.salaryComponentId]: c }))}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr style={{ borderTop: '2px solid var(--border-main)', backgroundColor: 'var(--bg-hover)' }}>
                  <td className="px-4 py-3 font-semibold" colSpan={2} style={{ color: 'var(--text-primary)' }}>
                    Total
                  </td>
                  <td className="px-4 py-3 font-semibold" colSpan={2}>
                    <span
                      className="rounded-full px-2.5 py-1 text-xs font-medium"
                      style={{
                        backgroundColor: balanced ? 'var(--color-success-bg)' : 'var(--color-warning-bg)',
                        color: balanced ? 'var(--color-success)' : 'var(--color-warning)',
                      }}
                    >
                      {totalPercent}% {balanced ? '' : '(active components must add up to 100% to save)'}
                    </span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="flex justify-end border-t p-4" style={{ borderColor: 'var(--border-main)' }}>
            <button
              onClick={handleSave}
              disabled={saving || !balanced}
              className="rounded-lg px-4 py-2 text-sm font-medium text-white transition hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: 'var(--primary)' }}
            >
              {saving ? 'Saving...' : 'Save'}
            </button>
          </div>
        </div>
        </WithSide>
      )}
    </div>
  );
}
