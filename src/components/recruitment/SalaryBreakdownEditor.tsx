'use client';

/**
 * Salary breakdown editor (docs/RECRUITMENT_AUTO_OPENINGS_PLAN_2026-11-13.md, Chart 3)
 * — used on a job opening and on an applicant's draft salary. Talks to an
 * endpoint that follows src/lib/recruitment/salary-api.ts:
 *
 *   - Monthly gross + Apply → every component re-split by the Gross % Split master.
 *   - Pencil on a component → type the amount → Save → a dialog asks:
 *       Adjust other components (gross stays the same) or Increase / Reduce gross,
 *     showing what each option gives. Cancel puts the old value back.
 *   - Employer PF / ESI, monthly CTC and annual CTC follow every change.
 */

import { useEffect, useState } from 'react';
import { Check, Pencil, X } from 'lucide-react';
import { Button, OverlayModal, useToast } from '@/components/ui';

interface Line { salaryComponentId: number; code: string; name: string; amount: number }
interface Totals { monthlyGross: number; employerPf: number; employerEsi: number; monthlyCtc: number; annualCtc: number }
interface SalaryState {
  lines: Line[];
  totals: Totals | null;
  rules: { salaryComponentId: number; percent: number }[];
  readOnly: boolean;
  readOnlyReason?: string | null;
  reference?: { monthlyGross: number | null; annualCtc: number | null } | null;
}
type Option = { ok: true; lines: Line[]; totals: Totals } | { ok: false; reason: string };
interface Preview { before: Totals; adjustOthers: Option; changeGross: Option }

const inr = (n: number | null | undefined) => (n == null ? '—' : `₹${Math.round(n).toLocaleString('en-IN')}`);

