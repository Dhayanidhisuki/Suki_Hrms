'use client';

/**
 * The reports' period control: [ Monthly | Weekly | Day ]  ‹ picker ›
 *
 * - Monthly: month select + year (what every report had before).
 * - Weekly: pick any day and it snaps to that Monday – Sunday week.
 * - Day: a single date.
 * ‹ › step one month / week / day.
 *
 * Monthly-only reports (payroll runs, statutory registers) pass
 * `modes={['month']}`: Weekly and Day stay visible but disabled, with a
 * tooltip saying why, so every report shows the same control in the same spot.
 *
 * Query params and date maths live in `@/lib/reportPeriod` (shared with the
 * API routes). Pages usually hold the value with `useReportPeriod()`.
 */

import { ChevronLeft, ChevronRight, CalendarRange, Lock } from 'lucide-react';
import Alert from './Alert';
import DateInput from './DateInput';
import SearchableSelect from './SearchableSelect';
import {
  changeMode,
  monthPeriod,
  periodLabel,
  periodRange,
  shiftPeriod,
  weekStartIso,
  type PeriodMode,
  type ReportPeriod,
} from '@/lib/reportPeriod';

const MODE_LABEL: Record<PeriodMode, string> = { month: 'Monthly', week: 'Weekly', day: 'Day' };
const ORDER: PeriodMode[] = ['month', 'week', 'day'];
const MONTH_OPTIONS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map(
  (label, i) => ({ value: i + 1, label })
);

export interface PeriodFilterProps {
  value: ReportPeriod;
  onChange: (next: ReportPeriod) => void;
  /** Modes this report supports. Others are shown disabled. Default: all three. */
  modes?: PeriodMode[];
  /** Tooltip on the disabled modes. */
  lockedNote?: string;
  /**
   * Shows the month as read-only text instead of a picker — for pages where a
   * payroll-run picker already decides the month.
   */
  readOnly?: boolean;
  disabled?: boolean;
  className?: string;
}

