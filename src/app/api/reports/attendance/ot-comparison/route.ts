/**
 * GET /api/reports/attendance/ot-comparison?year=X&month=Y[&format=csv]
 *     or ?period=week|day&from=&to= — counts and required mandays cover just those days.
 *
 * OT Comparison — the KUN "Overall Comparison Data" sheet: one row per
 * department of the Department master with attendance counts (Present, OOD,
 * CO, CL, EL, WO, LOP, Paid), approved OT hours (overall / on-roll /
 * contract), mandays worked and the manpower requirement vs availability,
 * plus the analysis block under the table. Read-only.
 *
 * - Available Manpower = active employees currently in the department.
 * - Required Manpower  = Department.sanctionedHeadcount (0 when not set).
 * - Required mandays per month = days in the month less Sundays.
 * - Mandays worked = Present + OOD + CO (a half day counts 0.5).
 * - Paid = Present + OOD + CO + CL + EL + other leave + WO + HO (holiday).
 * - Missing-punch days are shown in their own column; they count in neither mandays worked nor paid until the punch is corrected.
 * - OT hours = approved OT minutes; "contract" = employee type name contains "contract".
 */

import { cycleRuleForCompany } from '@/lib/salaryCycleDb';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { loadPaidOtDayKeys } from '@/lib/payroll/paidOtDays';
import { arrangeIndexes, screenTablesFrom } from '@/lib/reportExportOrder';
import { isPeriodError, parseReportPeriod } from '@/lib/reportPeriod';

const round = (n: number, dp = 2) => Math.round(n * 10 ** dp) / 10 ** dp;

function leaveBucket(code: string, name: string): 'cl' | 'el' | 'co' | 'other' {
  const c = code.toUpperCase();
  if (/^CL/.test(c) || /casual/i.test(name)) return 'cl';
  if (/^(EL|PL)/.test(c) || /earned|privilege/i.test(name)) return 'el';
  if (/^CO/.test(c) || /comp/i.test(name)) return 'co';
  return 'other';
}