export default function SalaryBreakdownEditor({
  endpoint,
  query = '',
  readOnly: forceReadOnly = false,
  onChange,
  askRemarks = false,
}: {
  /** e.g. /api/recruitment/job-postings/12/salary */
  endpoint: string;
  /** Appended to every call, e.g. "?interviewScheduleId=5" (the round the change is made in). */
  query?: string;
  readOnly?: boolean;
  /** Called after every saved change with the new state. */
  onChange?: (state: SalaryState) => void;
  /** Show a Remarks box on every change (negotiation). */
  askRemarks?: boolean;
}) {
  const toast = useToast();
  const [state, setState] = useState<SalaryState | null>(null);
  const [gross, setGross] = useState('');
  const [grossRemarks, setGrossRemarks] = useState('');
  const [editing, setEditing] = useState<{ id: number; value: string } | null>(null);
  const [dialog, setDialog] = useState<{ line: Line; amount: number; preview: Preview } | null>(null);
  const [choice, setChoice] = useState<'adjust_others' | 'change_gross'>('adjust_others');
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch(`${endpoint}${query}`)
      .then(async (res) => ({ ok: res.ok, json: await res.json().catch(() => ({})) }))
      .then(({ ok, json }) => {
        if (!alive) return;
        if (!ok) {
          toast.error(json.error ?? 'Could not load the salary');
          return;
        }
        setState(json);
        setGross(json.totals ? String(json.totals.monthlyGross) : '');
      })
      .catch(() => alive && toast.error('Could not load the salary'));
    return () => {
      alive = false;
    };
  }, [endpoint, query, toast]);

  const save = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      const res = await fetch(`${endpoint}${query}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not save the salary');
      setState(json);
      setGross(json.totals ? String(json.totals.monthlyGross) : '');
      onChange?.(json);
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save the salary');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const applyGross = async () => {
    const value = Number(gross);
    if (!gross.trim() || !Number.isFinite(value) || value <= 0) {
      toast.error('Enter the monthly gross');
      return;
    }
    if (await save({ mode: 'resplit', monthlyGross: value, remarks: grossRemarks || null })) setGrossRemarks('');
  };

  const saveComponent = async (line: Line) => {
    if (!editing) return;
    const amount = Number(editing.value);
    if (!editing.value.trim() || !Number.isFinite(amount) || amount < 0) {
      toast.error('Enter an amount of 0 or more');
      return;
    }
    if (Math.round(amount) === line.amount) {
      setEditing(null);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`${endpoint}/preview${query}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ salaryComponentId: line.salaryComponentId, amount }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not work out the options');
      setChoice(json.adjustOthers.ok ? 'adjust_others' : 'change_gross');
      setRemarks('');
      setDialog({ line, amount: Math.round(amount), preview: json });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not work out the options');
    } finally {
      setBusy(false);
    }
  };

  const applyDialog = async () => {
    if (!dialog) return;
    const ok = await save({ mode: choice, salaryComponentId: dialog.line.salaryComponentId, amount: dialog.amount, remarks: remarks || null });
    if (ok) {
      setDialog(null);
      setEditing(null);
    }
  };

  if (!state) return <p className="py-4 text-sm" style={{ color: 'var(--text-muted)' }}>Loading salary…</p>;
  const readOnly = forceReadOnly || state.readOnly;
  const t = state.totals;
  const ref = state.reference;
  const overOpening = ref?.monthlyGross != null && t != null && t.monthlyGross > ref.monthlyGross ? t.monthlyGross - ref.monthlyGross : 0;
  const delta = dialog ? dialog.amount - dialog.line.amount : 0;
  const optionText = (o: Option) => (o.ok ? o.lines.filter((l) => l.salaryComponentId !== dialog?.line.salaryComponentId) : []);

  return (
    <div className="space-y-3">
      {state.readOnlyReason && (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{state.readOnlyReason}</p>
      )}
      {!readOnly && (
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Monthly gross (₹)
            </label>
            <input
              type="number"
              min={0}
              className="form-control w-44"
              value={gross}
              placeholder="e.g. 30000"
              onChange={(e) => setGross(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void applyGross();
              }}
            />
          </div>
          {askRemarks && (
            <div className="min-w-[200px] flex-1">
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Remarks</label>
              <input className="form-control" value={grossRemarks} maxLength={500} placeholder="Optional" onChange={(e) => setGrossRemarks(e.target.value)} />
            </div>
          )}
          <Button type="button" variant="primary" loading={busy} onClick={() => void applyGross()}>
            {t ? 'Re-split' : 'Apply'}
          </Button>
          <p className="w-full text-xs" style={{ color: 'var(--text-muted)' }}>
            Changing the gross splits every component again by Masters → Gross % Split. Use the pencil to change one component.
          </p>
        </div>
      )}

      {state.lines.length === 0 ? (
        <p className="rounded-lg border px-3 py-4 text-sm" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
          {state.rules.length === 0 ? 'No Gross % Split is set up for this company — add it in Masters → Gross % Split.' : 'Enter the monthly gross to see the breakdown.'}
        </p>
      ) : (
        <div className="overflow-hidden rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
          <table className="w-full text-sm">
            <thead style={{ backgroundColor: 'var(--surface-muted, var(--bg-secondary))' }}>
              <tr>
                <th className="px-3 py-2 text-left text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Component</th>
                <th className="px-3 py-2 text-right text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Monthly</th>
                <th className="px-3 py-2 text-right text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Yearly</th>
                {!readOnly && <th className="w-20 px-3 py-2" />}
              </tr>
            </thead>
            <tbody>
              {state.lines.map((l) => {
                const isEditing = editing?.id === l.salaryComponentId;
                return (
                  <tr key={l.salaryComponentId} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                    <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{l.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {isEditing ? (
                        <input
                          autoFocus
                          type="number"
                          min={0}
                          className="form-control ml-auto w-32 text-right"
                          value={editing.value}
                          onChange={(e) => setEditing({ id: l.salaryComponentId, value: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void saveComponent(l);
                            if (e.key === 'Escape') setEditing(null);
                          }}
                        />
                      ) : (
                        inr(l.amount)
                      )}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>{inr(l.amount * 12)}</td>
                    {!readOnly && (
                      <td className="px-3 py-2 text-right">
                        {isEditing ? (
                          <span className="inline-flex gap-1">
                            <button type="button" aria-label="Save" title="Save" disabled={busy} onClick={() => void saveComponent(l)} className="rounded p-1 hover:opacity-80" style={{ color: 'var(--color-success)' }}>
                              <Check className="h-4 w-4" />
                            </button>
                            <button type="button" aria-label="Cancel" title="Cancel" onClick={() => setEditing(null)} className="rounded p-1 hover:opacity-80" style={{ color: 'var(--text-muted)' }}>
                              <X className="h-4 w-4" />
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            aria-label={`Edit ${l.name}`}
                            title={`Edit ${l.name}`}
                            onClick={() => setEditing({ id: l.salaryComponentId, value: String(l.amount) })}
                            className="rounded p-1 hover:opacity-80"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
              {t && (
                <>
                  <tr className="border-t font-medium" style={{ borderColor: 'var(--border-main)' }}>
                    <td className="px-3 py-2">Monthly gross</td>
                    <td className="px-3 py-2 text-right tabular-nums">{inr(t.monthlyGross)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{inr(t.monthlyGross * 12)}</td>
                    {!readOnly && <td />}
                  </tr>
                  {t.employerPf > 0 && (
                    <tr className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                      <td className="px-3 py-2" style={{ color: 'var(--text-secondary)' }}>PF (employer)</td>
                      <td className="px-3 py-2 text-right tabular-nums">{inr(t.employerPf)}</td>
                      <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>{inr(t.employerPf * 12)}</td>
                      {!readOnly && <td />}
                    </tr>
                  )}
                  {t.employerEsi > 0 && (
                    <tr className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                      <td className="px-3 py-2" style={{ color: 'var(--text-secondary)' }}>ESI (employer)</td>
                      <td className="px-3 py-2 text-right tabular-nums">{inr(t.employerEsi)}</td>
                      <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>{inr(t.employerEsi * 12)}</td>
                      {!readOnly && <td />}
                    </tr>
                  )}
                  <tr className="border-t font-semibold" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                    <td className="px-3 py-2">CTC</td>
                    <td className="px-3 py-2 text-right tabular-nums">{inr(t.monthlyCtc)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{inr(t.annualCtc)}</td>
                    {!readOnly && <td />}
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      )}

      {overOpening > 0 && (
        <p className="text-xs font-medium" style={{ color: 'var(--color-warning)' }}>
          {inr(overOpening)} a month above the job opening&apos;s salary ({inr(ref?.monthlyGross)}).
        </p>
      )}

      {dialog && (
        <OverlayModal
          open
          title={`${dialog.line.name}: ${inr(dialog.line.amount)} → ${inr(dialog.amount)} (${delta > 0 ? '+' : '−'}${inr(Math.abs(delta)).slice(1)})`}
          onClose={() => setDialog(null)}
          footer={
            <div className="flex w-full justify-end gap-2">
              <Button type="button" onClick={() => setDialog(null)}>Cancel</Button>
              <Button type="button" variant="primary" loading={busy} onClick={() => void applyDialog()}>Apply</Button>
            </div>
          }
        >
          <div className="space-y-3 pb-2 text-sm">
            <p style={{ color: 'var(--text-secondary)' }}>How should this change be applied?</p>
            {(['adjust_others', 'change_gross'] as const).map((key) => {
              const o = dialog.preview[key === 'adjust_others' ? 'adjustOthers' : 'changeGross'];
              const disabled = !o.ok;
              const title =
                key === 'adjust_others'
                  ? `Adjust other components — gross stays ${inr(dialog.preview.before.monthlyGross)}`
                  : `${delta >= 0 ? 'Increase' : 'Reduce'} gross — ${inr(dialog.preview.before.monthlyGross)} → ${o.ok ? inr(o.totals.monthlyGross) : '—'}`;
              return (
                <label
                  key={key}
                  className="flex cursor-pointer gap-3 rounded-lg border p-3"
                  style={{
                    borderColor: choice === key ? 'var(--primary)' : 'var(--border-main)',
                    opacity: disabled ? 0.55 : 1,
                    cursor: disabled ? 'not-allowed' : 'pointer',
                  }}
                >
                  <input type="radio" name="salary-option" disabled={disabled} checked={choice === key} onChange={() => setChoice(key)} className="mt-1" />
                  <span className="space-y-1">
                    <span className="block font-medium" style={{ color: 'var(--text-primary)' }}>{title}</span>
                    {o.ok ? (
                      <span className="block text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {key === 'adjust_others'
                          ? optionText(o).map((l) => {
                              const before = dialog.preview.adjustOthers.ok ? state.lines.find((x) => x.salaryComponentId === l.salaryComponentId)?.amount : undefined;
                              return `${l.name} ${inr(before)} → ${inr(l.amount)}`;
                            }).join(' · ')
                          : `Annual CTC ${inr(dialog.preview.before.annualCtc)} → ${inr(o.totals.annualCtc)}`}
                      </span>
                    ) : (
                      <span className="block text-xs" style={{ color: 'var(--color-danger)' }}>{o.reason}</span>
                    )}
                  </span>
                </label>
              );
            })}
            {askRemarks && (
              <div>
                <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Remarks (optional)</label>
                <input className="form-control" value={remarks} maxLength={500} onChange={(e) => setRemarks(e.target.value)} />
              </div>
            )}
          </div>
        </OverlayModal>
      )}
    </div>
  );
}
