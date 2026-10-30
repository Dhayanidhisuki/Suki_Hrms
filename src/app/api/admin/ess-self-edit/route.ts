/**
 * GET /api/admin/ess-self-edit — is ESS profile self-editing on for the
 *       caller's company? (masters.org.view)
 * PUT /api/admin/ess-self-edit — turn it on/off. Body: { enabled: boolean }
 *       (masters.org.edit, same gate as Company Profile). Audit-logged.
 *
 * Off by default. While off, employees see their profile read-only in ESS and
 * every write under /api/ess/my-profile answers 403. Reads the column
 * defensively so the page still loads before the migration is applied.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/platform/audit/service';
import { isSelfEditEnabled } from '@/lib/essSelfEdit';

const bodySchema = z.object({ enabled: z.boolean() });

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'masters.org.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  return NextResponse.json({ enabled: await isSelfEditEnabled(scope.companyId) });
}

export async function PUT(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'masters.org.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const before = await isSelfEditEnabled(scope.companyId);
  try {
    await prisma.company.update({
      where: { id: scope.companyId },
      data: { essSelfEditEnabled: parsed.data.enabled },
      select: { id: true },
    });
  } catch {
    return NextResponse.json(
      { error: 'The self-edit setting is not available yet — the database update has not been applied.' },
      { status: 503 },
    );
  }

  await audit({
    companyId: scope.companyId,
    entityType: 'Company',
    entityId: scope.companyId,
    entityRef: 'ess-self-edit',
    action: 'UPDATE',
    actor: { userId: Number(request.headers.get('x-user-id')) || null },
    before: { essSelfEditEnabled: before },
    after: { essSelfEditEnabled: parsed.data.enabled },
    remark: parsed.data.enabled ? 'ESS profile self-editing turned ON' : 'ESS profile self-editing turned OFF',
  });

  return NextResponse.json({ enabled: parsed.data.enabled });
}
