/**
 * GET /api/reports/employee/dossier?employeeId=&format=json|xlsx
 *
 * Per-employee dossier matching the KUN "Employee Summary" workbook:
 * employee information, classification changes, yearly + monthly salary
 * detail, theoretical (no-LOP) salary, statutory information and leave
 * summary — one JSON payload, or a multi-sheet .xlsx in the same layout.
 *
 * Read-only: sources already-calculated PayrollLine rows, dated JobInfo
 * versions, salary revisions and leave balances. PAN is never decrypted —
 * the sheet only reports whether one is on file.
 */

import { NextRequest, NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { brandPlainSheet } from '@/lib/reportBranding';
import { generatedByFor, loadReportBrand } from '@/lib/reportBrandingServer';

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** FY label for a payroll month — Apr-2025 → "2025 - 2026". */
const fyLabel = (year: number, month: number) =>
  month >= 4 ? `${year} - ${year + 1}` : `${year - 1} - ${year}`;

/** "12 Year(s) 5 Month(s) 6 Day(s)" — same wording as the KUN sheet. */
function servedFor(from: Date, to: Date): string {
  let y = to.getFullYear() - from.getFullYear();
  let m = to.getMonth() - from.getMonth();
  let d = to.getDate() - from.getDate();
  if (d < 0) { m -= 1; d += new Date(to.getFullYear(), to.getMonth(), 0).getDate(); }
  if (m < 0) { y -= 1; m += 12; }
  return `${y} Year(s) ${m} Month(s) ${d} Day(s)`;
}

const num = (v: unknown) => Number(v ?? 0);
const round2 = (n: number) => Math.round(n * 100) / 100;

type LineRow = {
  year: number;
  month: number;
  payableDays: number;
  presentDays: number;
  components: { name: string; type: string; amount: number }[];
  grossTotal: number;
  pf: number; pfEmployer: number; epsEmployer: number;
  esi: number; esiEmployer: number;
  pt: number; tds: number; lwf: number; lom: number;
  healthInsurance: number; lic: number; otherDeductions: number;
  perfIncentive: number; otAmount: number; otIncentive: number;
  dedTotal: number;
  net: number;
  fixedGross: number;
};

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'employee.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const employeeId = parseInt(searchParams.get('employeeId') ?? '', 10);
  if (!Number.isInteger(employeeId)) {
    return NextResponse.json({ error: 'employeeId is required' }, { status: 400 });
  }
  const format = searchParams.get('format') ?? 'json';

  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, companyId: scope.companyId, deletedAt: null },
    select: {
      id: true,
      employeeCode: true,
      oldEmployeeCode: true,
      firstName: true,
      lastName: true,
      fatherName: true,
      status: true,
      personalDetails: { select: { dateOfBirth: true, gender: true } },
      kyc: { select: { pfNumber: true, uanNumber: true, esiNumber: true, panNumberEnc: true } },
      bankDetail: { select: { bankName: true, accountNumber: true, ifscCode: true } },
      exitInterview: { select: { exitDate: true } },
      jobInfos: {
        orderBy: { effectiveFrom: 'asc' },
        select: {
          effectiveFrom: true,
          effectiveTo: true,
          joinDate: true,
          wageType: true,
          esiApplicable: true,
          professionalTaxApplicable: true,
          pfApplicable: true,
          department: { select: { name: true } },
          designation: { select: { name: true } },
          employeeType: { select: { name: true } },
          unit: { select: { name: true } },
          category: { select: { name: true } },
          grade: { select: { name: true } },
        },
      },
      salaryRevisions: {
        orderBy: { effectiveFrom: 'asc' },
        select: {
          effectiveFrom: true,
          effectiveTo: true,
          grossSalary: true,
          components: { select: { amount: true, salaryComponent: { select: { name: true, type: true } } } },
        },
      },
    },
  });
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

  const lines = await prisma.payrollLine.findMany({
    where: { employeeId, payrollRun: { companyId: scope.companyId } },
    include: {
      payrollRun: { select: { year: true, month: true } },
      components: { include: { salaryComponent: { select: { name: true, type: true } } } },
    },
    orderBy: { payrollRun: { year: 'asc' } },
  });
  const attendance = await prisma.monthlyAttendanceSummary.findMany({
    where: { employeeId },
    select: { year: true, month: true, presentDays: true },
  });
  const presentByMonth = new Map(attendance.map((a) => [`${a.year}-${a.month}`, num(a.presentDays)]));

  const leaveBalances = await prisma.leaveBalance.findMany({
    where: { employeeId },
    include: { leaveMaster: { select: { code: true, name: true } } },
    orderBy: [{ year: 'asc' }, { leaveMasterId: 'asc' }],
  });

  // ── Normalise payroll lines ─────────────────────────────────────────────
  const lineRows: LineRow[] = lines.map((l) => {
    const y = l.payrollRun.year;
    const m = l.payrollRun.month;
    const statCols = num(l.pfEmployee) + num(l.esiEmployee) + num(l.professionalTax) + num(l.tds);
    return {
      year: y,
      month: m,
      payableDays: num(l.payableDays),
      presentDays: presentByMonth.get(`${y}-${m}`) ?? num(l.payableDays),
      components: l.components.map((c) => ({
        name: c.salaryComponent.name,
        type: c.salaryComponent.type,
        amount: num(c.amount),
      })),
      grossTotal: num(l.grossEarnings) + num(l.otherEarningsTotal),
      pf: num(l.pfEmployee),
      pfEmployer: num(l.pfEmployer),
      epsEmployer: num(l.epsEmployer),
      esi: num(l.esiEmployee),
      esiEmployer: num(l.esiEmployer),
      pt: num(l.professionalTax),
      tds: num(l.tds),
      lwf: num(l.lwfAmount),
      lom: num(l.lomAmount),
      healthInsurance: num(l.healthInsurance),
      lic: num(l.licAmount),
      otherDeductions: num(l.otherDeductionsTotal),
      perfIncentive: num(l.performanceIncentive),
      otAmount: num(l.otAmount),
      otIncentive: num(l.otIncentiveAmount),
      dedTotal: statCols + num(l.otherDeductionsTotal),
      net: num(l.netSalary),
      fixedGross: num(l.fixedGross),
    };
  });

  // ── Sheet 1: Employee Information ───────────────────────────────────────
  const job = employee.jobInfos.find((j) => j.effectiveTo === null) ?? employee.jobInfos[employee.jobInfos.length - 1];
  const joinDate = employee.jobInfos[0]?.joinDate ?? null;
  const firstRun = lineRows[0] ?? null;
  const statutory: string[] = [];
  if (job?.pfApplicable ?? true) statutory.push('PF');
  if (job?.esiApplicable) statutory.push('ESI');
  if (job?.professionalTaxApplicable) statutory.push('PT');
  if (lineRows.some((l) => l.tds > 0)) statutory.push('TDS');

  const hasCanteen = lineRows.some((l) => l.components.some((c) => /canteen/i.test(c.name)));
  const info: [string, string | null][] = [
    ['Employee current details', `${employee.firstName} ${employee.lastName}`.trim() + ` (${employee.oldEmployeeCode ?? employee.employeeCode})`],
    ['Date of Birth', employee.personalDetails?.dateOfBirth?.toISOString().slice(0, 10) ?? null],
    ['Date of joining', joinDate?.toISOString().slice(0, 10) ?? null],
    ['Salary Calc From', firstRun ? `${firstRun.year}-${String(firstRun.month).padStart(2, '0')}-01` : null],
    ['Served for as on ' + new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }), joinDate ? servedFor(joinDate, new Date()) : null],
    ['Statutory Applicable', statutory.join('/') || null],
    ['PF No.', employee.kyc?.pfNumber ?? null],
    ['UAN No.', employee.kyc?.uanNumber ?? null],
    ['ESI No.', employee.kyc?.esiNumber ?? null],
    ['PAN No.', employee.kyc?.panNumberEnc ? 'On file' : null],
    ['Designation', job?.designation?.name ?? null],
    ['Department', job?.department?.name ?? null],
    ['Branch / Unit', job?.unit?.name ?? null],
    ['Bank Name', employee.bankDetail?.bankName ?? null],
    ['CANTEEN', hasCanteen ? 'Y' : 'N'],
    ['CATEGORY', job?.employeeType?.name ?? job?.category?.name ?? null],
    ['Status', employee.status],
  ];

  // ── Sheet 2: Classification changes — diff consecutive job versions ─────
  type JobRow = NonNullable<typeof employee>['jobInfos'][number];
  const CLASS_FIELDS: [string, (j: JobRow) => string | null][] = [
    ['Designation', (j) => j.designation?.name ?? null],
    ['Department', (j) => j.department?.name ?? null],
    ['Branch / Unit', (j) => j.unit?.name ?? null],
    ['Category', (j) => j.employeeType?.name ?? j.category?.name ?? null],
    ['Attendance', (j) => j.wageType ?? null],
  ];
  const classificationChanges: { effectiveDate: string; classification: string; previous: string | null; changed: string | null }[] = [];
  for (let i = 1; i < employee.jobInfos.length; i++) {
    const prev = employee.jobInfos[i - 1];
    const cur = employee.jobInfos[i];
    for (const [label, pick] of CLASS_FIELDS) {
      const a = pick(prev);
      const b = pick(cur);
      if (a !== b) {
        classificationChanges.push({
          effectiveDate: cur.effectiveFrom.toISOString().slice(0, 10),
          classification: label,
          previous: a,
          changed: b,
        });
      }
    }
  }

  // ── Sheets 3–5: salary detail — component heads × months ────────────────
  // Pay heads in first-seen order (earnings then deductions), matching KUN's
  // "every salary head gets a column" approach rather than a fixed list.
  const headOrder: string[] = [];
  for (const l of lineRows) {
    for (const c of l.components.filter((x) => x.type === 'earning')) if (!headOrder.includes(c.name)) headOrder.push(c.name);
  }
  const dedHeadOrder: string[] = [];
  for (const l of lineRows) {
    for (const c of l.components.filter((x) => x.type === 'deduction')) if (!dedHeadOrder.includes(c.name)) dedHeadOrder.push(c.name);
  }

  const earnOf = (l: LineRow, name: string) => l.components.filter((c) => c.type === 'earning' && c.name === name).reduce((s, c) => s + c.amount, 0);
  const dedOf = (l: LineRow, name: string) => l.components.filter((c) => c.type === 'deduction' && c.name === name).reduce((s, c) => s + c.amount, 0);

  const monthly = lineRows.map((l) => {
    const earningVals = headOrder.map((h) => earnOf(l, h));
    const dedVals = dedHeadOrder.map((h) => dedOf(l, h));
    return {
      monthLabel: `${MONTH_SHORT[l.month - 1]}-${String(l.year).slice(-2)}`,
      fy: fyLabel(l.year, l.month),
      payDays: l.payableDays,
      presentDays: l.presentDays,
      earnings: earningVals,
      gross: l.grossTotal,
      statutory: { pf: l.pf, esi: l.esi, pt: l.pt, tds: l.tds, lwf: l.lwf, lom: l.lom, healthInsurance: l.healthInsurance, lic: l.lic },
      otherDeductions: dedVals,
      dedTotal: l.dedTotal,
      net: l.net,
      pms: { fixed: l.perfIncentive, earned: l.perfIncentive, pct: null as number | null, net: l.perfIncentive },
      ot: { amount: l.otAmount, incentive: l.otIncentive },
      fixedGross: l.fixedGross,
    };
  });

  // FY subtotals + grand total over the same shape.
  type MonthRow = (typeof monthly)[number];
  const sumRows = (rows: MonthRow[]) => ({
    payDays: round2(rows.reduce((s, r) => s + r.payDays, 0)),
    presentDays: round2(rows.reduce((s, r) => s + r.presentDays, 0)),
    earnings: headOrder.map((_, i) => round2(rows.reduce((s, r) => s + r.earnings[i], 0))),
    gross: round2(rows.reduce((s, r) => s + r.gross, 0)),
    statutory: {
      pf: round2(rows.reduce((s, r) => s + r.statutory.pf, 0)),
      esi: round2(rows.reduce((s, r) => s + r.statutory.esi, 0)),
      pt: round2(rows.reduce((s, r) => s + r.statutory.pt, 0)),
      tds: round2(rows.reduce((s, r) => s + r.statutory.tds, 0)),
      lwf: round2(rows.reduce((s, r) => s + r.statutory.lwf, 0)),
      lom: round2(rows.reduce((s, r) => s + r.statutory.lom, 0)),
      healthInsurance: round2(rows.reduce((s, r) => s + r.statutory.healthInsurance, 0)),
      lic: round2(rows.reduce((s, r) => s + r.statutory.lic, 0)),
    },
    otherDeductions: dedHeadOrder.map((_, i) => round2(rows.reduce((s, r) => s + r.otherDeductions[i], 0))),
    dedTotal: round2(rows.reduce((s, r) => s + r.dedTotal, 0)),
    net: round2(rows.reduce((s, r) => s + r.net, 0)),
    pms: {
      fixed: round2(rows.reduce((s, r) => s + r.pms.fixed, 0)),
      earned: round2(rows.reduce((s, r) => s + r.pms.earned, 0)),
      pct: null as number | null,
      net: round2(rows.reduce((s, r) => s + r.pms.net, 0)),
    },
    ot: { amount: round2(rows.reduce((s, r) => s + r.ot.amount, 0)), incentive: round2(rows.reduce((s, r) => s + r.ot.incentive, 0)) },
    fixedGross: round2(rows.reduce((s, r) => s + r.fixedGross, 0)),
  });

  const fys = [...new Set(monthly.map((m) => m.fy))].sort();
  const monthlyBlocks = fys.map((fy) => ({
    fy,
    rows: monthly.filter((m) => m.fy === fy),
    subTotal: sumRows(monthly.filter((m) => m.fy === fy)),
  }));
  const grandTotal = sumRows(monthly);

  // Yearly view: pay heads as rows, FYs as columns + Total.
  const yearlyHeads: { label: string; byFy: number[]; total: number }[] = [
    { label: 'PayDays', byFy: monthlyBlocks.map((b) => b.subTotal.payDays), total: grandTotal.payDays },
    { label: 'Present Days', byFy: monthlyBlocks.map((b) => b.subTotal.presentDays), total: grandTotal.presentDays },
    ...headOrder.map((h, i) => ({ label: h, byFy: monthlyBlocks.map((b) => b.subTotal.earnings[i]), total: grandTotal.earnings[i] })),
    { label: 'Gross Total', byFy: monthlyBlocks.map((b) => b.subTotal.gross), total: grandTotal.gross },
    { label: 'PF', byFy: monthlyBlocks.map((b) => b.subTotal.statutory.pf), total: grandTotal.statutory.pf },
    { label: 'ESI', byFy: monthlyBlocks.map((b) => b.subTotal.statutory.esi), total: grandTotal.statutory.esi },
    { label: 'PT', byFy: monthlyBlocks.map((b) => b.subTotal.statutory.pt), total: grandTotal.statutory.pt },
    { label: 'TDS', byFy: monthlyBlocks.map((b) => b.subTotal.statutory.tds), total: grandTotal.statutory.tds },
    { label: 'LWF', byFy: monthlyBlocks.map((b) => b.subTotal.statutory.lwf), total: grandTotal.statutory.lwf },
    ...dedHeadOrder.map((h, i) => ({ label: h, byFy: monthlyBlocks.map((b) => b.subTotal.otherDeductions[i]), total: grandTotal.otherDeductions[i] })),
    { label: 'Ded. Total', byFy: monthlyBlocks.map((b) => b.subTotal.dedTotal), total: grandTotal.dedTotal },
    { label: 'Net Amount', byFy: monthlyBlocks.map((b) => b.subTotal.net), total: grandTotal.net },
    { label: 'PMS NET', byFy: monthlyBlocks.map((b) => b.subTotal.pms.net), total: grandTotal.pms.net },
  ];

  // ── Theoretical salary — the fixed structure in force each month ────────
  // Full-pay view: what the month would have paid at 100% attendance, from
  // the dated salary revision in force on the month's first day.
  const theoretical = lineRows.map((l) => {
    const monthStart = new Date(l.year, l.month - 1, 1);
    const rev = employee.salaryRevisions.find((r) => r.effectiveFrom <= monthStart && (r.effectiveTo === null || r.effectiveTo >= monthStart));
    const earnHeads = (rev?.components ?? []).filter((c) => c.salaryComponent.type === 'earning');
    const dedHeads = (rev?.components ?? []).filter((c) => c.salaryComponent.type === 'deduction');
    const gross = earnHeads.reduce((s, c) => s + num(c.amount), 0);
    const ded = dedHeads.reduce((s, c) => s + num(c.amount), 0) + (l.lwf > 0 ? l.lwf : 0);
    const daysInMonth = new Date(l.year, l.month, 0).getDate();
    return {
      monthLabel: `${MONTH_SHORT[l.month - 1]}-${String(l.year).slice(-2)}`,
      fy: fyLabel(l.year, l.month),
      payDays: daysInMonth,
      earnings: headOrder.map((h) => round2(earnHeads.filter((c) => c.salaryComponent.name === h).reduce((s, c) => s + num(c.amount), 0))),
      gross: round2(gross),
      deductions: dedHeadOrder.map((h) => round2(dedHeads.filter((c) => c.salaryComponent.name === h).reduce((s, c) => s + num(c.amount), 0))),
      dedTotal: round2(ded),
      net: round2(gross - ded),
    };
  });
  const theoBlocks = fys.map((fy) => {
    const rows = theoretical.filter((r) => r.fy === fy);
    return {
      fy,
      rows,
      subTotal: {
        payDays: rows.reduce((s, r) => s + r.payDays, 0),
        earnings: headOrder.map((_, i) => round2(rows.reduce((s, r) => s + r.earnings[i], 0))),
        gross: round2(rows.reduce((s, r) => s + r.gross, 0)),
        deductions: dedHeadOrder.map((_, i) => round2(rows.reduce((s, r) => s + r.deductions[i], 0))),
        dedTotal: round2(rows.reduce((s, r) => s + r.dedTotal, 0)),
        net: round2(rows.reduce((s, r) => s + r.net, 0)),
      },
    };
  });

  // ── Statutory Information — FY × heads, employee/employer ───────────────
  const statutoryByFy = fys.map((fy) => {
    const rows = lineRows.filter((l) => fyLabel(l.year, l.month) === fy);
    return {
      fy,
      employee: {
        pf: round2(rows.reduce((s, l) => s + l.pf, 0)),
        esi: round2(rows.reduce((s, l) => s + l.esi, 0)),
        pt: round2(rows.reduce((s, l) => s + l.pt, 0)),
        tds: round2(rows.reduce((s, l) => s + l.tds, 0)),
      },
      employer: {
        pf: round2(rows.reduce((s, l) => s + l.pfEmployer, 0)),
        esi: round2(rows.reduce((s, l) => s + l.esiEmployer, 0)),
      },
      // pfEmployer already excludes EPS (payrollCalculation: pfEmployer =
      // employerTotal − epsEmployer), so the PF split is the two columns.
      pfSplit: {
        epf: round2(rows.reduce((s, l) => s + l.pfEmployer, 0)),
        eps: round2(rows.reduce((s, l) => s + l.epsEmployer, 0)),
      },
    };
  });

  // ── Leave Summary ───────────────────────────────────────────────────────
  const leaveSummary = leaveBalances.map((b) => ({
    year: b.year,
    leave: b.leaveMaster.name,
    code: b.leaveMaster.code,
    opening: num(b.openingBalance) + num(b.carryForwardIn),
    allotted: num(b.accrued),
    availed: num(b.availed),
    encashed: num(b.encashed),
    lapsed: num(b.lapsed) + num(b.expired),
    adjusted: num(b.adjusted),
    closing: num(b.closingBalance),
  }));

  const dossier = {
    info,
    classificationChanges,
    salaryHeads: headOrder,
    deductionHeads: dedHeadOrder,
    yearly: { fys, heads: yearlyHeads },
    monthly: { fys: monthlyBlocks, grandTotal },
    theoretical: { fys: theoBlocks },
    statutory: statutoryByFy,
    leaveSummary,
    revisionCount: employee.salaryRevisions.length,
  };

  if (format === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    const s1 = wb.addWorksheet('Employee Information');
    for (const [k, v] of info) s1.addRow([k, v ?? '']);
    const s2 = wb.addWorksheet('Classification changes');
    s2.addRow(['Effective date', 'Classification', 'Previous', 'Changed']);
    for (const c of classificationChanges) s2.addRow([c.effectiveDate, c.classification, c.previous ?? '', c.changed ?? '']);

    const s3 = wb.addWorksheet('Salary details yearly');
    s3.addRow(['Salary Heads', ...fys, 'Total']);
    for (const h of yearlyHeads) s3.addRow([h.label, ...h.byFy, h.total]);

    const s4 = wb.addWorksheet('Salary details monthly');
    s4.addRow(['Month Year', 'PayDays', 'Present Days', ...headOrder, 'Gross Total', 'PF', 'ESI', 'PT', 'TDS', 'LWF', 'LOM', ...dedHeadOrder, 'Ded.Total', 'Net Amount', 'PMS INC FI', 'PMS NET']);
    const pushMonthRow = (ws: ExcelJS.Worksheet, label: string, r: { payDays: number; presentDays: number; earnings: number[]; gross: number; statutory: { pf: number; esi: number; pt: number; tds: number; lwf: number; lom: number }; otherDeductions: number[]; dedTotal: number; net: number; pms?: { fixed: number; net: number } }) =>
      ws.addRow([label, r.payDays, r.presentDays, ...r.earnings, r.gross, r.statutory.pf, r.statutory.esi, r.statutory.pt, r.statutory.tds, r.statutory.lwf, r.statutory.lom, ...r.otherDeductions, r.dedTotal, r.net, r.pms?.fixed ?? 0, r.pms?.net ?? 0]);
    for (const b of monthlyBlocks) {
      for (const r of b.rows) pushMonthRow(s4, r.monthLabel, r);
      pushMonthRow(s4, 'Sub Total', b.subTotal);
    }
    pushMonthRow(s4, 'Grand Total', grandTotal);

    const s5 = wb.addWorksheet('Theoretical Salary Info.');
    s5.addRow(['Month Year', 'PayDays', ...headOrder, 'Gross Total', ...dedHeadOrder, 'Ded.Total', 'Net Amount']);
    for (const b of theoBlocks) {
      for (const r of b.rows) s5.addRow([r.monthLabel, r.payDays, ...r.earnings, r.gross, ...r.deductions, r.dedTotal, r.net]);
      s5.addRow(['Sub Total', b.subTotal.payDays, ...b.subTotal.earnings, b.subTotal.gross, ...b.subTotal.deductions, b.subTotal.dedTotal, b.subTotal.net]);
    }
    s5.addRow([]);
    s5.addRow([`Salary rate changed ${employee.salaryRevisions.length} time(s).`]);

    const s6 = wb.addWorksheet('Statutory Information');
    s6.addRow(['Statutory Heads', '', 'PF', 'ESI', 'PT', 'TDS']);
    for (const fy of statutoryByFy) {
      s6.addRow([fy.fy, 'Employee', fy.employee.pf, fy.employee.esi, fy.employee.pt, fy.employee.tds]);
      s6.addRow(['', 'Employer', fy.employer.pf, fy.employer.esi, '', '']);
      s6.addRow([]);
    }
    s6.addRow(['PF Information', '', 'EPF', 'EPS']);
    s6.addRow(['Total', '', statutoryByFy.reduce((s, f) => s + f.pfSplit.epf, 0), statutoryByFy.reduce((s, f) => s + f.pfSplit.eps, 0)]);

    const s7 = wb.addWorksheet('Leave Summary');
    s7.addRow(['Year', 'Leave Name', 'Previous Balance', 'Allotted', 'Availed', 'Encashed', 'Lapsed', 'Adjusted', 'Cl. Balance']);
    for (const l of leaveSummary) s7.addRow([l.year, l.leave, l.opening, l.allotted, l.availed, l.encashed, l.lapsed, l.adjusted, l.closing]);

    const code = employee.oldEmployeeCode ?? employee.employeeCode;
    // Company letterhead (client logo left, Suki logo right) and signature
    // footer on every sheet. A brand that can't be read never stops the file.
    const brand = await loadReportBrand(scope.companyId, await generatedByFor(request.headers, scope.companyId)).catch(() => null);
    if (brand) {
      const who = `${code} · ${`${employee.firstName} ${employee.lastName ?? ''}`.trim()}`;
      wb.eachSheet((ws) => brandPlainSheet(wb, ws, brand, { title: ws.name, subtitle: who, headerRow: ws !== s1 }));
    }

    const buf = await wb.xlsx.writeBuffer();
    return new NextResponse(Buffer.from(buf), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="Employee-Summary-${code}.xlsx"`,
      },
    });
  }

  return NextResponse.json({ data: dossier });
}
