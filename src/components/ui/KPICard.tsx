'use client';

import type { ReactNode } from 'react';
import Icon, { type IconName } from '@/components/layout/NavIcons';
import { AnimatedCountUp } from './AnimatedCountUp';
import { AutoHide } from './HiddenPanels';

export type KPITone = 'success' | 'warning' | 'danger' | 'info' | 'accent';

export type KPITrendDirection = 'up' | 'down' | 'neutral';

export interface KPITrend {
  direction?: KPITrendDirection;
  /** Highlighted delta, e.g. "$31.2K" */
  value?: string;
  /** Muted comparison label, e.g. "vs last month" */
  label?: string;
}

const toneStyles: Record<KPITone, { bg: string; fg: string }> = {
  success: { bg: 'var(--color-success-bg)', fg: 'var(--color-success)' },
  warning: { bg: 'var(--color-warning-bg)', fg: 'var(--color-warning)' },
  danger: { bg: 'var(--color-danger-bg)', fg: 'var(--color-danger)' },
  info: { bg: 'var(--color-info-bg)', fg: 'var(--color-info)' },
  accent: { bg: 'var(--primary-light)', fg: 'var(--primary)' },
};

const DEFAULT_ICON_NAMES: Record<KPITone, IconName> = {
  warning: 'workforce', // Clock
  info: 'employee', // Users
  success: 'package',
  danger: 'alert-circle',
  accent: 'reports', // BarChart3
};

const TREND_COLOR: Record<KPITrendDirection, string> = {
  up: 'var(--color-success)',
  down: 'var(--color-danger)',
  neutral: 'var(--text-muted)',
};

/** A string that is purely an integer count — "46", "2,475", "-12". Only
 * these animate when passed as `value`; decimals / percents / currency
 * strings ("89.2%", "₹1,200") stay static — rounding them mid-tween would
 * corrupt the display. For those, callers should use `count` + `format`. */
const INTEGER_STRING_RE = /^\s*-?\d{1,3}(,\d{3})*\s*$|^\s*-?\d+\s*$/;

interface KPICardProps {
  label: string;
  value: string | number;
  /** Animate to this number and render it through `format`. */
  count?: number;
  /** Formats each animation frame, e.g. a currency or percentage. */
  format?: (n: number) => string;
  /** Caption under the value. A node, so a page can lead it with a status icon. */
  subtitle?: ReactNode;
  /**
   * Unit rendered after the value in muted type, e.g. "Members" in
   * "18 Members". For a figure measured against a ceiling use `progress`.
   */
  suffix?: string;
  /** Colours the caption — use for a caption that reports a state, not a note. */
  subtitleTone?: KPITone;
  /** Small chip beside the value, e.g. "63.6%" next to a count. */
  badge?: string;
  /**
   * Draws the card in its tone's colour — for a figure that is asking to be
   * acted on (unassigned reports, overdue items), not merely reported.
   */
  highlight?: boolean;
  /** Inline call to action in the footer, e.g. "Resolve (4)". */
  action?: { label: string; onClick: () => void };
  tone?: KPITone;
  icon?: ReactNode;
  animationDuration?: number;
  trend?: KPITrend;
  /**
   * Renders "<value> / <max> <label>" plus a fill bar under the number, for a
   * figure that only means something against a ceiling (headcount vs
   * sanctioned, spend vs budget). Takes the place of the footer line.
   */
  progress?: { max: number; label?: string };
  title?: string;
  className?: string;
  /**
   * Opt-in: let the footer line wrap (up to two lines) instead of cutting it
   * off with "…" — for narrow cards such as a 5-across dashboard row at 100%
   * zoom. The trend pill ("Unpaid risk") then stays on one line. Absent, the
   * footer renders exactly as before.
   */
  wrapFooter?: boolean;
}

