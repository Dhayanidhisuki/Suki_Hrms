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
import { certificateExpiry, nextCertificateNumber } from '@/lib/learning/certificateConfig';
import { certificationsOf, setCertificationLink } from '@/lib/learning/certificateLink';
import { learningAuth, auditLearning, notifyLearning, isLearningHrSide, selfAndTeamEmployeeIds } from '@/lib/learning/shared';

export async function GET(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const { companyId } = auth;

  const { searchParams } = new URL(request.url);
  const employeeId = searchParams.get('employeeId') ?? '';
  const programId = searchParams.get('programId') ?? '';
  const status = searchParams.get('status') ?? '';
  const expiringDays = searchParams.get('expiringDays') ?? ''; // certs expiring within N days

  // An ESS-only login sees its own and its direct reports' certificates, nobody else's.
  const mine = (await isLearningHrSide(request)) ? null : [...(await selfAndTeamEmployeeIds(companyId, auth.actor))];

  const data = await prisma.trainingCertificate.findMany({
    where: {
      companyId,
      deletedAt: null,
      ...(mine ? { AND: [{ employeeId: { in: mine } }] } : {}),
      ...(employeeId ? { employeeId: parseInt(employeeId) } : {}),
      ...(programId ? { trainingProgramId: parseInt(programId) } : {}),
      ...(status ? { status } : {}),
      ...(expiringDays ? { expiryDate: { not: null, lte: new Date(Date.now() + parseInt(expiringDays) * 86400000) } } : {}),
    },
    orderBy: { issueDate: 'desc' },
  });
  const linked = await certificationsOf(companyId, data.map((c) => c.id));
  return NextResponse.json({ data: data.map((c) => ({ ...c, certificationId: linked.get(c.id)?.certificationId ?? null })) });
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

  const { certificationId, ...fields } = parsed.data;
  const certification = certificationId
    ? await prisma.certificationMaster.findFirst({ where: { id: certificationId, companyId, deletedAt: null } })
    : null;
  if (certificationId && !certification) return NextResponse.json({ error: 'Certification not found' }, { status: 400 });

  // A typed number is kept unless taken; a blank one gets the next number in the
  // format set under Masters → Learning → Certificates. Deleted rows count too.
  let certificateNumber = String(parsed.data.certificateNumber ?? '').trim();
  if (certificateNumber) {
    const existing = await prisma.trainingCertificate.findMany({ where: { companyId }, select: { certificateNumber: true } });
    const resolved = typedOrNextCode(certificateNumber, existing.map((r) => r.certificateNumber), 'CERT', 4);
    if ('error' in resolved) return NextResponse.json({ error: resolved.error }, { status: 409 });
    certificateNumber = resolved.code;
  } else {
    certificateNumber = await nextCertificateNumber(companyId);
  }

  const issueDate = fields.issueDate ?? new Date();
  // No expiry typed: the certification's validity gives it.
  const expiryDate = fields.expiryDate
    ?? (certification?.validityMonths ? await certificateExpiry(companyId, certification.validityMonths, issueDate) : null);

  const record = await prisma.trainingCertificate.create({
    data: {
      ...fields,
      certificateNumber,
      companyId,
      issuedByUserId: actor.userId,
      issueDate,
      expiryDate,
    },
  });
  const linked = certification ? await setCertificationLink(companyId, record.id, certification.id) : true;

  await auditLearning(companyId, actor, 'TrainingCertificate', record.id, 'CREATE', null, record, `Issued ${certificateNumber}`);
  notifyLearning(companyId, 'TRAINING_COMPLETED', {
    moduleCode: 'TRDV',
    sourceEntityType: 'TrainingCertificate',
    sourceEntityId: record.id,
    subjectEmpId: record.employeeId,
    linkPath: '/ess/my-trainings',
    data: { Certificate: { Number: certificateNumber } },
  });
  return NextResponse.json(
    linked ? record : { ...record, warning: 'The certificate was issued, but its certification was not saved — the database update has not been applied yet.' },
    { status: 201 },
  );
}
