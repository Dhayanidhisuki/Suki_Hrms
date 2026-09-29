/**
 * GET  /api/admin/whatsapp-configuration — this company's WhatsApp channel
 *      settings (or defaults).
 * PUT  /api/admin/whatsapp-configuration — upsert the settings.
 *
 * Company-scoped single-row config (companyId @unique). Provider API
 * credentials are environment-level secrets and are never stored here —
 * same rule as the email channel. GET is platform.notification.view, PUT is
 * platform.notification.admin.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { whatsappConfigSchema } from '@/lib/validations/master';

const DEFAULTS = {
  provider: 'NONE',
  businessPhoneNumber: null,
  phoneNumberId: null,
  displayName: null,
  defaultCountryCode: '+91',
  notifyPayslip: false,
  notifyLeaveStatus: false,
  notifyAttendance: false,
  isActive: false,
};

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'platform.notification.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const record = await prisma.whatsAppConfig.findUnique({ where: { companyId: scope.companyId } });
  return NextResponse.json(record ?? DEFAULTS);
}

export async function PUT(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'platform.notification.admin');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = whatsappConfigSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const record = await prisma.whatsAppConfig.upsert({
    where: { companyId: scope.companyId },
    create: { ...parsed.data, companyId: scope.companyId },
    update: parsed.data,
  });

  return NextResponse.json(record);
}
