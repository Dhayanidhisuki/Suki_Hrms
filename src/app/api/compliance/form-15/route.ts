/**
 * GET /api/compliance/form-15?year=[&month=][&format=csv]
 *   Leave with Wages register (Factories Act Form 15, Rules 87–88 TN
 *   Factories Rules).
 *
 *   Without `month` — the yearly register per employee × leave type
 *   (opening, carried-in, accrued, availed, encashed, lapsed, closing)
 *   over LeaveBalance.
 *
 *   With `month` — the KUN monthly register: Part I leave categories
 *   (Earned / Medical / Other / Maternity) with begin / earned / availed /
 *   end balances computed from LeaveTransaction, and Part II the wage
 *   register (days worked, wage heads, statutory deductions, net) from
 *   that month's PayrollLines. format=csv emits both sections.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { prisma } from '@/lib/prisma';

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** KUN Part-I leave buckets by LeaveMaster code/name. */
function leaveBucket(code: string, name: string): 'earned' | 'medical' | 'maternity' | 'other' {
  const c = code.toUpperCase();
  if (c === 'EL' || c === 'PL' || /earned|privilege/i.test(name)) return 'earned';
  if (/^(ML|MAT)/.test(c) || /maternity/i.test(name)) return 'maternity';
  if (/^SL/.test(c) || /sick|medical/i.test(name)) return 'medical';
  return 'other';
}

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.leave.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const year = Number(searchParams.get('year')) || new Date().getUTCFullYear();
  const month = Number(searchParams.get('month')) || 0;
  const format = searchParams.get('format');

  if (!month) {
    const balances = await prisma.leaveBalance.findMany({
      where: { year, employee: { companyId: scope.companyId, deletedAt: null } },
      include: {
        employee: { select: { employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true, status: true } },
        leaveMaster: { select: { code: true, name: true } },
      },
      orderBy: { employee: { employeeCode: 'asc' } },
    });
    return NextResponse.json({
      year,
      data: balances.map((b) => ({
        id: b.id,
        employeeCode: b.employee.oldEmployeeCode ?? b.employee.employeeCode,
        employeeName: `${b.employee.firstName} ${b.employee.lastName}`.trim(),
        leaveType: b.leaveMaster ? `${b.leaveMaster.name} (${b.leaveMaster.code})` : null,
        opening: Number(b.openingBalance),
        carryForwardIn: Number(b.carryForwardIn),
        accrued: Number(b.accrued),
        availed: Number(b.availed),
        encashed: Number(b.encashed),
        lapsed: Number(b.lapsed),
        closing: Number(b.closingBalance),
      })),
    });
  }

  if (month < 1 || month > 12) {
    return NextResponse.json({ error: 'month must be 1-12' }, { status: 400 });
  }
  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const monthEnd = new Date(Date.UTC(year, month, 0));

  // ── Part I — monthly leave register (per employee, category buckets) ────
  const txns = await prisma.leaveTransaction.findMany({
    where: { companyId: scope.companyId, isHeld: false },
    select: { employeeId: true, leaveMasterId: true, txnType: true, txnDate: true, days: true },
  });
  const leaveMasters = await prisma.leaveMaster.findMany({
    select: { id: true, code: true, name: true },
  });
  const masterById = new Map(leaveMasters.map((m) => [m.id, m]));
  const employees = await prisma.employee.findMany({
    where: { companyId: scope.companyId, deletedAt: null, status: 'active' },
    select: {
      id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
      jobInfos: { where: { effectiveTo: null }, take: 1, select: { designation: { select: { name: true } }, department: { select: { name: true } } } },
    },
    orderBy: { employeeCode: 'asc' },
  });

  const BUCKETS = ['earned', 'medical', 'other', 'maternity'] as const;
  type Bucket = (typeof BUCKETS)[number];
  type Cell = { begin: number; earned: number; availed: number; end: number };
  const part1 = employees.map((e) => {
    const cells = Object.fromEntries(BUCKETS.map((b) => [b, { begin: 0, earned: 0, availed: 0, end: 0 }])) as Record<Bucket, Cell>;
    for (const t of txns) {
      if (t.employeeId !== e.id) continue;
      const master = masterById.get(t.leaveMasterId);
      if (!master) continue;
      const b = leaveBucket(master.code, master.name);
      const d = Number(t.days);
      const c = cells[b];
      if (t.txnDate < monthStart) {
        c.begin += d; // signed ledger — opening is the running balance
      } else if (t.txnDate <= monthEnd) {
        if (d > 0 && (t.txnType.startsWith('ACCRUAL') || t.txnType === 'OPENING' || t.txnType === 'CARRY_FORWARD_IN' || t.txnType === 'HR_ADJUSTMENT' || t.txnType === 'HOLD_RELEASE')) c.earned += d;
        else if (d < 0) c.availed += Math.abs(d);
      }
    }
    for (const b of BUCKETS) cells[b].end = cells[b].begin + cells[b].earned - cells[b].availed;
    return {
      employeeCode: e.oldEmployeeCode ?? e.employeeCode,
      employeeName: `${e.firstName} ${e.lastName}`.trim(),
      department: e.jobInfos[0]?.department?.name ?? null,
      designation: e.jobInfos[0]?.designation?.name ?? null,
      leave: cells,
    };
  });

  // ── Part II — wage register for the month ───────────────────────────────
  const run = await prisma.payrollRun.findFirst({
    where: { companyId: scope.companyId, year, month },
    include: {
      lines: {
        include: { components: { include: { salaryComponent: { select: { name: true, code: true, type: true } } } }, employee: { select: { employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } } },
      },
    },
  });

  const wageHeads = (l: NonNullable<typeof run>['lines'][number]) => {
    const heads = { basic: 0, da: 0, hra: 0, other: 0, leaveWages: 0 };
    for (const c of l.components.filter((x) => x.salaryComponent.type === 'earning')) {
      const nm = `${c.salaryComponent.code} ${c.salaryComponent.name}`.toUpperCase();
      const amt = Number(c.amount);
      if (/BASIC/.test(nm)) heads.basic += amt;
      else if (/\bDA\b|DEARNESS/.test(nm)) heads.da += amt;
      else if (/HRA|HOUSE RENT/.test(nm)) heads.hra += amt;
      else if (/LEAVE|ENCASH/.test(nm)) heads.leaveWages += amt;
      else heads.other += amt;
    }
    return heads;
  };

  const part2 = (run?.lines ?? []).map((l) => {
    const w = wageHeads(l);
    const statutory = Number(l.pfEmployee) + Number(l.esiEmployee) + Number(l.lwfAmount);
    const totalDed = statutory + Number(l.professionalTax) + Number(l.tds) + Number(l.otherDeductionsTotal);
    return {
      employeeCode: l.employee.oldEmployeeCode ?? l.employee.employeeCode,
      employeeName: `${l.employee.firstName} ${l.employee.lastName}`.trim(),
      daysWorked: Number(l.payableDays),
      basic: w.basic, da: w.da, hra: w.hra, otherAllowance: w.other,
      otWages: Number(l.otAmount) + Number(l.otIncentiveAmount),
      leaveWages: w.leaveWages,
      grossWages: Number(l.grossEarnings) + Number(l.otherEarningsTotal),
      pf: Number(l.pfEmployee), esi: Number(l.esiEmployee), lwf: Number(l.lwfAmount),
      otherDeductions: Number(l.otherDeductionsTotal),
      totalDeductions: totalDed,
      netWages: Number(l.netSalary),
      paymentDate: run?.lockedAt?.toISOString().slice(0, 10) ?? null,
      remarks: l.status !== 'payable' ? l.status : '',
    };
  });

  if (format === 'csv') {
    const out: string[] = [
      `Form No. 15 — Register of Leave with Wages`,
      `For the month of ${MONTH_SHORT[month - 1]} ${year}`,
      '',
      'PART I — LEAVE',
      'S.No,Worker Identity Number,Name of the Worker,EL Begin,EL Earned,EL Availed,EL Balance,Medical Begin,Medical Availed,Medical Balance,Other Begin,Other Availed,Other Balance,Maternity Begin,Maternity Availed,Maternity Balance,Remarks',
      ...part1.map((r, i) => [
        i + 1, `"${r.employeeCode}"`, `"${r.employeeName}"`,
        r.leave.earned.begin, r.leave.earned.earned, r.leave.earned.availed, r.leave.earned.end,
        r.leave.medical.begin, r.leave.medical.availed, r.leave.medical.end,
        r.leave.other.begin, r.leave.other.availed, r.leave.other.end,
        r.leave.maternity.begin, r.leave.maternity.availed, r.leave.maternity.end,
        '',
      ].join(',')),
      '',
      'PART II — WAGE REGISTER',
      'S.No,Worker Identity Number,Name of the Worker,Days Worked,Basic Wages,DA,HRA,Other Allowance,OT Wages,Leave Wages,Gross Wages,PF,ESI,LWF,Other Deductions,Total Deductions,Net Wages,Date of Payment,Remarks',
      ...part2.map((r, i) => [
        i + 1, `"${r.employeeCode}"`, `"${r.employeeName}"`,
        r.daysWorked, r.basic, r.da, r.hra, r.otherAllowance, r.otWages, r.leaveWages, r.grossWages,
        r.pf, r.esi, r.lwf, r.otherDeductions, r.totalDeductions, r.netWages, r.paymentDate ?? '', `"${r.remarks}"`,
      ].join(',')),
      '',
      ['', 'Grand Total', '',
        part2.reduce((s, r) => s + r.daysWorked, 0), part2.reduce((s, r) => s + r.basic, 0), part2.reduce((s, r) => s + r.da, 0),
        part2.reduce((s, r) => s + r.hra, 0), part2.reduce((s, r) => s + r.otherAllowance, 0), part2.reduce((s, r) => s + r.otWages, 0),
        part2.reduce((s, r) => s + r.leaveWages, 0), part2.reduce((s, r) => s + r.grossWages, 0),
        part2.reduce((s, r) => s + r.pf, 0), part2.reduce((s, r) => s + r.esi, 0), part2.reduce((s, r) => s + r.lwf, 0),
        part2.reduce((s, r) => s + r.otherDeductions, 0), part2.reduce((s, r) => s + r.totalDeductions, 0), part2.reduce((s, r) => s + r.netWages, 0),
        '', '',
      ].join(','),
    ];
    return new NextResponse(out.join('\n'), {
      headers: { 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="form-15-${year}-${String(month).padStart(2, '0')}.csv"` },
    });
  }

  return NextResponse.json({ year, month, part1, part2 });
}
