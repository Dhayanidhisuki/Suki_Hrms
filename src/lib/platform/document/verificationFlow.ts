/**
 * Document verification follows Masters > Approval Chain > "Document Verification".
 *
 * When that flow has approvers set, only those approvers (the employee's reporting manager, HR, a
 * role, or a named person — whatever each stage says) may claim / verify / reject / ask for a
 * resubmission of an employee's document, and the upload notification goes to them. HR managers
 * (hr-admin, company-admin) can always act. With no approvers set, the existing
 * platform.document.verify permission applies unchanged.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { canActOnStage, loadChain } from '@/lib/approvalChainEngine';
import { HR_MANAGER_ROLE_CODES } from '@/lib/platform/document/rules';

export const DOCUMENT_VERIFICATION_FLOW = 'DOCUMENT_VERIFICATION';

/**
 * True when the "Document Verification" flow is Blocked (status HOLD) on Masters > Approval Chain.
 * Then employee documents need no approval: an upload is accepted (Verified) as soon as it is saved.
 * Connected (the default, no row) keeps the normal verification.
 */
export async function documentApprovalBlocked(companyId: number): Promise<boolean> {
  const row = await prisma.approvalFlowSetting.findFirst({
    where: { companyId, module: DOCUMENT_VERIFICATION_FLOW },
    select: { status: true },
  });
  return row?.status === 'HOLD';
}

/** null = allowed; otherwise the 403 to return. */
export async function requireChainApprover(
  request: NextRequest,
  companyId: number,
  userId: number | null,
  documentId: number,
): Promise<NextResponse | null> {
  if (!userId) return null; // the permission check in openDocumentRequest already decided
  const doc = await prisma.platformDocument.findFirst({
    where: { id: documentId, companyId },
    select: { ownerEntityType: true, ownerEntityId: true },
  });
  if (!doc || doc.ownerEntityType !== 'EMPLOYEE') return null;

  const chain = await loadChain(companyId, DOCUMENT_VERIFICATION_FLOW);
  if (chain.length === 0) return null;

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: { select: { code: true } } } });
  if (user?.role?.code && HR_MANAGER_ROLE_CODES.includes(user.role.code)) return null;

  for (const stage of chain) {
    if (await canActOnStage(stage, { request, userId, subjectEmployeeId: doc.ownerEntityId, hrPermission: 'platform.document.verify', managerLevel: 'any' })) {
      return null;
    }
  }
  return NextResponse.json(
    { error: 'Only the approvers set on Masters > Approval Chain > Document Verification can verify this document.' },
    { status: 403 },
  );
}

/** Role codes to notify when a document is uploaded: the roles named by the flow's stages (HR stage = the HR manager roles). */
export async function verifierRecipients(companyId: number): Promise<string[]> {
  const chain = await loadChain(companyId, DOCUMENT_VERIFICATION_FLOW);
  if (chain.length === 0) return [];
  const out = new Set<string>();
  const roleIds: number[] = [];
  for (const s of chain) {
    if (s.approverType === 'HR') HR_MANAGER_ROLE_CODES.forEach((c) => out.add(`ROLE:${c}`));
    else if (s.approverType === 'ROLE' && s.approverRoleId) roleIds.push(s.approverRoleId);
  }
  if (roleIds.length) {
    const roles = await prisma.role.findMany({ where: { id: { in: roleIds } }, select: { code: true } });
    roles.forEach((r) => out.add(`ROLE:${r.code}`));
  }
  return [...out];
}
