/**
 * Training certificates (BRD §33, §10).
 *
 * GET  ?employeeId=  → list certificates (optionally per employee)
 * POST               → issue a certificate; keeps a typed number (409 if taken)
 *                      or auto-generates CERT#### when blank (master-code pattern).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { trainingCertificateSchema } from '@/lib/validations/learning';
import { typedOrNextCode } from '@/lib/master-code';
import { learningAuth, auditLearning, notifyLearning } from '@/lib/learning/shared';

export async function GET(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const { companyId } = auth;

  const { searchParams } = new URL(request.url);
  const employeeId = searchParams.get('employeeId') ?? '';
  const programId = searchParams.get('programId') ?? '';
  const status = searchParams.get('status') ?? '';
  const expiringDays = searchParams.get('expiringDays') ?? ''; // certs expiring within N days

  const data = await prisma.trainingCertificate.findMany({
    where: {
      companyId,
      deletedAt: null,
      ...(employeeId ? { employeeId: parseInt(employeeId) } : {}),
      ...(programId ? { trainingProgramId: parseInt(programId) } : {}),
      ...(status ? { status } : {}),
      ...(expiringDays ? { expiryDate: { not: null, lte: new Date(Date.now() + parseInt(expiringDays) * 86400000) } } : {}),
    },
    orderBy: { issueDate: 'desc' },
  });
  return NextResponse.json({ data });
}

export async function POST(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const { companyId, actor } = auth;

  const body = await request.json();
  const parsed = trainingCertificateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  // A typed number is kept unless taken; a blank one gets the next CERT####
  // — same pattern as CMP###/TPR###. Deleted rows count too.
  const existing = await prisma.trainingCertificate.findMany({
    where: { companyId },
    select: { certificateNumber: true },
  });
  const resolved = typedOrNextCode(parsed.data.certificateNumber, existing.map((r) => r.certificateNumber), 'CERT', 4);
  if ('error' in resolved) return NextResponse.json({ error: resolved.error }, { status: 409 });
  const certificateNumber = resolved.code;

  const record = await prisma.trainingCertificate.create({
    data: {
      ...parsed.data,
      certificateNumber,
      companyId,
      issuedByUserId: actor.userId,
      issueDate: parsed.data.issueDate ?? new Date(),
    },
  });

  await auditLearning(companyId, actor, 'TrainingCertificate', record.id, 'CREATE', null, record, `Issued ${certificateNumber}`);
  notifyLearning(companyId, 'TRAINING_COMPLETED', {
    moduleCode: 'TRDV',
    sourceEntityType: 'TrainingCertificate',
    sourceEntityId: record.id,
    subjectEmpId: record.employeeId,
    linkPath: '/ess/my-trainings',
    data: { Certificate: { Number: certificateNumber } },
  });
  return NextResponse.json(record, { status: 201 });
}
