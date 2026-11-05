/**
 * Stage-wise Documents master — which documents are required before the offer
 * letter and which before the joining letter, and who they apply to.
 *
 * GET   /api/masters/document-types/stages → { data: active document types }
 * PATCH /api/masters/document-types/stages  { items: [{ id, requiredStage, applicableTo }] }
 *
 * A document placed at a stage becomes mandatory; "not required" clears mandatory,
 * so this page and the Document Types master can never disagree. Only the rows
 * sent are changed.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { firstIssue, stageDocumentsSchema } from '@/lib/validations/recruitment';

const select = {
  id: true, documentCode: true, documentName: true, category: true, mandatory: true, requiredStage: true, applicableTo: true,
} as const;

export async function GET(request: NextRequest) {
  const denied = await checkMasterPermission(request);
  if (denied) return denied;
  const data = await prisma.documentType.findMany({
    where: { isActive: true, deletedAt: null },
    orderBy: [{ category: 'asc' }, { documentName: 'asc' }],
    select,
  });
  return NextResponse.json({ data });
}

export async function PATCH(request: NextRequest) {
  const denied = await checkMasterPermission(request);
  if (denied) return denied;
  const parsed = stageDocumentsSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: firstIssue(parsed.error), details: parsed.error.flatten() }, { status: 400 });
  }
  await prisma.$transaction(
    parsed.data.items.map((i) =>
      prisma.documentType.update({
        where: { id: i.id },
        data: { requiredStage: i.requiredStage, mandatory: i.requiredStage !== null, applicableTo: i.applicableTo },
      }),
    ),
  );
  return NextResponse.json({ message: `${parsed.data.items.length} document${parsed.data.items.length === 1 ? '' : 's'} updated` });
}
