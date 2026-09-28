/**
 * GET   /api/admin/company-profile — the caller's own company profile
 *         (masters.org.view).
 * PATCH /api/admin/company-profile — update the letterhead/registered
 *         address + statutory header fields only (masters.org.edit).
 *         code/isActive stay superadmin-owned — renaming a company or
 *         retiring it isn't a self-service admin action.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { prisma } from '@/lib/prisma';
import { z } from 'zod';

const profileSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  description: z.string().max(500).optional().nullable(),
  addressLine1: z.string().max(150).optional().nullable(),
  addressLine2: z.string().max(150).optional().nullable(),
  city: z.string().max(60).optional().nullable(),
  state: z.string().max(60).optional().nullable(),
  pincode: z.string().max(10).optional().nullable(),
  phone: z.string().max(30).optional().nullable(),
  email: z.string().email().max(120).optional().nullable().or(z.literal('')),
  address: z.string().max(500).optional().nullable(),
  factoryRegNo: z.string().max(50).optional().nullable(),
});

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'masters.org.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const company = await prisma.company.findUnique({ where: { id: scope.companyId } });
  if (!company) return NextResponse.json({ error: 'Company not found' }, { status: 404 });
  return NextResponse.json(company);
}

export async function PATCH(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'masters.org.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = profileSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const company = await prisma.company.update({
    where: { id: scope.companyId },
    data: { ...parsed.data, email: parsed.data.email === '' ? null : parsed.data.email },
  });
  return NextResponse.json(company);
}
