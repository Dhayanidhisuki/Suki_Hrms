'use client';

/**
 * Bonus — "Preview how it works" (Masters › Bonus). Pluto's viewer with two
 * parts: the annual bonus worked out for a made-up employee (bars from Basic
 * to the bonus), and the attendance bonus on a 30-day month you can tap.
 * Uses the saved settings; nothing here is saved. Maths: ./bonusPreview.ts.
 */

import { useEffect, useState, type ReactNode } from 'react';
import { Check, X } from 'lucide-react';
import { Segmented } from '@/components/leave-policy/controls';
import { PlutoSays, PlutoViewerButton, ViewerSection } from '@/components/masters-ui/PlutoViewer';
import { TryInput, inr } from '@/components/masters-ui/SideCards';
import { getSlabStatus, type SlabRecord } from '@/components/SlabPage';
import {
  annualBonus,
  attendanceBonus,
  NEXT_MARK,
  type AttendanceBonusLite,
  type BonusRateLite,
  type DayMark,
} from './bonusPreview';

type Part = 'annual' | 'attendance';

function CheckRow({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-sm" style={{ color: 'var(--text-primary)' }}>
      <span
        className="mt-0.5 inline-flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full"
        style={{ backgroundColor: ok ? 'var(--color-success-bg)' : 'var(--color-danger-bg)', color: ok ? 'var(--color-success)' : 'var(--color-danger)' }}
        aria-hidden="true"
      >
        {ok ? <Check size={12} strokeWidth={3} /> : <X size={12} strokeWidth={3} />}
      </span>
      <span>{children}</span>
    </li>
  );
}