const dayKey = (d: Date) => d.toISOString().slice(0, 10);

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const format = searchParams.get('format');
  const per = parseReportPeriod(searchParams, await cycleRuleForCompany(scope.companyId));
  if (isPeriodError(per)) return NextResponse.json({ error: per.error }, { status: 400 });
  if (!per) return NextResponse.json({ error: 'year and month are required' }, { status: 400 });
  const { year, month, start, end } = per;
  const dayCount = per.days;
  // Required mandays = days in the period (month, week or day) less Sundays.
  let sundays = 0;
  for (let i = 0; i < dayCount; i++) if (new Date(+start + i * 86_400_000).getUTCDay() === 0) sundays += 1;
  const requiredMandaysPerMonth = dayCount - sundays;

  const [departments, employees, days, leaves] = await Promise.all([
    prisma.department.findMany({
      where: { isActive: true, deletedAt: null },
      select: { id: true, name: true, sanctionedHeadcount: true },
      orderBy: { name: 'asc' },
    }),
    prisma.employee.findMany({
      where: { companyId: scope.companyId, deletedAt: null, status: 'active' },
      select: {
        id: true,
        jobInfos: { where: { effectiveTo: null }, take: 1, select: { departmentId: true, employeeType: { select: { name: true } } } },
      },
    }),
    prisma.dailyAttendance.findMany({
      where: { employee: { companyId: scope.companyId, deletedAt: null }, date: { gte: start, lte: end } },
      select: { employeeId: true, date: true, status: true, otMinutesApproved: true },
    }),
    prisma.leaveApplication.findMany({
      where: { companyId: scope.companyId, status: 'approved', fromDate: { lte: end }, toDate: { gte: start } },
      select: { employeeId: true, fromDate: true, toDate: true, leaveMaster: { select: { code: true, name: true } } },
    }),
  ]);

  const empInfo = new Map<number, { departmentId: number | null; contract: boolean }>();
  for (const e of employees) {
    const j = e.jobInfos[0];
    empInfo.set(e.id, { departmentId: j?.departmentId ?? null, contract: /contract/i.test(j?.employeeType?.name ?? '') });
  }

  // employeeId → date → leave bucket (from the approved applications covering the day)
  const leaveOn = new Map<number, Map<string, 'cl' | 'el' | 'co' | 'other'>>();
  for (const l of leaves) {
    const bucket = leaveBucket(l.leaveMaster.code, l.leaveMaster.name);
    const m = leaveOn.get(l.employeeId) ?? new Map<string, 'cl' | 'el' | 'co' | 'other'>();
    for (let t = Math.max(+l.fromDate, +start); t <= Math.min(+l.toDate, +end); t += 86_400_000) m.set(dayKey(new Date(t)), bucket);
    leaveOn.set(l.employeeId, m);
  }

  type Agg = {
    present: number; ood: number; co: number; cl: number; el: number; wo: number; ho: number; lop: number; mp: number; other: number;
    onrollOt: number; contractOt: number;
  };
  const blank = (): Agg => ({ present: 0, ood: 0, co: 0, cl: 0, el: 0, wo: 0, ho: 0, lop: 0, mp: 0, other: 0, onrollOt: 0, contractOt: 0 });
  const agg = new Map<number, Agg>();
  const paidOt = await loadPaidOtDayKeys(employees.map((e) => e.id), start, per.endExclusive);
  for (const d of days) {
    const info = empInfo.get(d.employeeId);
    if (!info || info.departmentId == null) continue;
    const a = agg.get(info.departmentId) ?? blank();
    const s = d.status.toLowerCase();
    if (s === 'present') a.present += 1;
    else if (s === 'halfday') a.present += 0.5;
    else if (s === 'onduty') a.ood += 1;
    else if (s === 'weeklyoff') a.wo += 1;
    else if (s === 'holiday') a.ho += 1;
    else if (s === 'lop' || s === 'absent') a.lop += 1;
    else if (s === 'missingpunch') a.mp += 1;
    else if (s === 'leave') {
      const b = leaveOn.get(d.employeeId)?.get(dayKey(new Date(d.date))) ?? 'other';
      a[b] += 1;
    }
    // Paid OT only — approved, settled as OT, eligible (see paidOtDays.ts).
    const otHrs = paidOt.has(`${d.employeeId}|${dayKey(new Date(d.date))}`) ? (d.otMinutesApproved ?? 0) / 60 : 0;
    if (otHrs > 0) (info.contract ? (a.contractOt += otHrs) : (a.onrollOt += otHrs));
    agg.set(info.departmentId, a);
  }

  const available = new Map<number, number>();
  for (const info of empInfo.values()) if (info.departmentId != null) available.set(info.departmentId, (available.get(info.departmentId) ?? 0) + 1);

  const rows = departments.map((dep, i) => {
    const a = agg.get(dep.id) ?? blank();
    const availableManpower = available.get(dep.id) ?? 0;
    const requiredManpower = dep.sanctionedHeadcount ?? 0;
    const mandaysWorked = a.present + a.ood + a.co;
    const totalMandaysRequired = requiredManpower * requiredMandaysPerMonth;
    return {
      id: dep.id,
      slNo: i + 1,
      department: dep.name,
      present: round(a.present, 1),
      ood: a.ood,
      co: a.co,
      cl: a.cl,
      el: a.el,
      wo: a.wo,
      ho: a.ho,
      lop: a.lop,
      mp: a.mp,
      paid: round(a.present + a.ood + a.co + a.cl + a.el + a.other + a.wo + a.ho, 1),
      overallOtHrs: round(a.onrollOt + a.contractOt),
      onrollOtHrs: round(a.onrollOt),
      contractOtHrs: round(a.contractOt),
      mandaysWorked: round(mandaysWorked, 1),
      availableManpower,
      requiredManpower,
      requiredMandaysPerMonth,
      totalMandaysRequired,
      shortageManpower: requiredManpower - availableManpower,
      shortageMandays: round(totalMandaysRequired - mandaysWorked, 1),
    };
  });

  const sum = (k: keyof (typeof rows)[number]) => round(rows.reduce((s, r) => s + (r[k] as number), 0), 2);
  const totals = {
    present: sum('present'), ood: sum('ood'), co: sum('co'), cl: sum('cl'), el: sum('el'), wo: sum('wo'), ho: sum('ho'), lop: sum('lop'), mp: sum('mp'), paid: sum('paid'),
    overallOtHrs: sum('overallOtHrs'), onrollOtHrs: sum('onrollOtHrs'), contractOtHrs: sum('contractOtHrs'),
    mandaysWorked: sum('mandaysWorked'), availableManpower: sum('availableManpower'), requiredManpower: sum('requiredManpower'),
    requiredMandaysPerMonth: rows.length * requiredMandaysPerMonth, totalMandaysRequired: sum('totalMandaysRequired'),
    shortageManpower: sum('shortageManpower'), shortageMandays: sum('shortageMandays'),
  };

  const mandaysShortageFromManpower = totals.shortageManpower * requiredMandaysPerMonth;
  const otForManpowerShortage = mandaysShortageFromManpower * 8;
  const mandaysLoss = totals.cl + totals.el + totals.lop;
  const otForLeaveLoss = mandaysLoss * 8;
  const totalOtRequired = otForManpowerShortage + otForLeaveLoss;
  const analysis = {
    workingDays: requiredMandaysPerMonth,
    totalMandaysRequired: totals.totalMandaysRequired,
    totalManpowerShortage: totals.shortageManpower,
    mandaysShortageFromManpower,
    otForManpowerShortage,
    mandaysLossCl: totals.cl,
    mandaysLossEl: totals.el,
    mandaysLossLop: totals.lop,
    mandaysLoss,
    otForLeaveLoss,
    totalOtRequired,
    otDoneOnroll: totals.onrollOtHrs,
    otDoneContract: totals.contractOtHrs,
    otDoneOverall: totals.overallOtHrs,
    otSaved: round(totalOtRequired - totals.overallOtHrs),
    otExceedOnroll: round(otForLeaveLoss - totals.onrollOtHrs),
  };

  if (format === 'csv') {
    const head = ['Sl.No', 'Department', 'Present', 'OOD', 'CO', 'CL', 'EL', 'WO', 'HO', 'LOP', 'Missing Punch', 'Paid', 'Overall OT Hrs', 'Onroll OT Hrs', 'Contract OT Hrs',
      'Mandays Worked', 'Available Manpower', 'Required Manpower', 'Required Mandays Per Month', 'Total Mandays Required', 'Shortage of Manpower', 'Shortage of Mandays'];
    const q = (v: string | number) => (typeof v === 'string' && /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : String(v));
    const body = rows.map((r) => [r.slNo, r.department, r.present, r.ood, r.co, r.cl, r.el, r.wo, r.ho, r.lop, r.mp, r.paid, r.overallOtHrs, r.onrollOtHrs, r.contractOtHrs,
      r.mandaysWorked, r.availableManpower, r.requiredManpower, r.requiredMandaysPerMonth, r.totalMandaysRequired, r.shortageManpower, r.shortageMandays]);
    const grand = ['', 'Grand Total', totals.present, totals.ood, totals.co, totals.cl, totals.el, totals.wo, totals.ho, totals.lop, totals.mp, totals.paid, totals.overallOtHrs, totals.onrollOtHrs,
      totals.contractOtHrs, totals.mandaysWorked, totals.availableManpower, totals.requiredManpower, totals.requiredMandaysPerMonth, totals.totalMandaysRequired,
      totals.shortageManpower, totals.shortageMandays];
    // Same column order / hidden columns as the table on screen (?cols=); unchanged without it.
    // The Grand Total row moves with its columns.
    const order = arrangeIndexes(head, screenTablesFrom(searchParams), { aliases: { 'Required Mandays Per Month': 'Required Mandays / Month' } });
    const pick = <V,>(r: V[]) => (order ? order.map((i) => r[i]) : r);
    return new NextResponse([head, ...body, grand].map((r) => pick<string | number>(r).map(q).join(',')).join('\n'), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="ot_comparison_${per.isRange ? `${per.from}_to_${per.to}` : `${year}_${month}`}.csv"`,
        'X-Export-Count': String(rows.length),
      },
    });
  }

  return NextResponse.json({ period: { year, month, mode: per.mode, from: per.from, to: per.to, label: per.label }, rows, totals, analysis });
}
