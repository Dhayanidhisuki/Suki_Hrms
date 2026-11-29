/**
 * GET  /api/employees/[id]/ctc   — full CTC revision history, newest first.
 *        ?format=csv[&revisionId=] — the KUN "Annexure-I CTC Break Up"
 *        sheet for one revision (default: current) in the prescribed
 *        A salary-breakup / B employer-contribution / C annual-CTC layout.
 * POST /api/employees/[id]/ctc   — add a new CTC revision, closing whatever
 *                                   revision was current. Same versioning
 *                                   approach as Salary Revisions — see that
 *                                   route's header. Manually entered values
 *                                   only; no CTC/PF/ESI/gratuity formulas
 *                                   invented here.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkEmployeePermission } from '@/lib/rbac-employee';
import { ctcSchema } from '@/lib/validations/employee';
import { logActivity } from '@/lib/activity-log';
import { empId } from '@/lib/employeeId';

const M = (v: unknown) => Number(v ?? 0);

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const employeeId = parseInt(id);

  if (request.nextUrl.searchParams.get('format') !== 'csv') {
    const data = await prisma.employeeCtc.findMany({
      where: { employeeId },
      orderBy: { effectiveFrom: 'desc' },
      include: { components: { include: { salaryComponent: { select: { id: true, code: true, name: true, grossTier: true } } } } },
    });
    return NextResponse.json({ data });
  }

  const revisionId = Number(request.nextUrl.searchParams.get('revisionId')) || null;
  const ctc = revisionId
    ? await prisma.employeeCtc.findFirst({ where: { id: revisionId, employeeId } })
    : await prisma.employeeCtc.findFirst({ where: { employeeId, effectiveTo: null } });
  if (!ctc) return NextResponse.json({ error: 'No CTC revision for this employee' }, { status: 404 });

  const [employee, components, company] = await Promise.all([
    prisma.employee.findFirst({
      where: { id: employeeId, deletedAt: null },
      select: {
        firstName: true, lastName: true, employeeCode: true, oldEmployeeCode: true,
        jobInfos: {
          where: { effectiveTo: null }, take: 1,
          select: { designation: { select: { name: true } }, department: { select: { name: true } }, joinDate: true },
        },
      },
    }),
    prisma.employeeCtcComponent.findMany({
      where: { employeeCtcId: ctc.id },
      include: { salaryComponent: { select: { name: true } } },
    }),
    prisma.company.findFirst({ select: { name: true }, orderBy: { id: 'asc' } }),
  ]);

  const fy = ctc.effectiveFrom.getUTCMonth() >= 3 ? ctc.effectiveFrom.getUTCFullYear() : ctc.effectiveFrom.getUTCFullYear() - 1;
  const fmtD = (d: Date) => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;

  const earnings: [string, number][] = [
    ['Basic', M(ctc.basic)],
    ['House Rent Allowance', M(ctc.hra)],
    ['Leave Travel Allowance', M(ctc.lta)],
    ['Conveyance Allowance', M(ctc.conveyanceAllowance)],
    ['Wash Allowance', M(ctc.washAllowance)],
    ['Shift Allowance', M(ctc.shiftAllowance)],
    ['Dislocation Allowance', M(ctc.dislocationAllowance)],
    ['Attendance Bonus', M(ctc.attendanceBonus)],
    ['Other Allowance', M(ctc.otherAllowance)],
    ['Special Allowance', M(ctc.specialAllowance)],
    ...components.map((c): [string, number] => [c.salaryComponent.name, M(c.amount)]),
  ];
  const gross = earnings.reduce((s, [, v]) => s + v, 0);
  const ded = { pf: M(ctc.employeePf), esi: M(ctc.employeeEsi), canteen: M(ctc.canteen) };
  const net = gross - ded.pf - ded.esi - ded.canteen;
  const employer: [string, number][] = [
    ['Provident Fund', M(ctc.employerPf)],
    ['ESI', M(ctc.employerEsi)],
    ['Gratuity***', M(ctc.gratuity)],
    ['Bonus', M(ctc.bonus)],
    ['Mediclaim Insurance', M(ctc.medicalClaim)],
    ['Other Benefits', M(ctc.otherBenefits) + M(ctc.nonMonetaryBenefits)],
  ];

  const lines = [
    'Annexure - I  CTC Break Up',
    `Financial Year - ${fy} to ${fy + 1}`,
    `"Name:","${(employee ? `${employee.firstName} ${employee.lastName}`.trim() : '')}"`,
    `"Emp ID","${empId(employee)}"`,
    `"Designation:","${employee?.jobInfos[0]?.designation?.name ?? ''}","","","D.O.J","${employee?.jobInfos[0]?.joinDate ? fmtD(employee.jobInfos[0].joinDate) : ''}"`,
    `"Department:","${employee?.jobInfos[0]?.department?.name ?? ''}"`,
    `Effective From,"${fmtD(ctc.effectiveFrom)}"${ctc.effectiveTo ? `,"","Effective To","${fmtD(ctc.effectiveTo)}"` : ''}`,
    '',
    'A,Salary Break up,Component,Per Month,Per Annum',
    ...earnings.filter(([, v]) => v > 0).map(([label, v]) => `,"${label}",${v},${Math.round(v * 12 * 100) / 100}`),
    `,"Monthly Gross Salary",${gross},${Math.round(gross * 12 * 100) / 100}`,
    `,"PF Deduction",${ded.pf},${ded.pf * 12}`,
    `,"ESI Deduction",${ded.esi},${ded.esi * 12}`,
    `,"Canteen Deduction",${ded.canteen},${ded.canteen * 12}`,
    `,"Net Salary",${net},${Math.round(net * 12 * 100) / 100}`,
    '',
    'B,Employer Contribution,Component,Per Month,Per Annum',
    ...employer.filter(([, v]) => v > 0).map(([label, v]) => `,"${label}",${v},${Math.round(v * 12 * 100) / 100}`),
    '',
    `C,"Monthly CTC",${M(ctc.monthlyCtc)},"Annual CTC",${M(ctc.annualCtc)}`,
    '',
    `For ${company?.name ?? 'the Company'},`,
  ];

  const code = employee ? empId(employee) : String(employeeId);
  return new NextResponse(lines.join('\n'), {
    headers: {
      'Content-Type': 'text/csv',
      'Content-Disposition': `attachment; filename="ctc-breakup-${code}.csv"`,
    },
  });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const employeeId = parseInt(id);
  const performedByUserId = Number(request.headers.get('x-user-id')) || null;

  const employee = await prisma.employee.findFirst({ where: { id: employeeId, deletedAt: null }, select: { id: true } });
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

  const parsed = ctcSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const current = await prisma.employeeCtc.findFirst({ where: { employeeId, effectiveTo: null } });
  if (current && parsed.data.effectiveFrom <= current.effectiveFrom) {
    return NextResponse.json(
      { error: 'A new revision must be effective after the current revision\'s effective date.' },
      { status: 409 }
    );
  }

  try {
    const created = await prisma.$transaction(async (tx) => {
      if (current) {
        await tx.employeeCtc.update({ where: { id: current.id }, data: { effectiveTo: parsed.data.effectiveFrom } });
      }
      const revision = await tx.employeeCtc.create({ data: { employeeId, ...parsed.data } });

      // CTC-only components (Medical, Performance Incentive, …) are attached
      // to the specific EmployeeCtc row, not the employee — so without this,
      // every Refresh/+New Revision silently orphans them under the just-closed
      // revision and the new "current" one starts with none, even though
      // nothing about those components changed.
      if (current) {
        const carryForward = await tx.employeeCtcComponent.findMany({ where: { employeeCtcId: current.id } });
        if (carryForward.length > 0) {
          await tx.employeeCtcComponent.createMany({
            data: carryForward.map((c) => ({
              employeeCtcId: revision.id,
              salaryComponentId: c.salaryComponentId,
              amount: c.amount,
            })),
          });
        }
      }

      await logActivity(tx, {
        employeeId,
        activityType: 'ctc_revised',
        module: 'ctc',
        performedByUserId,
        newValue: { annualCtc: parsed.data.annualCtc, effectiveFrom: parsed.data.effectiveFrom },
        relatedRecordId: revision.id,
      });
      return revision;
    });

    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes('Overlap detected')) {
      return NextResponse.json({ error: 'This effective date overlaps an existing CTC revision.' }, { status: 409 });
    }
    throw err;
  }
}
