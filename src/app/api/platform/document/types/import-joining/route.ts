/**
 * POST /api/platform/document/types/import-joining — platform.document.admin
 *
 * Brings the Documents module in step with Masters > Joining Documents right now: adds any Joining
 * Document that has no type yet and carries over Masters edits (name, mandatory, file rules, on/off).
 * ESS also does this by itself when an employee opens their documents, so this is just "do it now".
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { audit } from '@/lib/platform/audit/service';
import { resolveDocumentActor } from '@/lib/platform/document/actor';
import { syncJoiningDocumentTypes } from '@/lib/platform/document/joiningSync';

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'platform.document.admin');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { actor } = await resolveDocumentActor(request, scope.companyId);

  const result = await syncJoiningDocumentTypes(scope.companyId);
  for (const a of result.added) {
    await audit({ companyId: scope.companyId, entityType: 'PlatformDocumentType', entityId: a.id, entityRef: a.code, action: 'CREATE', actor, remark: 'Imported from Masters > Joining Documents' });
  }

  return NextResponse.json({
    added: result.added.map((a) => a.code),
    addedCount: result.added.length,
    updated: result.updated,
    updatedCount: result.updated.length,
    alreadyThere: result.masterCodes.length - result.added.length,
  });
}
