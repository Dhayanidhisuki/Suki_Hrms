/**
 * GET /api/training-certificates/pdf — download a training certificate as PDF.
 * One of:
 *   ?id=            the certificate record (HR register)
 *   ?number=        its certificate number (an employee's training history)
 *   ?enrollmentId=  the certificate of a completed online course
 * An HR-side login may download any certificate of its company; an ESS-only
 * login only its own and its direct reports'. Anything else reads as not found.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isLearningHrSide, learningAuth, selfAndTeamEmployeeIds } from '@/lib/learning/shared';
import { generateCertificatePdf } from '@/lib/learning/certificatePdf';
import { certificateSetting, certificateTemplateFor, skillLevelTitle } from '@/lib/learning/certificateConfig';
import { certificationsOf } from '@/lib/learning/certificateLink';
import { safeErrorMessage } from '@/lib/safeError';

const notFound = () => NextResponse.json({ error: 'No certificate found' }, { status: 404 });

export async function GET(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    const { companyId, actor } = auth;

    const q = request.nextUrl.searchParams;
    const id = Number(q.get('id'));
    const number = q.get('number')?.trim();
    const enrollmentId = Number(q.get('enrollmentId'));

    let certificateId = Number.isInteger(id) && id > 0 ? id : null;
    if (!certificateId && !number) {
      if (!(Number.isInteger(enrollmentId) && enrollmentId > 0)) {
        return NextResponse.json({ error: 'Say which certificate to download' }, { status: 400 });
      }
      const enrollment = await prisma.courseEnrollment.findFirst({ where: { id: enrollmentId, companyId }, select: { certificateId: true } });
      if (!enrollment?.certificateId) return NextResponse.json({ error: 'No certificate was issued for this course' }, { status: 404 });
      certificateId = enrollment.certificateId;
    }

    const cert = await prisma.trainingCertificate.findFirst({
      where: { companyId, deletedAt: null, ...(certificateId ? { id: certificateId } : { certificateNumber: number }) },
    });
    if (!cert) return notFound();
    if (!(await isLearningHrSide(request))) {
      const mayRead = await selfAndTeamEmployeeIds(companyId, actor);
      if (!mayRead.has(cert.employeeId)) return notFound();
    }

    const [employee, company, history, enrollment, program, schedule] = await Promise.all([
      prisma.employee.findFirst({ where: { id: cert.employeeId, companyId }, select: { firstName: true, lastName: true, employeeCode: true } }),
      prisma.company.findUnique({ where: { id: companyId }, select: { name: true } }),
      // The training history row written with the certificate names what was completed.
      prisma.trainingHistory.findFirst({
        where: { companyId, employeeId: cert.employeeId, certificateNumber: cert.certificateNumber, deletedAt: null },
        orderBy: { id: 'desc' },
        select: { programName: true, method: true, scheduledDate: true, duration: true },
      }),
      prisma.courseEnrollment.findFirst({ where: { companyId, certificateId: cert.id }, select: { courseId: true, course: { select: { title: true } } } }),
      cert.trainingProgramId
        ? prisma.trainingProgram.findFirst({ where: { id: cert.trainingProgramId, companyId }, select: { name: true } })
        : null,
      cert.trainingScheduleId
        ? prisma.trainingSchedule.findFirst({ where: { id: cert.trainingScheduleId, companyId }, select: { title: true, scheduledDate: true, trainingProgramId: true } })
        : null,
    ]);
    if (!employee) return NextResponse.json({ error: 'The employee on this certificate was not found' }, { status: 422 });

    // A certificate issued for a Certification Master entry carries that name; a skill level one "Skill – Level".
    const certification = (await certificationsOf(companyId, [cert.id])).get(cert.id);
    const [skill, level] = await Promise.all([
      cert.skillId ? prisma.skill.findFirst({ where: { id: cert.skillId, companyId }, select: { name: true } }) : null,
      cert.skillLevelId ? prisma.skillLevel.findFirst({ where: { id: cert.skillLevelId, companyId }, select: { levelNumber: true, name: true } }) : null,
    ]);
    const levelTitle = skill && level ? skillLevelTitle(skill.name, level) : null;
    const title = certification?.name || levelTitle || history?.programName.replace(/^E-learning:\s*/, '') || enrollment?.course.title || program?.name || schedule?.title;
    if (!title) {
      return NextResponse.json({ error: 'This certificate has no course, training program or certification — add one to it first' }, { status: 422 });
    }
    const online = history?.method === 'E-LEARNING' || !!enrollment;

    // The course's or program's own template (Masters → Learning → Certificates).
    // A repeating course drops the enrolment link, so fall back to the course by name.
    const courseId = online
      ? enrollment?.courseId ?? (await prisma.course.findFirst({ where: { companyId, title: history?.programName.replace(/^E-learning:\s*/, '') ?? title }, select: { id: true } }))?.id
      : null;
    const programId = online ? null : cert.trainingProgramId ?? schedule?.trainingProgramId ?? null;
    const [template, setup] = await Promise.all([
      certificateTemplateFor(companyId, courseId ? { type: 'COURSE', id: courseId } : programId ? { type: 'PROGRAM', id: programId } : null),
      certificateSetting(companyId),
    ]);

    const pdf = await generateCertificatePdf({
      template,
      setup,
      companyId,
      companyName: company?.name ?? '',
      certificateNumber: cert.certificateNumber,
      employeeName: [employee.firstName, employee.lastName].filter(Boolean).join(' '),
      employeeCode: employee.employeeCode,
      title,
      mode: levelTitle ? null : online ? 'ONLINE' : cert.trainingScheduleId || history ? 'CLASSROOM' : null,
      completedOn: history?.scheduledDate ?? schedule?.scheduledDate ?? null,
      hours: history?.duration != null ? Number(history.duration) : null,
      issueDate: cert.issueDate,
      expiryDate: cert.expiryDate,
      skill: skill?.name ?? null,
      level: level ? `L${level.levelNumber} ${level.name}` : null,
      useDocumentTemplate: !template?.assigned,
    });

    const fileName = `Certificate-${cert.certificateNumber.replace(/[^A-Za-z0-9_-]+/g, '-')}.pdf`;
    return new NextResponse(Buffer.from(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (err) {
    console.error('[training-certificates/pdf] failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not create the certificate') }, { status: 500 });
  }
}
