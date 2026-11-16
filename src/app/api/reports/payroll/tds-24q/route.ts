/**
 * GET /api/reports/payroll/tds-24q?financialYear=2026[&format=csv]
 *
 * TDS 24Q-style quarterly statement (KUN "04_TDS-24Q-FORMAT-QUARTERWISE"):
 * per-employee quarterly salary gross + TDS deducted across the financial
 * year, with PAN where the caller holds employee.kyc.reveal (PAN is
 * encrypted at rest — without the reveal permission the column is masked).
 *
 * Challan / deductor-master sections of the official e-return are not
 * covered — challan payment data is not captured in the system yet.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { decryptField } from '@/lib/crypto';
import { arrangeTable, screenTablesFrom } from '@/lib/reportExportOrder';

const PAYABLE = ['OK', 'PROCESSED', 'PAID'];
const FY_MONTHS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3];
const quarterOf = (m: number) => (m >= 4 && m <= 6 ? 'Q1' : m <= 9 ? 'Q2' : m <= 12 ? 'Q3' : 'Q4');

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  // PAN decryption needs the separate reveal permission.
  let canRevealPan = true;
  const revealErr = await checkSpecificPermission(request, 'employee.kyc.reveal');
  if (revealErr) canRevealPan = false;

  const { searchParams } = new URL(request.url);
  const fy = parseInt(searchParams.get('financialYear') ?? '0') || new Date().getUTCFullYear();
  const format = searchParams.get('format');

  const fyMonths = FY_MONTHS.map((m) => ({ year: m >= 4 ? fy : fy + 1, month: m }));
  const runs = await prisma.payrollRun.findMany({
    // Only finalised runs (approved onwards) — a CALCULATED/draft run is not
    // final pay and must not be reported as such.
    where: { companyId: scope.companyId, status: { in: ['APPROVED', 'LOCKED', 'POSTED'] }, OR: fyMonths },
    select: { id: true, year: true, month: true },
  });
  const runMonth = new Map(runs.map((r) => [r.id, r.month]));

  const lines = runs.length
    ? await prisma.payrollLine.findMany({
        where: { payrollRunId: { in: runs.map((r) => r.id) }, status: { in: PAYABLE } },
        include: {
          employee: {
            select: {
              employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
              kyc: { select: { panNumberEnc: true } },
            },
          },
        },
      })
    : [];

  const byEmp = new Map<number, {
    code: string; name: string; panEnc: string | null;
    gross: Record<string, number>; tds: Record<string, number>;
  }>();
  for (const l of lines) {
    const e = byEmp.get(l.employeeId) ?? {
      code: l.employee.oldEmployeeCode ?? l.employee.employeeCode,
      name: `${l.employee.firstName} ${l.employee.lastName}`.trim(),
      panEnc: l.employee.kyc?.panNumberEnc ?? null,
      gross: { Q1: 0, Q2: 0, Q3: 0, Q4: 0 },
      tds: { Q1: 0, Q2: 0, Q3: 0, Q4: 0 },
    };
    const q = quarterOf(runMonth.get(l.payrollRunId)!);
    e.gross[q] += Number(l.grossEarnings);
    e.tds[q] += Number(l.tds);
    byEmp.set(l.employeeId, e);
  }

  const rows = [...byEmp.values()].sort((a, b) => a.code.localeCompare(b.code)).map((e, i) => {
    const gross = e.gross.Q1 + e.gross.Q2 + e.gross.Q3 + e.gross.Q4;
    const tds = e.tds.Q1 + e.tds.Q2 + e.tds.Q3 + e.tds.Q4;
    return {
      id: i,
      employeeCode: e.code,
      employeeName: e.name,
      pan: canRevealPan && e.panEnc ? decryptField(e.panEnc) : e.panEnc ? 'XXXXXXXXXX (reveal permission required)' : '',
      Q1: e.gross.Q1, Q2: e.gross.Q2, Q3: e.gross.Q3, Q4: e.gross.Q4,
      tdsQ1: e.tds.Q1, tdsQ2: e.tds.Q2, tdsQ3: e.tds.Q3, tdsQ4: e.tds.Q4,
      totalGross: gross,
      totalTds: tds,
    };
  });

  if (format === 'csv') {
    // The screen may show a masked PAN, but the masking text must never reach
    // a file that is used for filing: without the reveal permission the PAN
    // cell is left blank and the header says why. No PAN on record →
    // PANNOTAVBL, the code the TDS return expects.
    const panHeader = canRevealPan ? 'PAN' : 'PAN (hidden — needs KYC reveal permission)';
    const panCell = (r: (typeof rows)[number]) => (!r.pan ? 'PANNOTAVBL' : canRevealPan ? r.pan : '');
    const head = [EMP_ID_LABEL, 'Employee', panHeader, 'Gross Q1', 'Gross Q2', 'Gross Q3', 'Gross Q4', 'Total Gross', 'TDS Q1', 'TDS Q2', 'TDS Q3', 'TDS Q4', 'Total TDS'];
    const body = rows.map((r) => [r.employeeCode, `"${r.employeeName.replace(/"/g, '""')}"`, panCell(r), r.Q1, r.Q2, r.Q3, r.Q4, r.totalGross, r.tdsQ1, r.tdsQ2, r.tdsQ3, r.tdsQ4, r.totalTds]);
    const arranged = arrangeTable(head, body, screenTablesFrom(searchParams), { aliases: { [panHeader]: 'PAN' } });
    return new NextResponse([arranged.headers.join(','), ...arranged.rows.map((r) => r.join(','))].join('\n'), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="tds_24q_fy${fy}.csv"`,
        'X-Export-Count': String(rows.length),
      },
    });
  }

  return NextResponse.json({
    financialYear: fy,
    runs: runs.length,
    panRevealed: canRevealPan,
    rows,
    totals: {
      gross: rows.reduce((s, r) => s + r.totalGross, 0),
      tds: rows.reduce((s, r) => s + r.totalTds, 0),
    },
  });
}
