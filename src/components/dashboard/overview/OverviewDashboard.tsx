/**
 * Org-wide HR dashboard rendered on `/`.
 *
 * Everything on this page comes from one call to /api/dashboard/overview —
 * the panels below slice that single payload rather than each fetching their
 * own endpoint. Any slice that came back empty renders PanelEmpty instead of
 * a chart, so a sparse database reads as "no data yet" and never as an
 * invented figure.
 *
 * Every chart is one of the shared components in @/components/ui/ReportCharts,
 * ported from the Suki Tools module — so tooltips, grids, bar caps and the
 * entrance animation match across both apps and the series colour follows the
 * live theme accent. Status colours (present/leave/absent, approved/pending/
 * rejected) stay as CSS theme tokens, since those carry meaning and must not
 * change when the accent does.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { AttendanceGauge } from '@/components/ui/AttendanceGauge';
import {
  ReportAreaChart,
  ReportBarChart,
  ReportLineChart,
  ReportStackedBarChart,
} from '@/components/ui/ReportCharts';
import { Panel, PanelEmpty, Row } from './Panel';
import { DashboardStatCard } from './DashboardStatCard';
import { AttendanceOverviewChart } from './AttendanceOverviewChart';
import type { OverviewData } from './types';

/**
 * Fields the overview API added after `OverviewData` was written. All are
 * optional so an older payload still renders (with the old fallbacks).
 */
type OverviewPayload = Omit<OverviewData, 'attendanceToday' | 'salaryCost' | 'statutory' | 'payrollRun' | 'attrition'> & {
  attendanceToday: OverviewData['attendanceToday'] & { other?: number; off?: number; counted?: number };
  salaryCost: Array<OverviewData['salaryCost'][number] & { totalEarnings?: number }>;
  statutory: (NonNullable<OverviewData['statutory']> & { epsEmployer?: number }) | null;
  payrollRun: (NonNullable<OverviewData['payrollRun']> & {
    payAtRiskEstimate?: number;
    holdLinesWithoutHistory?: number;
  }) | null;
  attrition: OverviewData['attrition'] & {
    joins12m?: number;
    openingHeadcount?: number;
    closingHeadcount?: number;
    averageHeadcount?: number;
  };
};

// ── formatting ───────────────────────────────────────────────────────────────

const nf = new Intl.NumberFormat('en-IN');

/**
 * Status colours. Recharts writes these straight into SVG fills and cannot
 * resolve `var(--color-success)`, so they are literals rather than theme tokens.
 * They must not follow the accent: green/amber/red mean approved/pending/
 * rejected regardless of which theme is on.
 */
const SUCCESS = '#10b981';
/** Gauge slices. Meaning-carrying, so they do not follow the theme accent. */
const GAUGE_PRESENT = '#6d4aff';
const GAUGE_LATE = '#a3e635';
const GAUGE_LEAVE = '#facc15';
const GAUGE_ABSENT = '#f26b6b';
/** Weekly-off / holiday / missing punch — neutral, carries no verdict. */
const GAUGE_OTHER = '#94a3b8';
const WARNING = '#f59e0b';
const DANGER = '#f43f5e';

const LEAVE_SERIES = [
  { key: 'approved', name: 'Approved', label: 'Approved', color: SUCCESS },
  { key: 'pending', name: 'Pending', label: 'Pending', color: WARNING },
  { key: 'rejected', name: 'Rejected', label: 'Rejected', color: DANGER },
];

/** ₹ in Indian short scale — what an Indian payroll reader expects to see. */
function inrShort(n: number) {
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`;
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(2)} L`;
  return `₹${nf.format(Math.round(n))}`;
}

function inr(n: number) {
  return `₹${nf.format(Math.round(n))}`;
}

// ── page ─────────────────────────────────────────────────────────────────────

