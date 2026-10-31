/**
 * GET /api/platform/document/[id]/can-verify
 *
 * Whether the signed-in user may claim / verify / reject this document: they hold the verify permission,
 * they are one of the approvers set on Masters > Approval Chain > Document Verification (when any are set),
 * and they are not the person who uploaded it. The document screens use this to show or hide the buttons,
 * so an approver who is not an HR manager still gets them.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { parseId } from '@/lib/platform/document/http';
import { requireChainApprover } from '@/lib/platform/document/verificationFlow';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ canVerify: false });
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const id = parseId((await params).id);
  if (!id) return NextResponse.json({ canVerify: false });

  const doc = await prisma.platformDocument.findFirst({
    where: { id, companyId: scope.companyId },
    select: { uploadedByUserId: true },
  });
  if (!doc || doc.uploadedByUserId === userId) return NextResponse.json({ canVerify: false });

  if ((await checkSpecificPermission(request, 'platform.document.verify')) !== null) return NextResponse.json({ canVerify: false });
  const notApprover = await requireChainApprover(request, scope.companyId, userId, id);
  return NextResponse.json({ canVerify: notApprover === null });
}
