/**
 * GET    /api/masters/salary-components/[id]
 * PUT    /api/masters/salary-components/[id] — refused for isSystemDefined
 *        rows (Payroll/Arrear/Bonus depend on their code/type not changing).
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
  return NextResponse.json({ ...record, percentOfGross: record.grossSplitRule?.percentOfGross ?? null, grossSplitRule: undefined });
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
    // code/name/type/isActive are load-bearing for Payroll/Arrear/Bonus and
    // stay locked, but includeInGratuity/includeInEsi/includeInPf/
    // includeInGross/grossTier are eligibility/classification-only flags
    // with no dependency on those — a system-defined row (e.g. Basic Salary)
    // must still be flaggable for them.
    if (
      parsed.data.code !== existing.code ||
      parsed.data.name !== existing.name ||
      parsed.data.type !== existing.type ||
      parsed.data.isActive !== existing.isActive
    ) {
      return NextResponse.json({ error: 'This is a system-defined component — only eligibility flags (Gratuity/ESI/PF/Gross tier) can be changed.' }, { status: 409 });
    }
    const record = await prisma.salaryComponent.update({
      where: { id: existing.id },
      data: {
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
      },
    });
    const appliesPercentSystem = record.type === 'earning' && record.grossTier === 'FIXED';
    if (appliesPercentSystem && parsed.data.percentOfGross !== null && parsed.data.percentOfGross !== undefined) {
      await prisma.grossSplitRule.upsert({
        where: { salaryComponentId: record.id },
        create: { companyId: scope.companyId, salaryComponentId: record.id, percentOfGross: parsed.data.percentOfGross, isActive: true },
        update: { percentOfGross: parsed.data.percentOfGross },
      });
    }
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
  const record = await prisma.salaryComponent.update({ where: { id: existing.id }, data: componentData });

  const appliesPercent = componentData.type === 'earning' && componentData.grossTier === 'FIXED';
  if (appliesPercent && percentOfGross !== null && percentOfGross !== undefined) {
    await prisma.grossSplitRule.upsert({
      where: { salaryComponentId: record.id },
      create: { companyId: scope.companyId, salaryComponentId: record.id, percentOfGross, isActive: true },
      update: { percentOfGross },
    });
  }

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
