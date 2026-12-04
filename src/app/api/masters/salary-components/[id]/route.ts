/**
 * GET    /api/masters/salary-components/[id]
 * PUT    /api/masters/salary-components/[id] — isSystemDefined rows can be
 *        edited except code and type, which Payroll/Arrear/Bonus depend on.
 * DELETE /api/masters/salary-components/[id] — permanent delete, system rows
 *        included; refused (409, naming where) while anything still uses it.
 *
 * Every operation is scoped to the caller's own company (getCompanyId()) —
 * a row belonging to a different company 404s, same cross-tenant convention
 * as every other company-scoped resource this session.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { salaryComponentSchema, normalizeSalaryComponentFlags } from '@/lib/validations/master';

// undefined leaves the rule alone. Blank or 0 removes it, so the amount is
// typed per employee instead of being derived from Gross.
async function saveGrossPercent(companyId: number, salaryComponentId: number, percent: number | null | undefined) {
  if (percent === undefined) return;
  if (percent === null || percent === 0) {
    await prisma.grossSplitRule.deleteMany({ where: { salaryComponentId } });
    return;
  }
  await prisma.grossSplitRule.upsert({
    where: { salaryComponentId },
    create: { companyId, salaryComponentId, percentOfGross: percent, isActive: true },
    update: { percentOfGross: percent },
  });
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;

  const record = await prisma.salaryComponent.findFirst({
    where: { id: parseInt(id), companyId: scope.companyId, deletedAt: null },
    include: { grossSplitRule: { select: { percentOfGross: true } } },
  });
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const percent = record.grossSplitRule?.percentOfGross;
  return NextResponse.json({ ...record, percentOfGross: percent && Number(percent) > 0 ? percent : null, grossSplitRule: undefined });
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;

  const existing = await prisma.salaryComponent.findFirst({
    where: { id: parseInt(id), companyId: scope.companyId, deletedAt: null },
  });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const rawParsed = salaryComponentSchema.safeParse(await request.json().catch(() => null));
  if (!rawParsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: rawParsed.error.flatten() }, { status: 400 });
  }
  const parsed = { ...rawParsed, data: normalizeSalaryComponentFlags(rawParsed.data) };

  if (existing.isSystemDefined) {
    // Payroll/Arrear/Bonus find these rows by exact code and rely on their
    // type, so those two stay locked. Everything else is the company's to set.
    if (parsed.data.code !== existing.code || parsed.data.type !== existing.type) {
      return NextResponse.json({ error: 'This is a system component — its code and type can\'t be changed because payroll depends on them.' }, { status: 409 });
    }
    const record = await prisma.salaryComponent.update({
      where: { id: existing.id },
      data: {
        name: parsed.data.name,
        isActive: parsed.data.isActive,
        includeInGratuity: parsed.data.includeInGratuity,
        includeInEsi: parsed.data.includeInEsi,
        includeInPf: parsed.data.includeInPf,
        includeInGross: parsed.data.includeInGross,
        grossTier: parsed.data.grossTier,
        fnfPayable: parsed.data.fnfPayable,
        fnfProration: parsed.data.fnfProration,
        fnfTaxable: parsed.data.fnfTaxable,
        // GL mapping is finance-only metadata, not payroll-load-bearing —
        // allowed on system rows so Basic/HRA/etc. can be mapped for the JV.
        glCode: parsed.data.glCode ?? undefined,
        glName: parsed.data.glName ?? undefined,
        defaultAmount: parsed.data.defaultAmount,
        isInsurance: existing.type === 'deduction' ? parsed.data.isInsurance : undefined,
        insuranceSlabs: existing.type === 'deduction' ? parsed.data.insuranceSlabs : undefined,
      },
    });
    const appliesPercentSystem = record.type === 'earning' && record.grossTier === 'FIXED';
    if (appliesPercentSystem) await saveGrossPercent(scope.companyId, record.id, parsed.data.percentOfGross);
    return NextResponse.json({ ...record, percentOfGross: appliesPercentSystem ? (parsed.data.percentOfGross ?? null) : null });
  }

  if (parsed.data.code !== existing.code) {
    const codeClash = await prisma.salaryComponent.findUnique({
      where: { companyId_code: { companyId: scope.companyId, code: parsed.data.code } },
    });
    // A soft-deleted row still holds its code (unique per company), so it blocks reuse too.
    if (codeClash) {
      return NextResponse.json({ error: codeClash.deletedAt ? 'This code belongs to a deleted record — use a different code' : 'Code already exists' }, { status: 409 });
    }
  }

  const { percentOfGross, ...componentData } = parsed.data;
  // Only a deduction can be the insurance deduction.
  if (componentData.isInsurance && componentData.type !== 'deduction') componentData.isInsurance = false;
  const record = await prisma.salaryComponent.update({ where: { id: existing.id }, data: componentData });

  const appliesPercent = componentData.type === 'earning' && componentData.grossTier === 'FIXED';
  if (appliesPercent) await saveGrossPercent(scope.companyId, record.id, percentOfGross);

  return NextResponse.json({ ...record, percentOfGross: appliesPercent ? (percentOfGross ?? null) : null });
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;

  const existing = await prisma.salaryComponent.findFirst({
    where: { id: parseInt(id), companyId: scope.companyId, deletedAt: null },
  });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // Permanent delete — only once nothing points at the component, so no
  // salary structure, CTC or past payslip silently loses a line.
  const salaryComponentId = existing.id;
  const usage: [string, number][] = [
    ['salary structures', await prisma.employeeSalaryComponent.count({ where: { salaryComponentId } })],
    ['CTC records', await prisma.employeeCtcComponent.count({ where: { salaryComponentId } })],
    ['payslip lines', await prisma.payrollLineComponent.count({ where: { salaryComponentId } })],
    ['salary revision requests', await prisma.salaryRevisionComponent.count({ where: { salaryComponentId } })],
    ['PF rate setups', await prisma.pfRateComponent.count({ where: { salaryComponentId } })],
    ['ESI rate setups', await prisma.esiRateComponent.count({ where: { salaryComponentId } })],
    ['benefit rates', await prisma.benefitRateByEmployeeType.count({ where: { salaryComponentId } })],
    ['OT plans', await prisma.oTPlan.count({ where: { payComponentId: salaryComponentId } })],
    ['incentive setups', await prisma.pmsIncentiveConfig.count({ where: { salaryComponentId } }) + (await prisma.pmsIncentive.count({ where: { salaryComponentId } }))],
  ];
  const inUse = usage.filter(([, n]) => n > 0).map(([label, n]) => `${n} ${label}`);
  if (inUse.length > 0) {
    return NextResponse.json({ error: `Can't delete "${existing.name}" — it is still used by ${inUse.join(', ')}. Remove it from those first.` }, { status: 409 });
  }

  await prisma.$transaction([
    // Its own % of Gross setting goes with it.
    prisma.grossSplitRule.deleteMany({ where: { salaryComponentId } }),
    prisma.salaryComponent.delete({ where: { id: salaryComponentId } }),
  ]);
  return NextResponse.json({ message: 'Deleted' });
}