/** A step box in the Basic → bonus chain. */
function Step({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div
      className="min-w-0 flex-1 rounded-xl border px-3 py-2 text-center"
      style={strong ? { borderColor: 'var(--color-success)', backgroundColor: 'var(--color-success-bg)' } : { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}
    >
      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{label}</div>
      <div className="text-base font-semibold" style={{ color: strong ? 'var(--color-success)' : 'var(--text-primary)' }}>{value}</div>
    </div>
  );
}

const Arrow = () => (
  <span className="hidden self-center text-lg sm:block" style={{ color: 'var(--text-muted)' }} aria-hidden="true">→</span>
);

function AnnualPart({ rate }: { rate: (BonusRateLite & { code: string }) | null }) {
  const [gross, setGross] = useState('18000');
  const [basic, setBasic] = useState('9000');
  const [days, setDays] = useState('240');
  const [netPay, setNetPay] = useState('180000');

  if (!rate) {
    return <p className="rounded-xl border p-4 text-sm" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>No annual bonus rate is in force today — add one on this page to see it worked out.</p>;
  }
  const r = annualBonus(rate, { gross: Number(gross) || 0, basic: Number(basic) || 0, daysWorked: Number(days) || 0, netPayYear: Number(netPay) || 0 });
  const ceiling = Number(rate.calculationWageCeiling);
  const basicN = Math.max(0, Number(basic) || 0);
  const scale = Math.max(basicN, ceiling, 1);
  const pct = Number(rate.ratePercent);

  return (
    <>
      <ViewerSection title="The employee" aside={<span className="text-xs" style={{ color: 'var(--text-muted)' }}>Rate {rate.code}: {pct}% · {r.byNetPay ? 'on net pay paid' : 'on Basic'}</span>}>
        <div className="grid gap-3 sm:grid-cols-3">
          <TryInput label="Monthly gross" prefix="₹" value={gross} onChange={setGross} />
          {r.byNetPay ? (
            <TryInput label="Net pay paid this year" prefix="₹" value={netPay} onChange={setNetPay} />
          ) : (
            <TryInput label="Monthly Basic" prefix="₹" value={basic} onChange={setBasic} />
          )}
          <TryInput label="Days since joining" suffix="days" value={days} onChange={setDays} />
        </div>
        <ul className="mt-3 space-y-1.5">
          <CheckRow ok={(Number(gross) || 0) <= Number(rate.wageEligibilityCeiling)}>
            Gross {inr(Number(gross) || 0)} is {(Number(gross) || 0) <= Number(rate.wageEligibilityCeiling) ? 'within' : 'above'} the {inr(Number(rate.wageEligibilityCeiling))} limit
          </CheckRow>
          <CheckRow ok={(Number(days) || 0) >= Number(rate.minWorkingDays)}>
            Joined {Number(days) || 0} days ago — needs at least {Number(rate.minWorkingDays)}
          </CheckRow>
        </ul>
      </ViewerSection>

      <ViewerSection title="From pay to bonus">
        {!r.byNetPay && (
          <div className="mb-3">
            <div className="mb-1 flex justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
              <span>Basic {inr(basicN)}</span>
              <span>Counted up to {inr(ceiling)}</span>
            </div>
            <div className="relative h-4 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }} aria-hidden="true">
              <div className="pluto-viewer__bar absolute inset-y-0 left-0 rounded-full" style={{ width: `${(r.countedBasic / scale) * 100}%`, backgroundColor: 'var(--color-success)' }} />
              {basicN > ceiling && (
                <div
                  className="pluto-viewer__bar absolute inset-y-0"
                  style={{
                    left: `${(ceiling / scale) * 100}%`,
                    width: `${((basicN - ceiling) / scale) * 100}%`,
                    backgroundImage: 'repeating-linear-gradient(45deg, var(--border-main) 0 6px, transparent 6px 12px)',
                  }}
                />
              )}
              <div className="absolute inset-y-0 w-0.5" style={{ left: `calc(${(ceiling / scale) * 100}% - 1px)`, backgroundColor: 'var(--text-primary)' }} />
            </div>
            <div className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
              {basicN > ceiling ? `Only ${inr(ceiling)} of the Basic counts — the striped ${inr(basicN - ceiling)} does not.` : 'The whole Basic counts — it is under the ceiling.'}
            </div>
          </div>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          {r.byNetPay ? (
            <Step label="Net pay paid this year" value={r.eligible ? inr(r.annualWage) : '—'} />
          ) : (
            <>
              <Step label="Basic counted" value={inr(r.countedBasic)} />
              <Arrow />
              <Step label="× 12 months" value={r.eligible ? inr(r.annualWage) : '—'} />
            </>
          )}
          <Arrow />
          <Step label={`× ${pct}%`} value={r.eligible ? inr(r.bonus) : '₹0'} strong={r.eligible} />
        </div>
      </ViewerSection>

      <PlutoSays
        sayKey={`annual-${r.eligible}-${r.bonus}-${r.notEligible}`}
        tone={r.eligible ? 'success' : 'warning'}
        headline={r.eligible ? `Bonus ${inr(r.bonus)} for the year` : 'No annual bonus'}
      >
        <div className="mt-0.5 text-sm" style={{ color: 'var(--text-secondary)' }}>
          {r.notEligible === 'WAGE'
            ? `Earns ${inr(Number(gross) || 0)} a month — above the ${inr(Number(rate.wageEligibilityCeiling))} limit, so the Bonus Act does not cover them.`
            : r.notEligible === 'SERVICE'
              ? `Joined only ${Number(days) || 0} days ago — needs ${Number(rate.minWorkingDays)} days first.`
              : r.byNetPay
                ? `Net pay paid this year ${inr(r.annualWage)} × ${pct}% = ${inr(r.bonus)}.`
                : `${inr(r.countedBasic)} × 12 = ${inr(r.annualWage)}, then × ${pct}% = ${inr(r.bonus)}.`}
        </div>
      </PlutoSays>
    </>
  );
}

const MARK_STYLE: Record<DayMark, { label: string; short: string; bg: string; fg: string }> = {
  P: { label: 'Present', short: '✓', bg: 'var(--color-success-bg)', fg: 'var(--color-success)' },
  LOP: { label: 'LOP', short: 'LOP', bg: 'var(--color-danger-bg)', fg: 'var(--color-danger)' },
  LATE: { label: 'Late', short: 'Late', bg: 'var(--color-warning-bg)', fg: 'var(--color-warning)' },
  EARLY: { label: 'Left early', short: 'Early', bg: 'var(--color-warning-bg)', fg: 'var(--color-warning)' },
  CL: { label: 'Casual leave', short: 'CL', bg: 'var(--primary-light)', fg: 'var(--primary)' },
};

const PRESETS: { label: string; make: () => DayMark[] }[] = [
  { label: 'Perfect month', make: () => Array<DayMark>(30).fill('P') },
  { label: '1 LOP day', make: () => Array<DayMark>(30).fill('P').map((d, i) => (i === 11 ? 'LOP' : d)) },
  { label: 'Late twice', make: () => Array<DayMark>(30).fill('P').map((d, i) => (i === 4 || i === 17 ? 'LATE' : d)) },
  { label: '1 casual leave', make: () => Array<DayMark>(30).fill('P').map((d, i) => (i === 22 ? 'CL' : d)) },
];

function AttendancePart({ cfg }: { cfg: AttendanceBonusLite | null }) {
  const [days, setDays] = useState<DayMark[]>(() => PRESETS[0].make());
  if (!cfg) {
    return <p className="rounded-xl border p-4 text-sm" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>The attendance bonus is not set up yet — fill it in on this page and save to see it worked out.</p>;
  }
  const r = attendanceBonus(cfg, days);
  const tap = (i: number) => setDays((d) => d.map((m, j) => (j === i ? NEXT_MARK[m] : m)));

  return (
    <>
      <ViewerSection
        title="A 30-day month"
        aside={
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setDays(p.make())}
                className="rounded-full border px-2.5 py-0.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
              >
                {p.label}
              </button>
            ))}
          </div>
        }
      >
        <p className="mb-2 text-xs" style={{ color: 'var(--text-muted)' }}>Tap a day to change it: Present → LOP → Late → Left early → Casual leave.</p>
        <ol className="grid grid-cols-6 gap-1.5 sm:grid-cols-10" aria-label="Example month">
          {days.map((m, i) => {
            const s = MARK_STYLE[m];
            return (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => tap(i)}
                  className="pluto-viewer__day flex w-full flex-col items-center rounded-lg border py-1.5"
                  style={{ backgroundColor: s.bg, borderColor: s.fg, color: s.fg }}
                  aria-label={`Day ${i + 1}: ${s.label}. Tap to change.`}
                >
                  <span className="text-[10px] opacity-75">{i + 1}</span>
                  <span className="text-xs font-semibold">{s.short}</span>
                </button>
              </li>
            );
          })}
        </ol>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
          <span>LOP {r.lop}</span>
          <span>Late {r.late}</span>
          <span>Left early {r.early}</span>
          <span>Casual leave {r.cl}</span>
          <span>Payable {r.payableDays} of {days.length} days ({Math.round(r.payablePercent * 10) / 10}%)</span>
        </div>
      </ViewerSection>

      <ViewerSection title="The company's rules" aside={<span className="text-xs" style={{ color: 'var(--text-muted)' }}>{inr(Number(cfg.bonusAmount) || 0)} a month{cfg.prorateByPayableDays ? ', pro-rata' : ''}</span>}>
        <ul className="space-y-1.5">
          {!cfg.isActive && <CheckRow ok={false}>The attendance bonus is switched off</CheckRow>}
          {r.checks.map((c) => <CheckRow key={c.label} ok={c.ok}>{c.label}</CheckRow>)}
        </ul>
      </ViewerSection>

      <PlutoSays
        sayKey={`att-${r.paid}-${r.amount}-${r.why}`}
        tone={r.paid ? 'success' : 'warning'}
        headline={r.paid ? `Paid ${inr(r.amount)} this month` : 'No attendance bonus this month'}
      >
        <div className="mt-0.5 text-sm" style={{ color: 'var(--text-secondary)' }}>
          {r.paid
            ? cfg.prorateByPayableDays
              ? `Every rule is met. ${inr(Number(cfg.bonusAmount))} × ${r.payableDays}/${days.length} payable days = ${inr(r.amount)}.`
              : 'Every rule is met, so the full amount is paid.'
            : `Not paid — ${r.why}.`}
        </div>
      </PlutoSays>
    </>
  );
}

