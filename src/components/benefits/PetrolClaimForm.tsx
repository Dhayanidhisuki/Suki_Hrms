'use client';

/**
 * ESS > My Benefits — raise one petrol claim for several travel days.
 *
 * Pick the vehicle, tick the days on the calendar (past days only; days
 * already in a pending/approved claim are greyed out), then either give one
 * km figure for every day or type each day's own. The amount per day and
 * the claim total follow the enrolled benefit's rate live. A bill or trip
 * log can be attached (optional). Submits as multipart to
 * POST /api/workforce/my-benefits/petrol/claims.
 */

import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button, useToast } from '@/components/ui';
import FilePicker from '@/components/ui/FilePicker';
import Checkbox from '@/components/ui/Checkbox';
import { money } from './petrolClaimShared';

const DOW = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MAX_DAYS = 31;

const isoOf = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const todayIso = () => {
  const n = new Date();
  return isoOf(n.getFullYear(), n.getMonth(), n.getDate());
};
const prettyDay = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'UTC' });

export interface PetrolClaimFormProps {
  benefit: { code: string; name: string; bikeRatePerKm: number | null; carRatePerKm: number | null };
  /** ISO dates already inside a pending / approved claim — can't be claimed again. */
  claimedDates: ReadonlySet<string>;
  /** Masters > Approval Chain has the Petrol Allowance flow on Hold. */
  onHold: boolean;
  onSubmitted: () => void | Promise<void>;
}

