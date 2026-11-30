/**
 * PUT    a built-in design's wording, or { isDefault: true } for any template
 * DELETE soft-deletes; courses and programs using it fall back to the default
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { auditLearning, learningAuth } from '@/lib/learning/shared';
import { notCertificateAdmin, designSchema, makeDefault } from '@/lib/learning/certificateAdmin';
import { safeErrorMessage } from '@/lib/safeError';

type Ctx = { params: Promise<{ id: string }> };

async function find(companyId: number, params: Ctx['params']) {
  const id = Number((await params).id);
  return Number.isInteger(id) ? prisma.certificateTemplate.findFirst({ where: { id, companyId, deletedAt: null } }) : null;
}

export async function PUT(request: NextRequest, { params }: Ctx) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    const denied = await notCertificateAdmin(request);
    if (denied) return denied;
    const { companyId, actor } = auth;
    const existing = await find(companyId, params);
    if (!existing) return NextResponse.json({ error: 'Template not found' }, { status: 404 });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

    // "Make default" alone changes nothing else.
    if (Object.keys(body).length === 1 && body.isDefault === true) {
      await makeDefault(companyId, existing.id);
    } else {
      if (existing.kind !== 'DESIGN') return NextResponse.json({ error: 'An uploaded design is changed by uploading it again' }, { status: 400 });
      const parsed = designSchema.safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the template' }, { status: 400 });
      const { isDefault, ...data } = parsed.data;
      await prisma.certificateTemplate.update({ where: { id: existing.id }, data });
      if (isDefault) await makeDefault(companyId, existing.id);
    }
    await auditLearning(companyId, actor, 'CertificateTemplate', existing.id, 'UPDATE', existing, body);
    return NextResponse.json({ id: existing.id });
  } catch (err) {
    console.error('[certificate-templates] update failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not save the template') }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    const denied = await notCertificateAdmin(request);
    if (denied) return denied;
    const { companyId, actor } = auth;
    const existing = await find(companyId, params);
    if (!existing) return NextResponse.json({ error: 'Template not found' }, { status: 404 });
    await prisma.$transaction([
      prisma.certificateTemplateAssignment.deleteMany({ where: { companyId, templateId: existing.id } }),
      prisma.certificateTemplate.update({ where: { id: existing.id }, data: { deletedAt: new Date(), isDefault: false } }),
    ]);
    await auditLearning(companyId, actor, 'CertificateTemplate', existing.id, 'DELETE', existing, null, 'Soft-deleted');
    return NextResponse.json({ message: 'Deleted' });
  } catch (err) {
    console.error('[certificate-templates] delete failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not delete the template') }, { status: 500 });
  }
}
