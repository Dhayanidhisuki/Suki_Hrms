import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { trainingCertificateSchema } from '@/lib/validations/learning';
import { learningAuth, auditLearning } from '@/lib/learning/shared';
import { setCertificationLink } from '@/lib/learning/certificateLink';

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const { companyId, actor } = auth;
  const { id } = await params;
  const numericId = parseInt(id);

  const existing = await prisma.trainingCertificate.findFirst({ where: { id: numericId, companyId, deletedAt: null } });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const body = await request.json();
  const parsed = trainingCertificateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  // certificateNumber is non-nullable — keep the existing number when the
  // payload omits it or sends null.
  const { certificateNumber, certificationId, ...rest } = parsed.data;
  if (certificationId && !(await prisma.certificationMaster.findFirst({ where: { id: certificationId, companyId, deletedAt: null }, select: { id: true } }))) {
    return NextResponse.json({ error: 'Certification not found' }, { status: 400 });
  }
  const record = await prisma.trainingCertificate.update({
    where: { id: numericId },
    data: { ...rest, ...(certificateNumber ? { certificateNumber } : {}) },
  });
  // Left out of the payload = unchanged; blank or 0 = cleared.
  const linked = certificationId === undefined ? true : await setCertificationLink(companyId, numericId, certificationId || null);
  await auditLearning(companyId, actor, 'TrainingCertificate', numericId, 'UPDATE', existing, record);
  return NextResponse.json(linked ? record : { ...record, warning: 'Saved, but the certification was not — the database update has not been applied yet.' });
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const { companyId, actor } = auth;
  const { id } = await params;
  const numericId = parseInt(id);

  const existing = await prisma.trainingCertificate.findFirst({ where: { id: numericId, companyId, deletedAt: null } });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  await prisma.trainingCertificate.update({ where: { id: numericId }, data: { deletedAt: new Date() } });
  await auditLearning(companyId, actor, 'TrainingCertificate', numericId, 'DELETE', existing, null, 'Soft-deleted');
  return NextResponse.json({ message: 'Soft-deleted' });
}