export default function PeriodFilter({
  value,
  onChange,
  modes = ORDER,
  lockedNote = 'Payroll is processed monthly — this report has no weekly or daily figures',
  readOnly = false,
  disabled = false,
  className = '',
}: PeriodFilterProps) {
  const allowed = new Set(modes);
  const monthlyOnly = allowed.size === 1 && allowed.has('month');
  const { from, to } = periodRange(value);

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`} data-period-filter={value.mode} data-tour-auto="filters">
      <div
        role="radiogroup"
        aria-label="Report period"
        className="inline-flex items-center rounded-full p-0.5 border"
        style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-main)' }}
      >
        {ORDER.map((m) => {
          const active = value.mode === m;
          const enabled = allowed.has(m) && !disabled && !readOnly;
          const off = !allowed.has(m);
          return (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={active}
              aria-disabled={!enabled}
              disabled={!enabled && !active}
              title={off ? lockedNote : undefined}
              onClick={() => enabled && onChange(changeMode(value, m))}
              className={`inline-flex items-center gap-1 h-7 px-3 rounded-full text-[11px] font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[var(--primary)] text-white shadow-sm'
                  : off
                    ? 'text-[var(--text-muted)] opacity-60 cursor-not-allowed'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer'
              }`}
            >
              {off && <Lock size={10} aria-hidden />}
              {MODE_LABEL[m]}
            </button>
          );
        })}
      </div>

      {readOnly ? (
        <span
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border text-xs font-medium"
          style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)', backgroundColor: 'var(--bg-card)' }}
          title={monthlyOnly ? lockedNote : undefined}
        >
          <CalendarRange size={13} aria-hidden />
          {periodLabel(value)}
        </span>
      ) : (
        <div className="inline-flex items-center gap-1">
          <StepButton dir={-1} disabled={disabled} onClick={() => onChange(shiftPeriod(value, -1))} mode={value.mode} />
          {value.mode === 'month' ? (
            <>
              <div className="w-36">
                <SearchableSelect
                  value={value.month}
                  options={MONTH_OPTIONS}
                  disabled={disabled}
                  onChange={(v) => {
                    if (v !== '') onChange({ ...value, month: Number(v), date: `${value.year}-${String(v).padStart(2, '0')}-01` });
                  }}
                  placeholder="Month"
                />
              </div>
              <div className="w-20">
                <input
                  type="number"
                  value={value.year}
                  disabled={disabled}
                  min={2000}
                  max={2100}
                  onChange={(e) => {
                    const y = Number(e.target.value);
                    if (Number.isInteger(y) && y > 0) onChange({ ...value, year: y, date: `${y}-${String(value.month).padStart(2, '0')}-01` });
                  }}
                  className="form-control"
                  aria-label="Year"
                />
              </div>
            </>
          ) : (
            <div className={'w-36'}>
              <DateInput
                value={value.mode === 'week' ? from : value.date}
                disabled={disabled}
                aria-label={value.mode === 'week' ? 'Week' : 'Day'}
                highlightRange={value.mode === 'week' ? [from, to] : undefined}
                onChange={(e) => {
                  const d = e.target.value;
                  if (!d) return;
                  const date = value.mode === 'week' ? weekStartIso(d) : d;
                  onChange({ ...value, date, year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) });
                }}
              />
            </div>
          )}
          <StepButton dir={1} disabled={disabled} onClick={() => onChange(shiftPeriod(value, 1))} mode={value.mode} />
          {value.mode === 'week' && (
            <span className="text-xs font-medium whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
              {periodLabel(value)}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function StepButton({ dir, onClick, disabled, mode }: { dir: -1 | 1; onClick: () => void; disabled: boolean; mode: PeriodMode }) {
  const unit = mode === 'month' ? 'month' : mode === 'week' ? 'week' : 'day';
  const label = `${dir < 0 ? 'Previous' : 'Next'} ${unit}`;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="inline-flex items-center justify-center h-8 w-8 rounded-md border transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50"
      style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)', backgroundColor: 'var(--bg-card)' }}
    >
      {dir < 0 ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
    </button>
  );
}

/**
 * Read-only label for reports that are not monthly, weekly or daily at all,
 * shown where the period control sits on other reports.
 */
export type PeriodBadgeKind = 'monthly' | 'fy' | 'half' | 'range' | 'snapshot' | 'live' | 'cycle';
const BADGE: Record<PeriodBadgeKind, { label: string; note: string }> = {
  monthly: { label: 'Monthly', note: 'Payroll is processed monthly — this report has no weekly or daily figures.' },
  fy: { label: 'Financial year', note: 'This report covers a whole financial year — pick the year beside it.' },
  half: { label: 'Half-year', note: 'Professional tax is filed per half-year — pick the half beside it.' },
  range: { label: 'Month range', note: 'This report covers a range of months — pick From and To below.' },
  snapshot: { label: 'Current data', note: 'This report shows employee data as it is today, not for a period.' },
  live: { label: 'Live', note: 'This report shows who is inside right now.' },
  cycle: { label: 'Appraisal cycle', note: 'This report follows the appraisal cycle you pick, not a calendar period.' },
};

export function PeriodBadge({ kind, label, title }: { kind: PeriodBadgeKind; label?: string; title?: string }) {
  const b = BADGE[kind];
  return (
    <span
      className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border text-[11px] font-medium whitespace-nowrap"
      style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)', backgroundColor: 'var(--bg-subtle)' }}
      title={title ?? b.note}
      data-period-badge={kind}
    >
      <CalendarRange size={12} aria-hidden />
      {label ?? b.label}
    </span>
  );
}

/**
 * Banner for a day-level report viewed by week or day whose money columns
 * come from the monthly payroll: says why they are hidden and how to see them.
 */
export function MonthlyAmountsNote({ what = 'Amounts' }: { what?: string }) {
  return (
    <Alert tone="info">
      {what} are paid per month, so they are hidden for a week or a day. Switch to <strong>Monthly</strong> to see them.
    </Alert>
  );
}

/**
 * The period control for pages that pick a payroll run: Monthly only, showing
 * the selected run's month read-only (the run picker beside it decides it).
 */
export function MonthlyRunPeriod({ run }: { run?: { year: number; month: number } | null }) {
  const value = run ? monthPeriod(run.year, run.month) : null;
  return value ? (
    <PeriodFilter value={value} onChange={() => {}} modes={['month']} readOnly />
  ) : (
    <span className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border text-xs" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
      <Lock size={11} aria-hidden /> Monthly — pick a payroll run
    </span>
  );
}
