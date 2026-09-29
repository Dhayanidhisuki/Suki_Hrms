/**
 * GET  /api/admin/utility-settings — this company's utility/locale settings
 *      (or defaults).
 * PUT  /api/admin/utility-settings — upsert the settings.
 *
 * Company-scoped single-row config (companyId @unique): financial-year start,
 * display formats, weekly-off default. Same shape as the other single-row
 * admin configs (LOM config, F&F config, ...).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { utilitySettingsSchema } from '@/lib/validations/master';

const DEFAULTS = {
  financialYearStartMonth: 4,
  dateFormat: 'DD-MM-YYYY',
  currencyCode: 'INR',
  defaultCountryCode: '+91',
  decimalPlaces: 2,
  weekOffDay: 0,
  isActive: true,
};

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'masters.org.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const record = await prisma.utilitySettings.findUnique({ where: { companyId: scope.companyId } });
  return NextResponse.json(record ?? DEFAULTS);
}

export async function PUT(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'masters.org.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = utilitySettingsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const record = await prisma.utilitySettings.upsert({
    where: { companyId: scope.companyId },
    create: { ...parsed.data, companyId: scope.companyId },
    update: parsed.data,
  });

  return NextResponse.json(record);
}
