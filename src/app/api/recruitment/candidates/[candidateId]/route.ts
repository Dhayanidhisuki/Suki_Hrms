/**
 * Candidate [id] — GET, PUT (update), DELETE (soft-delete, Admin only).
 * BRD §5.3, §5.18.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { candidateUpdateSchema, firstIssue } from '@/lib/validations/recruitment';
import { requireRecruitment } from '@/lib/recruitment/access';
import { maskSensitiveFields } from '@/lib/fieldEncryption';

const candidateInclude = {
  department: { select: { id: true, name: true, code: true } },
  designation: { select: { id: true, name: true, code: true } },
  jobPosting: { select: { id: true, title: true } },
  sourceChannel: { select: { id: true, channelName: true } },
  currentStatus: { select: { id: true, statusCode: true, statusName: true, color: true } },
  createdBy: { select: { id: true, email: true } },
} as const;

export async function GET(request: NextRequest, { params }: { params: Promise<{ candidateId: string }> }) {
  const { candidateId } = await params;
  const record = await prisma.candidate.findFirst({
    where: { id: parseInt(candidateId), deletedAt: null },
    include: candidateInclude,
  });
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(maskSensitiveFields({ ...record, fullName: `${record.firstName} ${record.lastName}` }));
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ candidateId: string }> }) {
  const { candidateId } = await params;
  const body = await request.json();
  const parsed = candidateUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: firstIssue(parsed.error), details: parsed.error.flatten() }, { status: 400 });
  }

  const existing = await prisma.candidate.findFirst({ where: { id: parseInt(candidateId), deletedAt: null }, select: { id: true } });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // A fresher has no previous job to record.
  const data = parsed.data.experienceType === 'Fresher' ? { ...parsed.data, experienceYears: null, previousCompany: null } : parsed.data;
  const record = await prisma.candidate.update({
    where: { id: parseInt(candidateId) },
    data,
    include: candidateInclude,
  });
  return NextResponse.json(maskSensitiveFields({ ...record, fullName: `${record.firstName} ${record.lastName}` }));
}

/**
 * Soft delete, Admin only. Refused once the candidate is an employee. Anything still
 * open for them is closed so it does not linger in another queue: interviews, offers,
 * joining letters, approvals and follow-ups. Records stay in the database and the
 * deletion is logged.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ candidateId: string }> }) {
  const denied = await requireRecruitment(request, 'deleteApplicant', 'Only an Admin can delete an applicant.');
  if (denied) return denied;

  const { candidateId } = await params;
  const id = parseInt(candidateId);
  const candidate = await prisma.candidate.findFirst({
    where: { id, deletedAt: null },
    select: { id: true, applicationNo: true, convertedEmployeeId: true, currentStatus: { select: { statusCode: true } }, offerLetters: { select: { id: true } } },
  });
  if (!candidate) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (candidate.convertedEmployeeId || candidate.currentStatus?.statusCode === 'EMPLOYEE_CREATED') {
    return NextResponse.json({ error: 'This candidate is already an employee and cannot be deleted here.' }, { status: 409 });
  }

  const userId = Number(request.headers.get('x-user-id')) || null;
  const offerIds = candidate.offerLetters.map((o) => o.id);
  await prisma.$transaction([
    prisma.interviewSchedule.updateMany({ where: { candidateId: id, status: { in: ['Pending', 'Scheduled'] } }, data: { status: 'Cancelled' } }),
    prisma.offerLetter.updateMany({ where: { candidateId: id, status: { in: ['Draft', 'Pending Offer', 'Generated', 'Sent'] } }, data: { status: 'Closed' } }),
    prisma.recruitmentApproval.updateMany({ where: { entityType: 'Selection', entityId: { in: offerIds }, status: 'Pending' }, data: { status: 'Skipped' } }),
    prisma.appointmentOrder.updateMany({ where: { candidateId: id, status: { in: ['Draft', 'Generated', 'Sent'] } }, data: { status: 'Closed' } }),
    prisma.candidateJoining.updateMany({ where: { candidateId: id, approvalStatus: 'Pending' }, data: { approvalStatus: 'Rejected', joiningStatus: 'Rejected', approvalRemarks: 'Applicant deleted' } }),
    prisma.candidateFollowUp.updateMany({ where: { candidateId: id, status: 'Open' }, data: { status: 'Cancelled' } }),
    prisma.candidateActivityLog.create({ data: { candidateId: id, action: 'Applicant deleted', performedById: userId } }),
    prisma.candidate.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } }),
  ]);
  return NextResponse.json({ message: `${candidate.applicationNo} deleted` }, { status: 200 });
}
