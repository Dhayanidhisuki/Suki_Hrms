import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { z } from 'zod';

/**
 * GET/PUT /api/visitor/config — per-company visitor & gate settings
 * (BRD §2): QR defaults, emergency walk-in policy, overdue escalation.
 * The row is created lazily with defaults on first access.
 */
const schema = z.object({
  defaultQrValidMinutes: z.coerce.number().int().min(15).max(43200).optional(),
  defaultQrMaxScans: z.coerce.number().int().min(1).max(500).optional(),
  allowEmergencyWalkIn: z.boolean().optional(),
  photoRequiredOnCheckIn: z.boolean().optional(),
  earlyCheckInGraceMinutes: z.coerce.number().int().min(0).max(240).optional(),
  checkOutGraceMinutes: z.coerce.number().int().min(0).max(480).optional(),
  checkoutReminderMinutes: z.coerce.number().int().min(0).max(240).optional(),
  financeEmails: z.string().max(500).nullable().optional(),
  overdueEscalationEmpId: z.preprocess((v) => (v === '' || v == null ? null : v), z.coerce.number().int().positive().nullable()).optional(),
});

async function getOrCreate(companyId: number) {
  return prisma.visitorGateConfig.upsert({
    where: { companyId },
    create: { companyId },
    update: {},
  });
}

export async function GET(request: NextRequest) {
  const permErr = await checkVisitorPermission(request, 'view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const cfg = await getOrCreate(scope.companyId);
  return NextResponse.json(cfg);
}

export async function PUT(request: NextRequest) {
  const permErr = await checkVisitorPermission(request, 'edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  if (parsed.data.overdueEscalationEmpId != null) {
    const emp = await prisma.employee.findFirst({
      where: { id: parsed.data.overdueEscalationEmpId, companyId: scope.companyId, deletedAt: null },
      select: { id: true },
    });
    if (!emp) return NextResponse.json({ error: 'Escalation employee not found in this company' }, { status: 400 });
  }

  const cfg = await prisma.visitorGateConfig.upsert({
    where: { companyId: scope.companyId },
    create: { companyId: scope.companyId, ...parsed.data },
    update: parsed.data,
  });
  return NextResponse.json(cfg);
}