export default function PetrolClaimForm({ benefit, claimedDates, onHold, onSubmitted }: PetrolClaimFormProps) {
  const toast = useToast();
  const today = todayIso();
  const [vehicleType, setVehicleType] = useState<'BIKE' | 'CAR'>(benefit.bikeRatePerKm !== null ? 'BIKE' : 'CAR');
  const [view, setView] = useState(() => {
    const n = new Date();
    return { year: n.getFullYear(), month: n.getMonth() };
  });
  // Selected travel days → the km typed for each (string, so a half-typed
  // "12." survives re-render). Kept in a Map to preserve click order? No —
  // rendering sorts by date, which is what the employee expects.
  const [days, setDays] = useState<Map<string, string>>(new Map());
  const [sameKm, setSameKm] = useState(true);
  const [sharedKm, setSharedKm] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [remarks, setRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const rate = vehicleType === 'CAR' ? benefit.carRatePerKm : benefit.bikeRatePerKm;

  // ── Calendar grid for the viewed month ───────────────────────────────
  const grid = useMemo(() => {
    const first = new Date(view.year, view.month, 1);
    const daysInMonth = new Date(view.year, view.month + 1, 0).getDate();
    const cells: (number | null)[] = Array(first.getDay()).fill(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [view]);
  const viewIsCurrentOrFuture = view.year > Number(today.slice(0, 4)) || (view.year === Number(today.slice(0, 4)) && view.month >= Number(today.slice(5, 7)) - 1);

  const toggleDay = (iso: string) => {
    setDays((prev) => {
      const next = new Map(prev);
      if (next.has(iso)) next.delete(iso);
      else {
        if (next.size >= MAX_DAYS) {
          toast.warning(`A claim can hold at most ${MAX_DAYS} days`);
          return prev;
        }
        next.set(iso, sameKm ? sharedKm : '');
      }
      return next;
    });
  };

  /** Every selectable weekday of the viewed month that isn't already picked. */
  const selectWeekdays = () => {
    setDays((prev) => {
      const next = new Map(prev);
      const daysInMonth = new Date(view.year, view.month + 1, 0).getDate();
      for (let d = 1; d <= daysInMonth; d++) {
        const dow = new Date(view.year, view.month, d).getDay();
        const iso = isoOf(view.year, view.month, d);
        if (dow === 0 || dow === 6 || iso > today || claimedDates.has(iso) || next.has(iso)) continue;
        if (next.size >= MAX_DAYS) break;
        next.set(iso, sameKm ? sharedKm : '');
      }
      return next;
    });
  };

  const setDayKm = (iso: string, km: string) => setDays((prev) => new Map(prev).set(iso, km));
  const applySharedKm = (km: string) => {
    setSharedKm(km);
    setDays((prev) => {
      const next = new Map<string, string>();
      for (const k of prev.keys()) next.set(k, km);
      return next;
    });
  };
  const toggleSameKm = (next: boolean) => {
    setSameKm(next);
    if (next) applySharedKm(sharedKm);
  };

  // ── Live amounts ─────────────────────────────────────────────────────
  const sorted = useMemo(() => [...days.entries()].sort(([a], [b]) => (a < b ? -1 : 1)), [days]);
  const rows = sorted.map(([iso, kmStr]) => {
    const km = parseFloat(kmStr);
    const valid = !Number.isNaN(km) && km > 0;
    return { iso, kmStr, km: valid ? km : 0, valid, amount: valid && rate !== null ? Number((rate * km).toFixed(2)) : 0 };
  });
  const totalKm = Number(rows.reduce((s, r) => s + r.km, 0).toFixed(2));
  const total = Number(rows.reduce((s, r) => s + r.amount, 0).toFixed(2));
  const allValid = rows.length > 0 && rows.every((r) => r.valid);
  const canSubmit = !onHold && rate !== null && allValid && !submitting;

  const reset = () => {
    setDays(new Map());
    setSharedKm('');
    setFile(null);
    setRemarks('');
  };

  const submit = async () => {
    if (!canSubmit) {
      toast.warning(rows.length === 0 ? 'Pick at least one travel day on the calendar' : 'Enter kilometres for every selected day');
      return;
    }
    setSubmitting(true);
    try {
      const form = new FormData();
      form.set('vehicleType', vehicleType);
      form.set('days', JSON.stringify(rows.map((r) => ({ travelDate: r.iso, km: r.km }))));
      if (remarks.trim()) form.set('remarks', remarks.trim());
      if (file) form.set('file', file);
      const res = await fetch('/api/workforce/my-benefits/petrol/claims', { method: 'POST', body: form });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Failed to submit the claim');
      toast.success(`Claim sent to HR — ${rows.length} ${rows.length === 1 ? 'day' : 'days'}, ${money(Number(json.eligibleAmount))} pending approval`);
      reset();
      await onSubmitted();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Submit failed');
    } finally {
      setSubmitting(false);
    }
  };

  const monthNav = (delta: number) =>
    setView((v) => {
      const d = new Date(v.year, v.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });

  return (
    <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
      {onHold && (
        <div
          className="mb-3 rounded-lg px-3 py-2 text-xs"
          style={{ backgroundColor: 'var(--color-warning-bg, var(--bg-hover))', color: 'var(--color-warning-text, var(--text-primary))' }}
        >
          Petrol claims are on hold right now — HR has paused this approval flow. You can still view earlier claims below.
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,19rem)_1fr]">
        {/* ── Left: vehicle + calendar ──────────────────────────────── */}
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Vehicle Type</label>
            <select value={vehicleType} onChange={(e) => setVehicleType(e.target.value as 'BIKE' | 'CAR')} className="form-control">
              <option value="BIKE" disabled={benefit.bikeRatePerKm === null}>
                Bike{benefit.bikeRatePerKm !== null ? ` — ${money(benefit.bikeRatePerKm)}/km` : ' — no rate set'}
              </option>
              <option value="CAR" disabled={benefit.carRatePerKm === null}>
                Car{benefit.carRatePerKm !== null ? ` — ${money(benefit.carRatePerKm)}/km` : ' — no rate set'}
              </option>
            </select>
          </div>

          <div className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
            <div className="mb-2 flex items-center justify-between">
              <button type="button" onClick={() => monthNav(-1)} className="rounded-md p-1 hover:opacity-70" aria-label="Previous month" style={{ color: 'var(--text-secondary)' }}>
                <ChevronLeft className="h-4 w-4" />
              </button>
              <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                {MONTHS[view.month]} {view.year}
              </div>
              <button
                type="button"
                onClick={() => monthNav(1)}
                disabled={viewIsCurrentOrFuture}
                className="rounded-md p-1 hover:opacity-70 disabled:opacity-30"
                aria-label="Next month"
                style={{ color: 'var(--text-secondary)' }}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center">
              {DOW.map((d) => (
                <div key={d} className="text-[10px] font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>{d}</div>
              ))}
              {grid.map((d, i) => {
                if (d === null) return <div key={`e${i}`} />;
                const iso = isoOf(view.year, view.month, d);
                const picked = days.has(iso);
                const claimed = claimedDates.has(iso);
                const future = iso > today;
                const disabled = claimed || future || onHold;
                return (
                  <button
                    key={iso}
                    type="button"
                    disabled={disabled}
                    onClick={() => toggleDay(iso)}
                    title={claimed ? 'Already claimed' : future ? 'Future date' : undefined}
                    className="h-8 rounded-md text-xs font-medium transition disabled:cursor-not-allowed"
                    style={{
                      backgroundColor: picked ? 'var(--primary)' : claimed ? 'var(--bg-hover)' : 'transparent',
                      color: picked ? 'var(--primary-foreground, #fff)' : disabled ? 'var(--text-muted)' : 'var(--text-primary)',
                      textDecoration: claimed ? 'line-through' : undefined,
                      opacity: future ? 0.35 : 1,
                      border: iso === today && !picked ? '1px solid var(--primary)' : '1px solid transparent',
                    }}
                  >
                    {d}
                  </button>
                );
              })}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              <button type="button" onClick={selectWeekdays} disabled={onHold} className="font-medium hover:underline disabled:opacity-40" style={{ color: 'var(--primary)' }}>
                Select weekdays
              </button>
              <button type="button" onClick={() => setDays(new Map())} disabled={days.size === 0} className="font-medium hover:underline disabled:opacity-40" style={{ color: 'var(--text-secondary)' }}>
                Clear
              </button>
              <span className="ml-auto">Struck-through days are already claimed</span>
            </div>
          </div>
        </div>

        {/* ── Right: km per day, bill, remarks, total ───────────────── */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <Checkbox checked={sameKm} onChange={toggleSameKm} label="Same kilometres for every day" />
            {sameKm && (
              <div className="w-40">
                <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Kilometres per day</label>
                <input
                  type="number"
                  min={0}
                  step="0.1"
                  value={sharedKm}
                  onChange={(e) => applySharedKm(e.target.value)}
                  placeholder="e.g. 24"
                  className="form-control"
                  disabled={onHold}
                />
              </div>
            )}
            <div className="ml-auto text-right text-xs" style={{ color: 'var(--text-muted)' }}>
              {rows.length} {rows.length === 1 ? 'day' : 'days'} selected
              {rate !== null && <> · rate {money(rate)}/km</>}
            </div>
          </div>

          <div className="rounded-lg border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
            {rows.length === 0 ? (
              <div className="px-4 py-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
                Pick the days you travelled on the calendar. Each day gets its own line here.
              </div>
            ) : (
              <div className="max-h-64 overflow-y-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0" style={{ backgroundColor: 'var(--bg-hover)' }}>
                    <tr>
                      {['Travel Day', 'Kilometres', 'Amount', ''].map((h) => (
                        <th key={h} className="px-3 py-2 text-left text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.iso} style={{ borderTop: '1px solid var(--border-main)' }}>
                        <td className="px-3 py-1.5 whitespace-nowrap" style={{ color: 'var(--text-primary)' }}>{prettyDay(r.iso)}</td>
                        <td className="px-3 py-1.5">
                          <input
                            type="number"
                            min={0}
                            step="0.1"
                            value={r.kmStr}
                            onChange={(e) => setDayKm(r.iso, e.target.value)}
                            disabled={sameKm || onHold}
                            placeholder="km"
                            className="form-control h-8 w-28 py-1 text-sm"
                            style={{ borderColor: r.valid || r.kmStr === '' ? undefined : 'var(--color-danger)' }}
                          />
                        </td>
                        <td className="px-3 py-1.5 tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.valid ? money(r.amount) : '—'}</td>
                        <td className="px-2 py-1.5 text-right">
                          <button type="button" onClick={() => toggleDay(r.iso)} className="text-xs hover:underline" style={{ color: 'var(--text-muted)' }} aria-label={`Remove ${r.iso}`}>
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr style={{ borderTop: '1px solid var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                      <td className="px-3 py-2 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Total</td>
                      <td className="px-3 py-2 text-sm font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{totalKm} km</td>
                      <td className="px-3 py-2 text-sm font-semibold tabular-nums" style={{ color: 'var(--primary)' }}>{money(total)}</td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Bill / trip log (optional)</label>
              <FilePicker
                accept="image/jpeg,image/png,image/webp,application/pdf"
                fileName={file?.name}
                hint="JPG, PNG, WebP or PDF · up to 5 MB"
                onChange={setFile}
              />
            </div>
            <div className="flex flex-col">
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Remarks (optional)</label>
              <textarea
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                maxLength={500}
                rows={3}
                placeholder="Where you travelled, client visited, etc."
                className="form-control flex-1"
                disabled={onHold}
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={reset} disabled={submitting || (rows.length === 0 && !file && !remarks)}>
              Reset
            </Button>
            <Button variant="primary" size="sm" onClick={submit} disabled={!canSubmit} loading={submitting}>
              {rows.length > 0 && allValid ? `Submit claim · ${money(total)}` : 'Submit claim'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
