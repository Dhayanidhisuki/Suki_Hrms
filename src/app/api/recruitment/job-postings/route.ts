/**
 * GET  /api/recruitment/job-postings — list (optional jdId filter)
 * POST /api/recruitment/job-postings — create; Attach JD from Active JD Master
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { z } from 'zod';
import { allocateJobCode } from '@/lib/recruitment/requisition-sequence';
import { getCompanyId } from '@/lib/companyScope';

const postingInclude = {
  department: { select: { id: true, name: true, code: true } },
  designation: { select: { id: true, name: true, code: true } },
  jobDescription: { select: { id: true, jdCode: true, title: true, status: true } },
  createdBy: { select: { id: true, email: true } },
  requisition: { select: { id: true, requisitionNo: true } },
  location: { select: { id: true, name: true, city: true } },
  _count: { select: { candidates: true } },
};

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  // Security audit 2026-11-07 (H6): company-scoped.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;

  const { searchParams } = new URL(request.url);
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1', 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') ?? '20', 10) || 20));
  const jdId = searchParams.get('jdId') ? Number(searchParams.get('jdId')) : undefined;
  const status = searchParams.get('status')?.trim();
  const search = searchParams.get('search')?.trim();

  const where = {
    deletedAt: null,
    // Security audit 2026-11-07 (H6): company-scoped. Legacy rows (companyId NULL) stay visible.
    OR: [{ companyId }, { companyId: null }],
    ...(jdId && !Number.isNaN(jdId) ? { jdId } : {}),
    ...(status ? { status } : {}),
    ...(search ? { title: { contains: search } } : {}),
  };

  const [data, total] = await Promise.all([
    prisma.jobPosting.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: postingInclude,
    }),
    prisma.jobPosting.count({ where }),
  ]);

  return NextResponse.json({
    data,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
}

const openingSchema = z.object({
  requisitionId: z.coerce.number().int().positive(),
  jdId: z.coerce.number().int().positive().optional().nullable(),
  title: z.string().trim().min(1).max(200).optional(),
  closingDate: z.coerce.date().optional().nullable(),
});

/**
 * Create a Job Opening from an APPROVED Manpower Requisition (BRD §2: Manpower
 * Requisition → Approval → Job Opening). Department, designation, vacancies,
 * location, employment type, salary and experience come from the requisition;
 * the opening gets its own Job ID (JOB/YYYY/NNNN).
 */
export async function POST(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const createdByUserId = Number(request.headers.get('x-user-id')) || null;
  // Security audit 2026-11-07 (H6): company-scoped.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;

  const parsed = openingSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'A job opening is created from an approved Manpower Requisition — choose one.', details: parsed.error.flatten() }, { status: 400 });
  }

  const req = await prisma.manpowerRequisition.findFirst({
    // Security audit 2026-11-07 (H6): company-scoped.
    where: { id: parsed.data.requisitionId, deletedAt: null, OR: [{ companyId }, { companyId: null }] },
    include: { jobOpenings: { where: { deletedAt: null }, select: { id: true } } },
  });
  if (!req) return NextResponse.json({ error: 'Requisition not found' }, { status: 404 });
  if (req.status !== 'Approved' && req.status !== 'Opened') {
    return NextResponse.json({ error: `Requisition ${req.requisitionNo} is ${req.status.toLowerCase()} — only an approved requisition can be opened.` }, { status: 409 });
  }
  if (req.jobOpenings.length > 0) {
    return NextResponse.json({ error: `A job opening already exists for ${req.requisitionNo}.` }, { status: 409 });
  }

  const jdId = parsed.data.jdId ?? req.jdId ?? null;
  if (jdId) {
    const jd = await prisma.jobDescription.findFirst({ where: { id: jdId, deletedAt: null, status: 'Active' }, select: { id: true } });
    if (!jd) return NextResponse.json({ error: 'Attach only an Active JD from JD Master' }, { status: 400 });
  }

  const jobCode = await allocateJobCode();
  const record = await prisma.$transaction(async (tx) => {
    const created = await tx.jobPosting.create({
      data: {
        title: parsed.data.title ?? req.title,
        departmentId: req.departmentId,
        designationId: req.designationId,
        jdId,
        vacancies: req.vacancies,
        employmentType: req.employmentType,
        minExperienceYears: req.minExperienceYears,
        maxExperienceYears: req.maxExperienceYears,
        minSalary: req.minSalary,
        maxSalary: req.maxSalary,
        locationId: req.locationId,
        closingDate: parsed.data.closingDate ?? req.requiredByDate,
        requisitionId: req.id,
        jobCode,
        status: 'Open',
        createdByUserId,
        // Security audit 2026-11-07 (H6): company-scoped.
        companyId,
      },
      include: postingInclude,
    });
    await tx.manpowerRequisition.update({ where: { id: req.id }, data: { status: 'Opened' } });
    return created;
  });
  return NextResponse.json(record, { status: 201 });
}
