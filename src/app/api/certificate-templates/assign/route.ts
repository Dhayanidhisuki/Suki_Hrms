/** PUT { targetType: 'COURSE' | 'PROGRAM', targetId, templateId | null } — null uses the default. */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { auditLearning, learningAuth } from '@/lib/learning/shared';
import { notCertificateAdmin } from '@/lib/learning/certificateAdmin';
import { safeErrorMessage } from '@/lib/safeError';

const schema = z.object({
  targetType: z.enum(['COURSE', 'PROGRAM']),
  targetId: z.number().int().positive(),
  templateId: z.number().int().positive().nullable(),
});

export async function PUT(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    const denied = await notCertificateAdmin(request);
    if (denied) return denied;
    const { companyId, actor } = auth;
    const parsed = schema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: 'Choose a course or program and a template' }, { status: 400 });
    const { targetType, targetId, templateId } = parsed.data;

    const target = targetType === 'COURSE'
      ? await prisma.course.findFirst({ where: { id: targetId, companyId }, select: { id: true } })
      : await prisma.trainingProgram.findFirst({ where: { id: targetId, companyId }, select: { id: true } });
    const template = templateId ? await prisma.certificateTemplate.findFirst({ where: { id: templateId, companyId, deletedAt: null }, select: { id: true } }) : null;
    if (!target || (templateId && !template)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const key = { companyId_targetType_targetId: { companyId, targetType, targetId } };
    if (templateId) {
      await prisma.certificateTemplateAssignment.upsert({ where: key, create: { companyId, targetType, targetId, templateId }, update: { templateId } });
    } else {
      await prisma.certificateTemplateAssignment.deleteMany({ where: { companyId, targetType, targetId } });
    }
    await auditLearning(companyId, actor, 'CertificateTemplateAssignment', targetId, 'UPDATE', null, { targetType, templateId });
    return NextResponse.json({ saved: true });
  } catch (err) {
    console.error('[certificate-templates] assign failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not save the choice') }, { status: 500 });
  }
}
