/**
 * POST /api/platform/document/types/import-joining — platform.document.admin
 *
 * Reads Masters > Joining Documents (DocumentType) and adds every active one that is not yet an
 * employee type in the Documents module, so the two screens stay in step. Types already imported
 * (same code) are left exactly as they are, including any edits made here.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { audit } from '@/lib/platform/audit/service';
import { resolveDocumentActor } from '@/lib/platform/document/actor';

const CATEGORY: Record<string, string> = { identity: 'IDENTITY', education: 'EDUCATION', employment: 'EMPLOYMENT', other: 'OTHER' };

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'platform.document.admin');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { actor } = await resolveDocumentActor(request, scope.companyId);

  const [masters, existing, depts, desigs] = await Promise.all([
    prisma.documentType.findMany({ where: { deletedAt: null, isActive: true }, orderBy: { documentCode: 'asc' } }),
    prisma.platformDocumentType.findMany({ where: { companyId: scope.companyId }, select: { code: true } }),
    prisma.department.findMany({ select: { id: true, name: true } }),
    prisma.designation.findMany({ select: { id: true, name: true } }),
  ]);
  const have = new Set(existing.map((t) => t.code));
  const deptName = new Map(depts.map((d) => [d.id, d.name]));
  const desigName = new Map(desigs.map((d) => [d.id, d.name]));

  const added: string[] = [];
  for (const m of masters) {
    const code = m.documentCode.trim().toUpperCase();
    if (have.has(code)) continue;
    // The Masters list has typos such as "jpj"; keep only extensions the upload check accepts.
    const exts = (m.allowedFileTypes || 'pdf,jpg,png')
      .split(',').map((x) => x.trim().toLowerCase().replace(/^jpj$/, 'jpg')).filter(Boolean).join(',');
    const created = await prisma.platformDocumentType.create({
      data: {
        companyId: scope.companyId,
        code,
        name: m.documentName.trim().slice(0, 120),
        category: CATEGORY[m.category.trim().toLowerCase()] ?? 'OTHER',
        businessCategory: 'EMPLOYEE',
        uploadMode: 'EMPLOYEE_WITH_HR_VERIFICATION',
        appliesToEntity: 'EMPLOYEE',
        documentClass: 'INTERNAL',
        mandatoryFlag: m.mandatory,
        mandatoryFromStage: m.mandatory ? 'JOINING' : null,
        applicableDepartment: m.departmentId ? deptName.get(m.departmentId) ?? null : null,
        applicableDesignation: m.designationId ? desigName.get(m.designationId) ?? null : null,
        applicableEmploymentType: m.employmentType || null,
        // HR verifies what employees upload; switch it off per type on the Document types screen if not wanted.
        verificationRequired: true,
        verifierRole: 'hr-admin',
        expiryRequired: m.expiryRequired,
        allowedFileTypes: exts.slice(0, 100),
        maxFileSizeMb: m.maxFileSizeMb || 5,
        maxFileCount: m.multipleFiles ? 5 : 1,
        isActive: true,
      },
    });
    await audit({ companyId: scope.companyId, entityType: 'PlatformDocumentType', entityId: created.id, entityRef: created.code, action: 'CREATE', actor, after: created });
    added.push(code);
  }

  return NextResponse.json({ added, addedCount: added.length, alreadyThere: masters.length - added.length });
}
