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

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  ReportBulletChart,
} from '@/components/ui/ReportCharts';
import { OverlayModal } from '@/components/ui/OverlayModal';
import EmployeeAvatar from '@/components/employees/EmployeeAvatar';
import { StatusBadge, statusTone, toneColors } from '@/components/ui';
import { Panel, PanelEmpty, Row } from './Panel';
import { DashboardStatCard } from './DashboardStatCard';
import { AttendanceOverviewChart } from './AttendanceOverviewChart';
import { AttendanceTodayPanel } from './AttendanceTodayPanel';
import { DepartmentHeadcountPanel } from './DepartmentHeadcountPanel';
import { OvertimePanel } from './OvertimePanel';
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

/** 'Sep 2026' — same label the payroll pages print for a run period. */
function runMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month - 1, 1))
    .toLocaleString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

// ── page ─────────────────────────────────────────────────────────────────────

export default function OverviewDashboard() {
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Clicked bar in the Salary Cost Trend — drives the run-breakdown dialog.
  const [salarySel, setSalarySel] = useState<{
    label: string; gross: number; totalEarnings: number; net: number; ot: number;
  } | null>(null);
  // The overview payload only details the newest run; the processing-status
  // list comes from the same endpoint the real page uses, fetched in
  // parallel so the payroll panel mirrors it (status badge, employees, hold).
  const [payrollRuns, setPayrollRuns] = useState<Array<{
    id: number; year: number; month: number; status: string;
    _count: { lines: number }; holdCount?: number;
  }> | null>(null);
  // Bumped by Retry — the effect below is the only place that fetches, so a
  // retry is a re-run of it rather than a second code path.
  const [attempt, setAttempt] = useState(0);
  // The signed-in employee — for the "Welcome back, <name>" greeting and the
  // avatar beside it (photo when uploaded, initials disc otherwise).
  const [firstName, setFirstName] = useState<string | null>(null);
  const [lastName, setLastName] = useState<string>('');
  const [photoPath, setPhotoPath] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/me')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j) => {
        if (cancelled) return;
        const full: string | null = j.employeeName ?? j.email?.split('@')[0] ?? null;
        const first = full?.trim().split(/\s+/)[0];
        // Employee names are stored ALL-CAPS; email prefixes are lowercase —
        // a greeting reads better title-cased either way.
        setFirstName(first ? first.charAt(0).toUpperCase() + first.slice(1).toLowerCase() : null);
        setLastName(j.employeeLastName ?? '');
        setPhotoPath(j.employeePhotoPath ?? null);
      })
      .catch(() => { /* greeting just falls back to "Welcome back" */ });
    return () => { cancelled = true; };
  }, []);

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

  useEffect(() => {
    let cancelled = false;
    fetch('/api/payroll/runs')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j) => {
        if (!cancelled) setPayrollRuns((j.data ?? []).slice(0, 5));
      })
      .catch(() => {
        // Keep the single-run overview view as the fallback on any failure.
        if (!cancelled) setPayrollRuns([]);
      });
    return () => { cancelled = true; };
  }, []);

  const retry = useCallback(() => {
    setLoading(true);
    setAttempt((a) => a + 1);
  }, []);

  if (loading) {
    return (
      <div className="w-full space-y-5">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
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
      <div className="w-full">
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

  const { headcount, attendanceToday, pendingApprovals,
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
  // Rate denominator: marked rows minus weekly-offs and holidays.
  const countedToday = attendanceToday.counted ?? attendanceToday.marked;

  // Employer PF = EPF (pfEmployer) + EPS (epsEmployer, its own column).
  const pfEmployerTotal = statutory ? statutory.pfEmployer + (statutory.epsEmployer ?? 0) : 0;
  const statutoryTotal = statutory
    ? statutory.pfEmployee + pfEmployerTotal + statutory.esiEmployee +
      statutory.esiEmployer + statutory.professionalTax + statutory.tds
    : 0;
  const statutoryEmployeeShare = statutory
    ? statutory.pfEmployee + statutory.esiEmployee + statutory.professionalTax + statutory.tds
    : 0;
  const statutoryEmployerShare = statutoryTotal - statutoryEmployeeShare;

  const hasAttrition = attrition.months.some((m) => m.exits > 0);

  return (
    <div className="w-full space-y-5">
      {/* Greeting */}
      <div className="flex items-center gap-3">
        <EmployeeAvatar
          firstName={firstName ?? ''}
          lastName={lastName}
          photoPath={photoPath}
          size={40}
        />
        <div>
          <h1 className="text-[17px] font-bold" style={{ color: 'var(--text-primary)' }}>
            Welcome back{firstName ? `, ${firstName}` : ''}
          </h1>
          <p className="text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
            Today&apos;s people operations
          </p>
        </div>
      </div>

      {/* KPI row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <DashboardStatCard
          label="Total Headcount"
          value={headcount.total}
          count={headcount.total}
          hint={`${headcount.byDepartment.length} department${headcount.byDepartment.length === 1 ? '' : 's'}`}
          href="/employees"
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
          href="/workforce/attendance/daily"
        />
        <DashboardStatCard
          label="Pending Approvals"
          value={pendingApprovals.total}
          count={pendingApprovals.total}
          hint={`${pendingApprovals.leave} leave · ${pendingApprovals.overtime} OT · ${pendingApprovals.compOff} comp-off`}
          href="/approvals"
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
          href="/payroll/outputs/summary"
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
          href="/employees/separation/exit-interview"
        />
      </div>

      {/* Lead row: the period trend beside today's live gauge */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <AttendanceOverviewChart overview={data.attendanceOverview} />

        <AttendanceTodayPanel today={attendanceToday} asOf={data.asOf} />
      </div>

      {/* Headcount + overtime */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
        <DepartmentHeadcountPanel headcount={headcount} />
        <OvertimePanel asOf={data.asOf} />
      </div>

      {/* Leave / cost / attrition */}
      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title="Leave Applications by Status" caption="Last 6 months">
          {leaveByStatus.length === 0 ? (
            <PanelEmpty
              message="No leave applications on record yet."
              href="/workforce/leave/history"
              linkLabel="Open leave applications"
            />
          ) : (
            <>
              <div style={{ height: 240 }}>
                <ReportBulletChart
                  data={leaveByStatus.map((r) => ({
                    ...r,
                    total: r.approved + r.pending + r.rejected,
                  }))}
                  xKey="label"
                  yKey="approved"
                  trackKey="total"
                  seriesName="Approved"
                  trackName="All applications"
                  color={SUCCESS}
                />
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-4 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                {LEAVE_SERIES.map((l) => (
                  <span key={l.label} className="flex items-center gap-1.5">
                    <i className="h-2.5 w-2.5 rounded-sm" style={{ background: l.color }} />
                    {l.label}
                  </span>
                ))}
                <Link
                  href="/workforce/leave/history"
                  className="ml-auto font-semibold hover:underline"
                  style={{ color: 'var(--primary)' }}
                >
                  All applications →
                </Link>
              </div>
            </>
          )}
        </Panel>

        <Panel title="Salary Cost Trend" caption="Total earnings (gross + OT & other) · last 6 payroll runs">
          {salaryCost.length === 0 ? (
            <PanelEmpty
              message="No payroll run has been created yet."
              href="/payroll/outputs/summary"
              linkLabel="Open payroll summary"
            />
          ) : (
            <>
              <div style={{ height: 240 }} className="chart-clickable">
                <ReportBulletChart
                  data={salaryCost.map((c) => ({
                    ...c,
                    totalEarnings: earningsOf(c),
                    // Runs opened but never populated stay as faded pills —
                    // the eye reads them as "exists, no money" not "missing".
                    dim: earningsOf(c) > 0 ? 1 : 0.3,
                  }))}
                  xKey="label"
                  yKey="totalEarnings"
                  opacityKey="dim"
                  seriesName="Total earnings"
                  trackName="Highest run"
                  yAxisWidth={62}
                  axisFormatter={inrShort}
                  valueFormatter={inr}
                  onBarClick={(row) => {
                    const r = row as typeof salarySel;
                    if (r) setSalarySel(r);
                  }}
                />
              </div>
              <p className="mt-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Click a bar for the run breakdown · faded runs were opened but not populated
              </p>
            </>
          )}
        </Panel>

        <Panel title="Attrition" caption="Exits per month · last 12 months">
          {!hasAttrition ? (
            <PanelEmpty
              message="No exit records in the last 12 months — headcount is stable."
              href="/employees/separation/exit-interview"
              linkLabel="Open exit interviews"
            />
          ) : (
            <>
              <div style={{ height: 240 }}>
                <ReportBulletChart
                  data={attrition.months}
                  xKey="label"
                  yKey="exits"
                  color={DANGER}
                  seriesName="Exits"
                  trackName="Peak month"
                  valueFormatter={(v) => nf.format(v)}
                />
              </div>
              <p className="mt-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {attrition.totalExits12m} exit{attrition.totalExits12m === 1 ? '' : 's'} in 12 months
                {attrition.averageHeadcount != null
                  ? ` · ${attrition.rate}% of avg headcount ${nf.format(attrition.averageHeadcount)}`
                  : ''}
                {' · '}
                <Link
                  href="/employees/separation/exit-interview"
                  className="font-semibold hover:underline"
                  style={{ color: 'var(--primary)' }}
                >
                  Exit interviews →
                </Link>
              </p>
            </>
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
            <>
              {/* Headline total with the EE/ER split it is made of — the two
                  contributions are what an employer actually pays out. */}
              <div
                className="mb-3 flex items-end justify-between gap-3 rounded-xl border px-4 py-3"
                style={{ borderColor: 'var(--border-main)', background: 'var(--bg-subtle)' }}
              >
                <div>
                  <p className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    Total payable{settledRun ? ` · ${settledRun.label}` : ''}
                  </p>
                  <p className="mt-0.5 text-[20px] font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                    {inr(statutoryTotal)}
                  </p>
                </div>
                <div className="text-right text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  <p>
                    <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: 'var(--primary)' }} />
                    Employee <b className="tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(statutoryEmployeeShare)}</b>
                  </p>
                  <p>
                    <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: 'var(--color-info)' }} />
                    Employer <b className="tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(statutoryEmployerShare)}</b>
                  </p>
                </div>
              </div>
              <div className="mb-4 flex h-1.5 overflow-hidden rounded-full" style={{ background: 'var(--bg-subtle)' }}>
                <div
                  className="h-full"
                  style={{
                    width: `${statutoryTotal > 0 ? (statutoryEmployeeShare / statutoryTotal) * 100 : 0}%`,
                    background: 'var(--primary)',
                  }}
                />
                <div className="h-full flex-1" style={{ background: 'var(--color-info)' }} />
              </div>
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
                  ].map((r) => {
                    // Heads with nothing owed stay in the table for
                    // completeness but visually recede behind the real figures.
                    const zero = r.ee + (r.er ?? 0) === 0;
                    return (
                      <tr key={r.head} className={`border-b ${zero ? 'opacity-45' : ''}`} style={{ borderColor: 'var(--border-main)' }}>
                        <td className="py-2.5" style={{ color: 'var(--text-muted)' }}>{r.head}</td>
                        <td className="py-2.5 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(r.ee)}</td>
                        <td className="py-2.5 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.er === null ? '—' : inr(r.er)}</td>
                        <td className="py-2.5 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(r.ee + (r.er ?? 0))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </>
          )}
          <p className="mt-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            <Link
              href="/payroll/statutory"
              className="font-semibold hover:underline"
              style={{ color: 'var(--primary)' }}
            >
              Statutory reports →
            </Link>
          </p>
        </Panel>

        <Panel
          title="Payroll Processing Status"
          caption={payrollRuns && payrollRuns.length > 0
            ? `Latest ${payrollRuns.length} run${payrollRuns.length === 1 ? '' : 's'}`
            : payrollRun ? `Run #${payrollRun.id} · ${payrollRun.label}` : undefined}
        >
          {payrollRuns === null ? (
            <div className="flex flex-1 items-center justify-center py-10 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
              Loading payroll runs…
            </div>
          ) : payrollRuns.length > 0 ? (
            <>
              {/* Same shape as the Payroll Processing Status page: period,
                  workflow status, employees (with holds), open-in-run link —
                  plus a mini track showing how far each run is in the chain. */}
              <div
                className="flex items-center gap-3 border-b pb-2 text-[10px] font-semibold uppercase tracking-wider"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}
              >
                <span className="flex-1">Period · Run</span>
                <span className="w-[104px]">Stage</span>
                <span className="w-14 text-right">Status</span>
                <span className="w-[68px] text-right">Employees</span>
                <span className="w-11 text-right" />
              </div>
              <div>
                {payrollRuns.map((r) => {
                  const stageIdx = STAGES.indexOf(r.status);
                  const pct = stageIdx >= 0 ? ((stageIdx + 1) / STAGES.length) * 100 : 0;
                  const empty = r._count.lines === 0;
                  return (
                    <div
                      key={r.id}
                      className="flex items-center gap-3 border-b py-2.5 text-[12.5px] last:border-b-0"
                      style={{ borderColor: 'var(--border-main)' }}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold leading-tight" style={{ color: 'var(--text-primary)' }}>
                          {runMonth(r.year, r.month)}
                        </p>
                        <p className="text-[10.5px] leading-tight" style={{ color: 'var(--text-muted)' }}>
                          Run #{r.id}
                        </p>
                      </div>
                      <div className="w-[104px]">
                        <div
                          className="h-1.5 w-full overflow-hidden rounded-full"
                          style={{ background: 'var(--bg-subtle)' }}
                          title={`${r.status} — stage ${stageIdx + 1} of ${STAGES.length}`}
                        >
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${pct}%`, background: toneColors(statusTone(r.status)).fg }}
                          />
                        </div>
                        <p className="mt-1 text-[9.5px] uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                          {stageIdx + 1}/{STAGES.length}
                        </p>
                      </div>
                      <span className="w-14 text-right">
                        <StatusBadge tone={statusTone(r.status)}>{r.status.slice(0, 4)}</StatusBadge>
                      </span>
                      <span
                        className={`w-[68px] text-right tabular-nums ${empty ? 'opacity-50' : ''}`}
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {nf.format(r._count.lines)}
                        {(r.holdCount ?? 0) > 0 ? (
                          <span style={{ color: 'var(--color-warning)' }}> ·{r.holdCount}h</span>
                        ) : null}
                      </span>
                      <Link
                        href={`/payroll/processing/salary?runId=${r.id}`}
                        className="w-11 shrink-0 text-right font-semibold hover:underline"
                        style={{ color: 'var(--primary)' }}
                      >
                        Open →
                      </Link>
                    </div>
                  );
                })}
              </div>
              <p className="mt-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                <Link
                  href="/dashboard/payroll-processing-status"
                  className="font-semibold hover:underline"
                  style={{ color: 'var(--primary)' }}
                >
                  All payroll runs →
                </Link>
              </p>
            </>
          ) : !payrollRun ? (
            <PanelEmpty message="No payroll run created yet." />
          ) : (
            <>
              <Stages current={payrollRun.status} />
              {payrollRun.totalLines === 0 ? (
                <div
                  className="mt-4 rounded-xl border border-dashed px-4 py-4 text-[12.5px]"
                  style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}
                >
                  Run opened for {payrollRun.label} — no employee lines calculated
                  into it yet.
                  {settledRun && settledRun.label !== payrollRun.label ? (
                    <>
                      {' '}Last run with pay data:{' '}
                      <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {settledRun.label}
                      </span>
                      .
                    </>
                  ) : null}
                </div>
              ) : (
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
              )}
              <p className="mt-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                <Link
                  href="/dashboard/payroll-processing-status"
                  className="font-semibold hover:underline"
                  style={{ color: 'var(--primary)' }}
                >
                  Payroll processing →
                </Link>
              </p>
            </>
          )}
        </Panel>
      </div>

      <OverlayModal
        open={salarySel != null}
        onClose={() => setSalarySel(null)}
        title={salarySel ? `${salarySel.label} payroll` : 'Payroll run'}
        subtitle="Earnings breakdown for this payroll run"
        size="md"
      >
        {!salarySel ? null : salarySel.totalEarnings <= 0 ? (
          <p className="pb-6 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
            This run was opened but no earnings were calculated into it — its
            lines are empty or were never populated.
          </p>
        ) : (
          <table className="w-full text-[12.5px]">
            <tbody>
              {[
                { label: 'Gross earnings', value: inr(salarySel.gross) },
                {
                  label: 'Other earnings (OT, allowances, bonus)',
                  value: inr(salarySel.totalEarnings - salarySel.gross),
                },
                { label: 'of which overtime', value: inr(salarySel.ot), muted: true },
                { label: 'Total earnings', value: inr(salarySel.totalEarnings), bold: true },
                { label: 'Net payable', value: inr(salarySel.net) },
              ].map((r) => (
                <tr key={r.label} className="border-b last:border-b-0" style={{ borderColor: 'var(--border-main)' }}>
                  <td className="py-2.5" style={{ color: 'var(--text-muted)' }}>{r.label}</td>
                  <td
                    className={`py-2.5 text-right tabular-nums ${r.bold ? 'font-bold' : 'font-medium'}`}
                    style={{ color: r.muted ? 'var(--text-muted)' : 'var(--text-primary)' }}
                  >
                    {r.value}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="pb-6 pt-3 text-[11px]">
          <Link
            href="/payroll/outputs/summary"
            className="font-semibold hover:underline"
            style={{ color: 'var(--primary)' }}
            onClick={() => setSalarySel(null)}
          >
            Open payroll summary →
          </Link>
        </p>
      </OverlayModal>

      <p className="pb-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
        Live data from your HRMS database · as on {asOf}
      </p>
    </div>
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
