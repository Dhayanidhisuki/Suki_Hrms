/**
 * Training certificate download: who may download, what the certificate names,
 * and the printed date / duration formats.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const db = vi.hoisted(() => ({
  trainingCertificate: { findFirst: vi.fn() },
  employee: { findFirst: vi.fn() },
  company: { findUnique: vi.fn() },
  trainingHistory: { findFirst: vi.fn() },
  courseEnrollment: { findFirst: vi.fn() },
  trainingProgram: { findFirst: vi.fn() },
  trainingSchedule: { findFirst: vi.fn() },
  course: { findFirst: vi.fn() },
}));
const config = vi.hoisted(() => ({ certificateSetting: vi.fn(async () => null), certificateTemplateFor: vi.fn(async () => null) }));
const access = vi.hoisted(() => ({ hrSide: false, mine: new Set<number>() }));
const draw = vi.hoisted(() => vi.fn<(input: Record<string, unknown>) => Promise<Uint8Array>>(async () => new Uint8Array([37, 80, 68, 70])));

vi.mock('@/lib/prisma', () => ({ prisma: db }));
vi.mock('@/lib/learning/shared', () => ({
  learningAuth: () => ({ companyId: 1, actor: { userId: 5, employeeId: null, source: 'user' } }),
  isLearningHrSide: async () => access.hrSide,
  selfAndTeamEmployeeIds: async () => access.mine,
}));
vi.mock('@/lib/learning/certificatePdf', () => ({ generateCertificatePdf: draw }));
vi.mock('@/lib/learning/certificateConfig', () => config);

import { GET } from '@/app/api/training-certificates/pdf/route';

const get = (query: string) => GET(new NextRequest(`http://localhost/api/training-certificates/pdf${query}`));
const cert = { id: 9, employeeId: 20, certificateNumber: 'CERT0009', trainingProgramId: null, trainingScheduleId: null, issueDate: new Date('2026-11-30'), expiryDate: null };

beforeEach(() => {
  vi.clearAllMocks();
  access.hrSide = false;
  access.mine = new Set([20]);
  db.trainingCertificate.findFirst.mockResolvedValue(cert);
  db.employee.findFirst.mockResolvedValue({ firstName: 'Asha', lastName: 'K', employeeCode: 'EMP001' });
  db.company.findUnique.mockResolvedValue({ name: 'Acme' });
  db.trainingHistory.findFirst.mockResolvedValue({ programName: 'E-learning: Docker Basics', method: 'E-LEARNING', scheduledDate: new Date('2026-11-29'), duration: 2 });
  db.courseEnrollment.findFirst.mockResolvedValue(null);
});

describe('GET /api/training-certificates/pdf', () => {
  it('gives an employee their own certificate as a PDF download', async () => {
    const res = await get('?id=9');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
    expect(res.headers.get('Content-Disposition')).toBe('attachment; filename="Certificate-CERT0009.pdf"');
    expect(draw.mock.calls[0][0]).toMatchObject({ title: 'Docker Basics', mode: 'ONLINE', employeeName: 'Asha K', hours: 2 });
  });

  it("hides another employee's certificate from an employee login", async () => {
    access.mine = new Set([21]);
    const res = await get('?id=9');
    expect(res.status).toBe(404);
    expect(draw).not.toHaveBeenCalled();
  });

  it('lets an HR login download any certificate of the company', async () => {
    access.hrSide = true;
    access.mine = new Set();
    expect((await get('?id=9')).status).toBe(200);
    expect(db.trainingCertificate.findFirst.mock.calls[0][0].where).toMatchObject({ companyId: 1, id: 9 });
  });

  it('finds a certificate by its number, within the company', async () => {
    await get('?number=CERT0009');
    expect(db.trainingCertificate.findFirst.mock.calls[0][0].where).toMatchObject({ companyId: 1, certificateNumber: 'CERT0009' });
  });

  it("prints with the course's own template", async () => {
    db.courseEnrollment.findFirst.mockResolvedValue({ courseId: 6, course: { title: 'Docker Basics' } });
    await get('?id=9');
    expect(config.certificateTemplateFor).toHaveBeenCalledWith(1, { type: 'COURSE', id: 6 });
  });

  it('names a classroom certificate from its program when there is no history', async () => {
    db.trainingHistory.findFirst.mockResolvedValue(null);
    db.trainingCertificate.findFirst.mockResolvedValue({ ...cert, trainingProgramId: 3, trainingScheduleId: 4 });
    db.trainingProgram.findFirst.mockResolvedValue({ name: 'Welding Safety' });
    db.trainingSchedule.findFirst.mockResolvedValue({ title: 'Batch 1', scheduledDate: new Date('2026-11-20') });
    expect((await get('?id=9')).status).toBe(200);
    expect(draw.mock.calls[0][0]).toMatchObject({ title: 'Welding Safety', mode: 'CLASSROOM' });
  });

  it('refuses a certificate that names no course or program', async () => {
    db.trainingHistory.findFirst.mockResolvedValue(null);
    expect((await get('?id=9')).status).toBe(422);
  });

  it('says so when a course issued no certificate', async () => {
    db.courseEnrollment.findFirst.mockResolvedValue({ certificateId: null });
    const res = await get('?enrollmentId=4');
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('No certificate was issued for this course');
  });

  it('asks which certificate when none is named', async () => {
    expect((await get('')).status).toBe(400);
  });
});

describe('certificate formats', () => {
  it('prints stored dates without shifting the day, and short durations in minutes', async () => {
    const real = await vi.importActual<typeof import('@/lib/learning/certificatePdf')>('@/lib/learning/certificatePdf');
    expect(real.certificateDate(new Date('2026-11-30T00:00:00Z'))).toBe('30 November 2026');
    expect(real.certificateHours(8)).toBe('8 hours');
    expect(real.certificateHours(1)).toBe('1 hour');
    expect(real.certificateHours(0.05)).toBe('3 minutes');
    expect(real.certificateHours(0)).toBeNull();
  });
});