function BonusViewerBody() {
  const [part, setPart] = useState<Part>('annual');
  const [state, setState] = useState<{ loading: boolean; rate: (BonusRateLite & { code: string }) | null; cfg: AttendanceBonusLite | null }>({ loading: true, rate: null, cfg: null });

  // The saved settings, read once when the viewer opens.
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch('/api/masters/bonus-rates?page=1&limit=500').then((r) => (r.ok ? r.json() : { data: [] })),
      fetch('/api/masters/attendance-bonus-config').then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([rates, cfg]) => {
        if (cancelled) return;
        const current = ((rates?.data ?? []) as (SlabRecord & BonusRateLite)[]).filter((r) => getSlabStatus(r) === 'current')[0] ?? null;
        setState({
          loading: false,
          rate: current
            ? {
                code: current.code,
                calculationType: String(current.calculationType),
                ratePercent: Number(current.ratePercent),
                wageEligibilityCeiling: Number(current.wageEligibilityCeiling),
                calculationWageCeiling: Number(current.calculationWageCeiling),
                minWorkingDays: Number(current.minWorkingDays),
              }
            : null,
          // Never saved = no attendance bonus at all (the API returns its defaults).
          cfg: cfg && cfg.id != null
            ? {
                bonusAmount: Number(cfg.bonusAmount) || 0,
                requiresZeroLop: cfg.requiresZeroLop === true,
                requiresZeroLate: cfg.requiresZeroLate === true,
                requiresZeroEarlyOut: cfg.requiresZeroEarlyOut === true,
                requiresZeroCl: cfg.requiresZeroCl === true,
                prorateByPayableDays: cfg.prorateByPayableDays === true,
                minPayableDaysPercent: Number(cfg.minPayableDaysPercent) || 0,
                isActive: cfg.isActive !== false,
              }
            : null,
        });
      })
      .catch(() => {
        if (!cancelled) setState({ loading: false, rate: null, cfg: null });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <Segmented<Part>
        label="Which bonus"
        value={part}
        onChange={setPart}
        options={[
          { value: 'annual', label: 'Annual bonus' },
          { value: 'attendance', label: 'Attendance bonus' },
        ]}
      />
      {state.loading ? (
        <p className="py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Loading the saved settings…</p>
      ) : part === 'annual' ? (
        <AnnualPart rate={state.rate} />
      ) : (
        <AttendancePart cfg={state.cfg} />
      )}
    </>
  );
}

/** The eye button in the Bonus page header. */
export default function BonusViewerButton() {
  return (
    <PlutoViewerButton
      title="Bonus — see how it works"
      subtitle="Try a made-up employee with the saved settings: the yearly bonus, and the monthly attendance bonus."
      footerNote="Nothing is saved here. Uses the settings saved on this page."
    >
      <BonusViewerBody />
    </PlutoViewerButton>
  );
}