function KPICardBody({
  label,
  value,
  subtitle,
  tone = 'info',
  icon,
  suffix,
  subtitleTone,
  badge,
  highlight = false,
  action,
  animationDuration = 600,
  count,
  format,
  trend,
  progress,
  title,
  className = '',
  wrapFooter = false,
}: KPICardProps) {
  const style = toneStyles[tone];
  const defaultIconName = DEFAULT_ICON_NAMES[tone];
  const direction = trend?.direction ?? 'up';
  const trendIconName: IconName = direction === 'down' ? 'arrow-down' : direction === 'neutral' ? 'minus' : 'arrow-up';
  const hasTrend = Boolean(trend?.value);
  // Clamped so an over-ceiling figure (headcount above sanctioned) fills the
  // bar instead of overflowing the card, and a zero ceiling cannot divide by 0.
  const numericValue = typeof count === 'number' ? count : typeof value === 'number' ? value : 0;
  const pct = progress && progress.max > 0
    ? Math.min(100, Math.max(0, (numericValue / progress.max) * 100))
    : 0;
  const footerLabel = trend?.label ?? subtitle;
  const hasFooter = hasTrend || Boolean(footerLabel) || Boolean(action);

  return (
    <div
      title={title}
      className={`relative flex h-full min-h-[132px] flex-col overflow-hidden rounded-2xl border p-5 transition-all duration-200 hover:-translate-y-0.5 ${className}`.trim()}
      style={{
        // Soft tone wash fading to the card colour, as in the reference.
        background: highlight
          ? style.bg
          : `linear-gradient(135deg, color-mix(in srgb, ${style.fg} 11%, var(--bg-card)) 0%, var(--bg-card) 88%)`,
        borderColor: highlight ? style.fg : `color-mix(in srgb, ${style.fg} 14%, var(--border-main))`,
        boxShadow: `0 6px 18px -8px color-mix(in srgb, ${style.fg} 38%, transparent), 0 1px 2px rgba(16,24,40,0.05)`,
      }}
    >
      {/* Tinted corner tab behind the icon chip */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-0 top-0 h-[52px] w-[78px] rounded-bl-[28px]"
        style={{ backgroundColor: `color-mix(in srgb, ${style.fg} 9%, transparent)` }}
      />

      <div className="relative flex items-start justify-between gap-3">
        <p className="pt-1 text-[13px] font-medium leading-tight" style={{ color: 'var(--text-secondary)' }}>
          {label}
        </p>
        {/* White icon chip */}
        <div
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl [&_svg]:h-5 [&_svg]:w-5"
          style={{
            backgroundColor: 'var(--bg-card)',
            color: style.fg,
            boxShadow: '0 2px 8px -2px rgba(16,24,40,0.14)',
          }}
        >
          {icon ?? <Icon name={defaultIconName} />}
        </div>
      </div>

      <div className="relative mt-2 flex items-baseline gap-1.5">
        <p
          className="text-[26px] font-bold leading-none tracking-tight tabular-nums"
          style={{ color: 'var(--text-primary)' }}
        >
        {/* `count` + `format` let a currency or percentage figure count up too;
            a number — or a string that is plainly an integer count — animates
            on its own; anything else (an em dash for "no data", "89.2%") is
            printed as-is. */}
        {typeof count === 'number' ? (
          <AnimatedCountUp value={count} duration={animationDuration} format={format} />
        ) : typeof value === 'number' || (typeof value === 'string' && INTEGER_STRING_RE.test(value)) ? (
          <AnimatedCountUp value={value} duration={animationDuration} />
        ) : (
            value
          )}
        </p>
        {progress ? (
          <span className="text-[13px] font-medium tabular-nums" style={{ color: 'var(--text-muted)' }}>
            / {progress.max.toLocaleString('en-IN')} {progress.label}
          </span>
        ) : badge ? (
          <span
            className="rounded-md px-1.5 py-0.5 text-[12px] font-semibold tabular-nums"
            style={{ backgroundColor: highlight ? 'var(--bg-card)' : style.bg, color: style.fg }}
          >
            {badge}
          </span>
        ) : suffix ? (
          <span className="text-[15px] font-medium" style={{ color: 'var(--text-muted)' }}>
            {suffix}
          </span>
        ) : null}
      </div>

      {progress ? (
        <div className="mt-auto pt-3">
          <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--border-main)' }}>
            <div
              className="h-full rounded-full transition-[width] duration-500"
              style={{
                width: `${pct}%`,
                backgroundColor: style.fg,
              }}
            />
          </div>
        </div>
      ) : hasFooter ? (
        <div
          className={`mt-auto flex min-h-[20px] gap-1 pt-3 text-[12px] ${
            wrapFooter ? 'flex-wrap items-center gap-x-1.5 gap-y-0.5 leading-snug' : 'items-center leading-none'
          }`}
        >
          {hasTrend ? (
            <span className={`inline-flex items-center gap-1 ${wrapFooter ? 'shrink-0 whitespace-nowrap' : ''}`}>
              <Icon name={trendIconName} className="h-3.5 w-3.5 shrink-0 self-center" style={{ color: TREND_COLOR[direction] }} />
              <span className="font-medium tabular-nums" style={{ color: TREND_COLOR[direction] }}>
                {trend!.value}
              </span>
            </span>
          ) : null}
          {footerLabel ? (
            <span
              className={`min-w-0 items-center gap-1 font-medium [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:shrink-0 ${
                wrapFooter ? 'line-clamp-2' : 'flex truncate'
              }`}
              style={{ color: subtitleTone ? toneStyles[subtitleTone].fg : 'var(--text-muted)' }}
            >
              {footerLabel}
            </span>
          ) : null}
          {action ? (
            <button
              type="button"
              onClick={action.onClick}
              className="ml-auto shrink-0 cursor-pointer font-semibold underline underline-offset-2 hover:opacity-80"
              style={{ color: 'var(--primary)' }}
            >
              {action.label}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** A KPI tile. Inside the Reports module it also carries the corner "−" (see HiddenPanels). */
export default function KPICard(props: KPICardProps) {
  return (
    <AutoHide title={props.label}>
      <KPICardBody {...props} />
    </AutoHide>
  );
}
