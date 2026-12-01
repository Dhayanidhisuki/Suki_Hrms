/**
 * Test data on hrmsdemo for the Learning screens connected on 1 Dec 2026:
 * external training, on-the-job training, development plan, monthly plan,
 * certification, training documents and online-course evaluation.
 *
 *   npx tsx scripts/seed-learning-gap-testdata.mts --apply    reset the TEST records to their starting state
 *   npx tsx scripts/seed-learning-gap-testdata.mts --remove   delete them
 *
 * Runs only against hrmsdemo. Uses the existing demo logins; creates none.
 * Every record it makes is named "TEST …" or hangs off one that is.
 */

import { readFileSync } from 'node:fs';

for (const line of readFileSync(new URL('../.env', import.meta.url), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
}

const mode = process.argv.includes('--apply') ? 'apply' : process.argv.includes('--remove') ? 'remove' : null;
if (!mode) {
  console.log('Pass --apply (reset the test data) or --remove.');
  process.exit(0);
}

const { PrismaClient } = await import('@prisma/client');
const { PDFDocument, StandardFonts } = await import('pdf-lib');
const { saveUploadedFile, deleteStoredFile } = await import('../src/lib/file-storage');
const p = new PrismaClient();

const COMPANY = 1;
const PLAN_MARK = 'TEST gap flows';
const day = (s: string) => new Date(`${s}T00:00:00Z`);

async function removeTestData() {
  const c = { companyId: COMPANY };
  const skillIds = (await p.skill.findMany({ where: { ...c, code: { startsWith: 'TEST-' } }, select: { id: true } })).map((x) => x.id);
  const programIds = (await p.trainingProgram.findMany({ where: { ...c, code: { startsWith: 'TEST-' } }, select: { id: true } })).map((x) => x.id);
  const courseIds = (await p.course.findMany({ where: { ...c, code: { startsWith: 'TEST-' } }, select: { id: true } })).map((x) => x.id);
  const certificationIds = (await p.certificationMaster.findMany({ where: { ...c, name: { startsWith: 'TEST ' } }, select: { id: true } })).map((x) => x.id);

  const enrollmentIds = (await p.courseEnrollment.findMany({ where: { ...c, courseId: { in: courseIds } }, select: { id: true } })).map((x) => x.id);
  await p.courseModuleProgress.deleteMany({ where: { enrollmentId: { in: enrollmentIds } } });
  await p.courseEffectiveness.deleteMany({ where: { ...c, enrollmentId: { in: enrollmentIds } } });
  await p.courseCycleHistory.deleteMany({ where: { ...c, enrollmentId: { in: enrollmentIds } } });
  await p.courseEnrollment.deleteMany({ where: { id: { in: enrollmentIds } } });
  await p.courseModule.deleteMany({ where: { courseId: { in: courseIds } } });
  await p.course.deleteMany({ where: { id: { in: courseIds } } });

  const scheduleIds = (await p.trainingSchedule.findMany({ where: { ...c, trainingProgramId: { in: programIds } }, select: { id: true } })).map((x) => x.id);
  await p.trainingAttendance.deleteMany({ where: { ...c, trainingScheduleId: { in: scheduleIds } } });
  await p.trainingNomination.deleteMany({ where: { ...c, trainingScheduleId: { in: scheduleIds } } });
  await p.trainingSchedule.deleteMany({ where: { id: { in: scheduleIds } } });

  const planIds = (await p.monthlyTrainingPlan.findMany({ where: { ...c, remarks: PLAN_MARK }, select: { id: true } })).map((x) => x.id);
  await p.monthlyTrainingPlanLine.deleteMany({ where: { ...c, OR: [{ monthlyPlanId: { in: planIds } }, { trainingProgramId: { in: programIds } }] } });
  await p.monthlyTrainingPlan.deleteMany({ where: { id: { in: planIds } } });

  const externalIds = (await p.externalTraining.findMany({ where: { ...c, title: { startsWith: 'TEST ' } }, select: { id: true } })).map((x) => x.id);
  await p.externalTrainingParticipant.deleteMany({ where: { ...c, externalTrainingId: { in: externalIds } } });
  await p.externalTraining.deleteMany({ where: { id: { in: externalIds } } });

  const idpIds = (await p.individualDevelopmentPlan.findMany({ where: { ...c, title: { startsWith: 'TEST ' } }, select: { id: true } })).map((x) => x.id);
  await p.trainingNeedRequest.deleteMany({ where: { ...c, OR: [
    { tnaReference: { in: idpIds.map((id) => `IDP:${id}`) } }, { skillId: { in: skillIds } }, { trainingProgramId: { in: programIds } },
  ] } });
  await p.individualDevelopmentPlan.deleteMany({ where: { id: { in: idpIds } } });
  await p.ojtAssignment.deleteMany({ where: { ...c, trainingProgramId: { in: programIds } } });
  await p.trainingHistory.deleteMany({ where: { ...c, OR: [{ trainingProgramId: { in: programIds } }, { programName: { contains: 'TEST ' } }] } });

  const linked = (await p.trainingCertificateLink.findMany({ where: { ...c, certificationId: { in: certificationIds } }, select: { certificateId: true } })).map((x) => x.certificateId);
  await p.trainingCertificateLink.deleteMany({ where: { ...c, certificationId: { in: certificationIds } } });
  await p.trainingCertificate.deleteMany({ where: { ...c, OR: [{ id: { in: linked } }, { trainingProgramId: { in: programIds } }] } });
  await p.certificationMaster.deleteMany({ where: { id: { in: certificationIds } } });

  const docs = await p.trainingDocument.findMany({ where: { ...c, title: { startsWith: 'TEST ' } }, select: { id: true, filePath: true } });
  for (const d of docs) await deleteStoredFile(d.filePath).catch(() => undefined);
  await p.trainingDocument.deleteMany({ where: { id: { in: docs.map((d) => d.id) } } });

  await p.skillSignOff.deleteMany({ where: { ...c, skillId: { in: skillIds } } });
  await p.employeeSkillLevel.deleteMany({ where: { ...c, skillId: { in: skillIds } } });
  await p.trainingProgram.deleteMany({ where: { id: { in: programIds } } });
  await p.skill.deleteMany({ where: { id: { in: skillIds } } });
}

async function pdf(title: string, body: string) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([420, 300]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText(title, { x: 30, y: 240, size: 14, font });
  page.drawText(body, { x: 30, y: 200, size: 10, font });
  return Buffer.from(await doc.save());
}

async function createTestData() {
  const employee = async (code: string) => (await p.employee.findFirstOrThrow({ where: { companyId: COMPANY, employeeCode: code, deletedAt: null }, select: { id: true } })).id;
  const [bala, gopi] = [await employee('DEMO048'), await employee('DEMO049')];
  const hr = await p.user.findFirstOrThrow({ where: { email: 'hr.demo@suki.hrms' }, select: { id: true } });
  const levels = await p.skillLevel.findMany({ where: { companyId: COMPANY, deletedAt: null }, orderBy: { levelNumber: 'asc' } });
  const L = (n: number) => levels.find((l) => l.levelNumber === n)!.id;

  const skill = (code: string, name: string) => p.skill.create({ data: { companyId: COMPANY, code, name, category: 'Test' } });
  const forklift = await skill('TEST-FLT', 'TEST Forklift Driving');
  const cnc = await skill('TEST-CNC', 'TEST CNC Setting');
  const fire = await skill('TEST-FIRE', 'TEST Fire Safety');

  const program = (code: string, name: string, skillId: number, toLevelId: number) =>
    p.trainingProgram.create({ data: { companyId: COMPANY, code, name, skillId, toLevelId } });
  const forkliftProgram = await program('TEST-P1', 'TEST Forklift Safety', forklift.id, L(2));
  const cncProgram = await program('TEST-P2', 'TEST CNC Setting on the job', cnc.id, L(3));

  for (const [employeeId, skillId, level] of [[bala, forklift.id, 1], [bala, cnc.id, 1], [bala, fire.id, 1], [gopi, forklift.id, 1], [gopi, cnc.id, 2], [gopi, fire.id, 1]]) {
    await p.employeeSkillLevel.create({ data: { companyId: COMPANY, employeeId, skillId, currentLevelId: L(level) } });
  }

  await p.certificationMaster.create({ data: { companyId: COMPANY, name: 'TEST Forklift Operator Licence', issuingBody: 'Safety Council (test)', validityMonths: 12 } });

  const external = await p.externalTraining.create({
    data: {
      companyId: COMPANY, title: 'TEST Forklift licence at Safety Council', providerName: 'Safety Council (test)', status: 'APPROVED',
      trainingProgramId: forkliftProgram.id, startDate: day('2026-11-27'), endDate: day('2026-11-28'), employeeIds: JSON.stringify([bala, gopi]),
    },
  });
  for (const employeeId of [bala, gopi]) {
    await p.externalTrainingParticipant.create({ data: { companyId: COMPANY, externalTrainingId: external.id, employeeId, status: 'NOMINATED' } });
  }

  await p.ojtAssignment.create({ data: { companyId: COMPANY, employeeId: bala, trainingProgramId: cncProgram.id, status: 'IN_PROGRESS', startDate: day('2026-11-20') } });

  await p.individualDevelopmentPlan.create({
    data: {
      companyId: COMPANY, employeeId: gopi, title: 'TEST Grow into CNC setter', status: 'ACTIVE', skillId: cnc.id,
      currentLevelId: L(2), targetLevelId: L(3), startDate: day('2026-12-01'), targetDate: day('2027-03-31'),
    },
  });

  await p.monthlyTrainingPlan.create({
    data: {
      companyId: COMPANY, year: 2026, month: 12, status: 'APPROVED', remarks: PLAN_MARK,
      lines: { create: [
        { companyId: COMPANY, trainingProgramId: forkliftProgram.id, plannedDate: day('2026-12-15'), participantCount: 2, status: 'PLANNED' },
        { companyId: COMPANY, trainingProgramId: cncProgram.id, participantCount: 1, status: 'PLANNED' },
      ] },
    },
  });

  const session = await p.trainingSchedule.create({
    data: { companyId: COMPANY, trainingProgramId: forkliftProgram.id, title: 'TEST Forklift Safety - Batch 1', scheduledDate: day('2026-12-22'), method: 'CLASSROOM', status: 'SCHEDULED' },
  });
  await p.trainingNomination.create({ data: { companyId: COMPANY, trainingScheduleId: session.id, employeeId: bala, status: 'APPROVED' } });

  const documents: [string, string, { trainingProgramId?: number; employeeId?: number }, string][] = [
    ['TEST Forklift safety handbook', 'MATERIAL', { trainingProgramId: forkliftProgram.id }, 'Bala should see this (own training).'],
    ['TEST Plant safety policy', 'POLICY', {}, 'Everyone should see this.'],
    ['TEST Forklift course invoice', 'INVOICE', { trainingProgramId: forkliftProgram.id }, 'Employees must NOT see this.'],
    ['TEST Your forklift training letter', 'OTHER', { employeeId: bala }, 'Only Bala should see this.'],
  ];
  for (const [title, docType, link, note] of documents) {
    const file = await pdf(title, note);
    const filePath = await saveUploadedFile(file, `training/${COMPANY}`, `${title}.pdf`);
    await p.trainingDocument.create({ data: { companyId: COMPANY, title, docType, filePath, fileSize: file.length, mimeType: 'application/pdf', uploadedByUserId: hr.id, ...link } });
  }

  const course = await p.course.create({
    data: {
      companyId: COMPANY, code: 'TEST-CRS1', title: 'TEST Fire Safety Basics', status: 'PUBLISHED', skillId: fire.id, skillLevelOnCompletionId: L(3),
      modules: { create: [{ title: 'Read the fire safety rules', contentType: 'TEXT', sortOrder: 1 }] },
    },
    include: { modules: true },
  });
  for (const [employeeId, cycle, completed] of [[bala, 2, '2026-11-30'], [gopi, 1, '2026-11-27']] as [number, number, string][]) {
    const enrollment = await p.courseEnrollment.create({
      data: { companyId: COMPANY, courseId: course.id, employeeId, status: 'COMPLETED', progressPct: 100, cycle, completedAt: day(completed) },
    });
    await p.courseModuleProgress.create({ data: { enrollmentId: enrollment.id, moduleId: course.modules[0].id, completedAt: day(completed) } });
    if (cycle > 1) {
      await p.courseCycleHistory.create({ data: { companyId: COMPANY, enrollmentId: enrollment.id, employeeId, courseId: course.id, cycle: 1, completedAt: day('2026-05-30'), scorePct: 80 } });
    }
  }
}

try {
  const [{ db }] = await p.$queryRawUnsafe<{ db: string }[]>('SELECT DB_NAME() db');
  if (db !== 'hrmsdemo') throw new Error(`Refusing to run: connected to "${db}", this script is for hrmsdemo only.`);
  await removeTestData();
  if (mode === 'apply') await createTestData();
  console.log(mode === 'apply' ? 'Test data is ready on hrmsdemo.' : 'Test data removed from hrmsdemo.');
} catch (err) {
  console.error(err instanceof Error ? err.message.split('\n').slice(-4).join('\n') : err);
  process.exitCode = 1;
} finally {
  await p.$disconnect();
}