export default function OverviewDashboard() {
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Bumped by Retry — the effect below is the only place that fetches, so a
  // retry is a re-run of it rather than a second code path.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/dashboard/overview');
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          // The permission gate returns `required` and `roleId` alongside the
          // message — surfacing them turns "Forbidden" into something an admin
          // can actually act on (which permission, which role).
          const detail = [
            body.required ? `needs ${body.required}` : null,
            body.roleId !== undefined ? `role #${body.roleId}` : null,
          ].filter(Boolean).join(' · ');
          throw new Error(
            `${body.error ?? `Request failed (${res.status})`}${detail ? ` (${detail})` : ''}`
          );
        }
        const json = await res.json();
        if (!cancelled) { setData(json); setError(null); }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load dashboard');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [attempt]);

  const retry = useCallback(() => {
    setLoading(true);
    setAttempt((a) => a + 1);
  }, []);

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-[1440px] space-y-5">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="card h-[132px] animate-pulse" />
          ))}
        </div>
        <div className="grid gap-5 lg:grid-cols-2">
          {[1, 2].map((i) => <div key={i} className="card h-[340px] animate-pulse" />)}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto w-full max-w-[1440px]">
        <div className="card p-6">
          <h2 className="text-[15px] font-bold" style={{ color: 'var(--text-primary)' }}>
            Dashboard unavailable
          </h2>
          <p className="mt-2 text-[13px]" style={{ color: 'var(--text-muted)' }}>
            {error ?? 'No data returned.'}
          </p>
          <button
            type="button"
            onClick={retry}
            className="mt-4 rounded-full border px-4 py-2 text-[12px] font-semibold"
            style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const { headcount, attendanceToday, pendingApprovals, attendanceTrend,
          leaveByStatus, salaryCost, statutory,
          settledRun, payrollRun, attrition } = data;

  // The newest run is often an empty draft for the month ahead, so the money
  // KPI reports the last run that was actually calculated.
  const latestCost = [...salaryCost].reverse().find((c) => c.gross > 0) ?? null;
  // Gross holds recurring components only; OT and other earnings sit in
  // otherEarningsTotal, so the cost figure is gross + other earnings.
  const earningsOf = (c: { gross: number; totalEarnings?: number }) => c.totalEarnings ?? c.gross;
  const asOf = new Date(data.asOf).toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });

  // Late is a subset of present, so it is carved out rather than added — the
  // five slices have to sum to the number of people actually marked today.
  const lateToday = Math.min(attendanceToday.late ?? 0, attendanceToday.present);
  const otherToday =
    attendanceToday.other ??
    Math.max(0, attendanceToday.marked - attendanceToday.present - attendanceToday.onLeave - attendanceToday.absent);
  // Rate denominator: marked rows minus weekly-offs and holidays.
  const countedToday = attendanceToday.counted ?? attendanceToday.marked;
  const gaugeSegments = [
    { label: 'Present', value: attendanceToday.present - lateToday, color: GAUGE_PRESENT },
    { label: 'Late', value: lateToday, color: GAUGE_LATE },
    { label: 'On Leave', value: attendanceToday.onLeave, color: GAUGE_LEAVE },
    { label: 'Absent', value: attendanceToday.absent, color: GAUGE_ABSENT },
    { label: 'Other', value: otherToday, color: GAUGE_OTHER },
  ];

  // Employer PF = EPF (pfEmployer) + EPS (epsEmployer, its own column).
  const pfEmployerTotal = statutory ? statutory.pfEmployer + (statutory.epsEmployer ?? 0) : 0;
  const statutoryTotal = statutory
    ? statutory.pfEmployee + pfEmployerTotal + statutory.esiEmployee +
      statutory.esiEmployer + statutory.professionalTax + statutory.tds
    : 0;

  const hasAttrition = attrition.months.some((m) => m.exits > 0);

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-5">
      {/* Greeting */}
      <div>
        <h1 className="text-[17px] font-bold" style={{ color: 'var(--text-primary)' }}>
          Welcome back
        </h1>
        <p className="text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
          Today&apos;s people operations
        </p>
      </div>

      {/* KPI row */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <DashboardStatCard
          label="Total Headcount"
          value={headcount.total}
          count={headcount.total}
          hint={`${headcount.byDepartment.length} department${headcount.byDepartment.length === 1 ? '' : 's'}`}
        />
        <DashboardStatCard
          label="Present Today"
          value={attendanceToday.marked > 0 ? attendanceToday.present : '—'}
          count={attendanceToday.marked > 0 ? attendanceToday.present : undefined}
          hint={
            attendanceToday.marked > 0 && attendanceToday.rate != null
              ? `${attendanceToday.rate}% of ${nf.format(countedToday)} due (excl. week-off/holiday)`
              : attendanceToday.marked > 0
                ? 'Week-off / holiday for everyone marked'
                : 'Attendance not marked for today yet'
          }
        />
        <DashboardStatCard
          label="Pending Approvals"
          value={pendingApprovals.total}
          count={pendingApprovals.total}
          hint={`${pendingApprovals.leave} leave · ${pendingApprovals.overtime} OT · ${pendingApprovals.compOff} comp-off`}
        />
        <DashboardStatCard
          label="Monthly Salary Cost"
          value={latestCost ? inrShort(earningsOf(latestCost)) : '—'}
          count={latestCost ? earningsOf(latestCost) : undefined}
          format={inrShort}
          hint={
            latestCost
              ? latestCost.totalEarnings != null
                ? `${latestCost.label} total earnings · incl. ${inrShort(latestCost.ot)} OT`
                : `${latestCost.label} gross · excl. ${inrShort(latestCost.ot)} OT`
              : 'No payroll run calculated yet'
          }
        />
        <DashboardStatCard
          label="Attrition (12 mo)"
          value={hasAttrition ? `${attrition.rate}%` : '—'}
          count={hasAttrition ? attrition.rate : undefined}
          format={(n) => `${n.toFixed(1)}%`}
          hint={
            hasAttrition
              ? attrition.averageHeadcount != null
                ? `${attrition.totalExits12m} exit${attrition.totalExits12m === 1 ? '' : 's'} ÷ avg headcount ${nf.format(attrition.averageHeadcount)}`
                : `${attrition.totalExits12m} exit${attrition.totalExits12m === 1 ? '' : 's'} vs headcount today`
              : 'No exit records in the last 12 months'
          }
        />
      </div>

      {/* Lead row: the period trend beside today's live gauge */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <AttendanceOverviewChart overview={data.attendanceOverview} />

        <Panel title="Attendance" caption="Track real-time attendance">
          <AttendanceGauge
            segments={gaugeSegments}
            height={210}
            centerValue={
              attendanceToday.marked > 0
                ? attendanceToday.rate != null
                  ? `${nf.format(attendanceToday.present)} (${attendanceToday.rate}%)`
                  : nf.format(attendanceToday.present)
                : '—'
            }
            centerCaption={
              attendanceToday.marked > 0
                ? `present of ${nf.format(countedToday)} due · ${nf.format(attendanceToday.marked)} marked`
                : undefined
            }
          />
          <div className="mt-auto pt-3">
            <Row label={<Legend color={GAUGE_LATE}>Late arrivals</Legend>} value={nf.format(lateToday)} />
            <Row
              label={<Legend color={GAUGE_OTHER}>Other (week-off / holiday / missing punch)</Legend>}
              value={nf.format(otherToday)}
            />
            <Row label="Not marked yet" value={nf.format(attendanceToday.unmarked)} />
          </div>
        </Panel>
      </div>

      {/* Headcount + attendance trend */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
        <Panel title="Headcount by Department" caption={`Active employees · ${nf.format(headcount.total)} total`}>
          {headcount.byDepartment.length === 0 ? (
            <PanelEmpty message="No active employees with a department assigned." />
          ) : (
            <div style={{ height: Math.max(220, headcount.byDepartment.length * 34) }}>
              <ReportBarChart
                data={headcount.byDepartment}
                xKey="department"
                yKey="count"
                horizontal
                categoryWidth={132}
                seriesName="Employees"
              />
            </div>
          )}
        </Panel>

        <Panel title="Attendance %" caption="Weekly average · last 12 weeks">
          {attendanceTrend.length === 0 ? (
            <PanelEmpty message="No attendance marked in the last 12 weeks." />
          ) : (
            <div style={{ height: 300 }}>
              <ReportAreaChart
                data={attendanceTrend}
                xKey="label"
                yKey="rate"
                color={SUCCESS}
                seriesName="Present"
                domain={[0, 100]}
                axisFormatter={(v) => `${v}%`}
                valueFormatter={(v) => `${v}%`}
              />
            </div>
          )}
        </Panel>
      </div>

      {/* Leave / cost / attrition */}
      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title="Leave Applications by Status" caption="Last 6 months">
          {leaveByStatus.length === 0 ? (
            <PanelEmpty message="No leave applied for in the last 6 months." />
          ) : (
            <>
              <div style={{ height: 240 }}>
                <ReportStackedBarChart
                  data={leaveByStatus}
                  xKey="label"
                  series={LEAVE_SERIES}
                />
              </div>
              <div className="mt-3 flex flex-wrap gap-4 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                {LEAVE_SERIES.map((l) => (
                  <span key={l.label} className="flex items-center gap-1.5">
                    <i className="h-2.5 w-2.5 rounded-sm" style={{ background: l.color }} />
                    {l.label}
                  </span>
                ))}
              </div>
            </>
          )}
        </Panel>

        <Panel title="Salary Cost Trend" caption="Total earnings (gross + OT & other) · last 6 payroll runs">
          {salaryCost.length === 0 ? (
            <PanelEmpty message="No payroll run has been calculated yet." />
          ) : (
            <div style={{ height: 280 }}>
              <ReportBarChart
                data={salaryCost.map((c) => ({ ...c, totalEarnings: earningsOf(c) }))}
                xKey="label"
                yKey="totalEarnings"
                seriesName="Total earnings"
                yAxisWidth={62}
                axisFormatter={inrShort}
                valueFormatter={inr}
              />
            </div>
          )}
        </Panel>

        <Panel title="Attrition" caption="Exits per month · last 12 months">
          {!hasAttrition ? (
            <PanelEmpty message="No exit records in the last 12 months." />
          ) : (
            <div style={{ height: 280 }}>
              <ReportLineChart
                data={attrition.months}
                xKey="label"
                yKey="exits"
                color={DANGER}
                seriesName="Exits"
                valueFormatter={(v) => nf.format(v)}
              />
            </div>
          )}
        </Panel>
      </div>

      {/* Statutory / payroll pipeline */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <Panel
          title="Statutory Summary"
          caption={settledRun ? `${settledRun.label} · payable to authorities` : 'No payroll run'}
        >
          {!statutory || statutoryTotal === 0 ? (
            <PanelEmpty message="No statutory amounts calculated yet." />
          ) : (
            <table className="w-full text-[12.5px]">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--border-main)' }}>
                  <th className="pb-2 text-left text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Head</th>
                  <th className="pb-2 text-right text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Employee</th>
                  <th className="pb-2 text-right text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Employer</th>
                  <th className="pb-2 text-right text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Total</th>
                </tr>
              </thead>
              <tbody>
                {[
                  {
                    head: statutory.epsEmployer != null ? 'Provident Fund (PF) · er incl. EPS' : 'Provident Fund (PF)',
                    ee: statutory.pfEmployee,
                    er: pfEmployerTotal,
                  },
                  { head: 'ESI', ee: statutory.esiEmployee, er: statutory.esiEmployer },
                  { head: 'Professional Tax', ee: statutory.professionalTax, er: null },
                  { head: 'TDS (Income Tax)', ee: statutory.tds, er: null },
                ].map((r) => (
                  <tr key={r.head} className="border-b" style={{ borderColor: 'var(--border-main)' }}>
                    <td className="py-2.5" style={{ color: 'var(--text-muted)' }}>{r.head}</td>
                    <td className="py-2.5 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(r.ee)}</td>
                    <td className="py-2.5 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.er === null ? '—' : inr(r.er)}</td>
                    <td className="py-2.5 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(r.ee + (r.er ?? 0))}</td>
                  </tr>
                ))}
                <tr>
                  <td className="pt-2.5 font-bold" style={{ color: 'var(--text-primary)' }}>Total Statutory</td>
                  <td colSpan={3} className="pt-2.5 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                    {inr(statutoryTotal)}
                  </td>
                </tr>
              </tbody>
            </table>
          )}
        </Panel>

        <Panel
          title="Payroll Processing Status"
          caption={payrollRun ? `Run #${payrollRun.id} · ${payrollRun.label}` : undefined}
        >
          {!payrollRun ? (
            <PanelEmpty message="No payroll run created yet." />
          ) : (
            <>
              <Stages current={payrollRun.status} />
              <div className="mt-4">
                <Row label="Employees in run" value={nf.format(payrollRun.totalLines)} />
                <Row label="Salary cleared" value={nf.format(payrollRun.clearedLines)} />
                <Row
                  label="Employees on hold"
                  value={
                    <span style={{ color: payrollRun.holdLines > 0 ? 'var(--color-warning)' : undefined }}>
                      {nf.format(payrollRun.holdLines)}
                    </span>
                  }
                />
                {payrollRun.payAtRiskEstimate != null ? (
                  <Row
                    label="Net pay at risk (hold, est.)"
                    value={
                      <span title="Estimated from each held employee's last OK payroll line — attendance holds zero the held line's own amounts">
                        {inr(payrollRun.payAtRiskEstimate)}
                      </span>
                    }
                  />
                ) : (
                  <Row label="Gross at risk (hold)" value={inr(payrollRun.grossAtRisk)} />
                )}
              </div>
            </>
          )}
        </Panel>
      </div>

      <p className="pb-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
        Live data from your HRMS database · as on {asOf}
      </p>
    </div>
  );
}

function Legend({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-2">
      <i className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} />
      {children}
    </span>
  );
}

/**
 * PayrollRun.status chain. VALIDATED/SUBMITTED are optional stages (they only
 * run when PayrollWorkflowConfig enables them), so they're shown but a run
 * that skips them still lights up everything before its current stage.
 */
const STAGES = ['DRAFT', 'CALCULATED', 'VALIDATED', 'SUBMITTED', 'APPROVED', 'LOCKED', 'POSTED'];

function Stages({ current }: { current: string }) {
  const idx = STAGES.indexOf(current);
  return (
    <div className="flex gap-0.5 overflow-hidden rounded-lg">
      {STAGES.map((s, i) => {
        const done = idx >= 0 && i <= idx;
        return (
          <div
            key={s}
            className="flex-1 px-1 py-2 text-center text-[9.5px] font-semibold uppercase tracking-wide"
            style={{
              background: done ? 'var(--color-info)' : 'var(--chart-track)',
              color: done ? '#ffffff' : 'var(--text-muted)',
            }}
            title={s}
          >
            {s.slice(0, 4)}
          </div>
        );
      })}
    </div>
  );
}
