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
import { employeeTypeProblem } from '@/lib/recruitment/employee-types';

const postingInclude = {
  department: { select: { id: true, name: true, code: true } },
  designation: { select: { id: true, name: true, code: true } },
  jobDescription: { select: { id: true, jdCode: true, title: true, status: true } },
  createdBy: { select: { id: true, email: true } },
  requisition: { select: { id: true, requisitionNo: true } },
  location: { select: { id: true, name: true, city: true } },
  subDepartment: { select: { id: true, name: true, code: true } },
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

const optNum = z.preprocess((v) => (v === '' || v == null ? undefined : v), z.coerce.number().min(0).optional());

const openingSchema = z.object({
  requisitionId: z.coerce.number().int().positive().optional().nullable(),
  jdId: z.coerce.number().int().positive().optional().nullable(),
  title: z.string().trim().min(1).max(200).optional(),
  closingDate: z.coerce.date().optional().nullable(),
  // A job posted directly (no requisition) carries its own details.
  departmentId: z.coerce.number().int().positive().optional().nullable(),
  designationId: z.coerce.number().int().positive().optional().nullable(),
  employmentType: z.string().trim().max(30).optional().nullable(),
  vacancies: z.coerce.number().int().min(1).max(9999).optional(),
  locationId: z.coerce.number().int().positive().optional().nullable(),
  minExperienceYears: optNum,
  maxExperienceYears: optNum,
  minSalary: optNum,
  maxSalary: optNum,
  // Ties the opening to a sub-department's headcount: it starts as a Draft, and
  // publishing checks the room left (docs/RECRUITMENT_AUTO_OPENINGS_PLAN_2026-11-13.md).
  subDepartmentId: z.coerce.number().int().positive().optional().nullable(),
});

/**
 * Create a Job Opening — posted directly with its own department, designation,
 * employee type (Intern for an internship), vacancies, location, experience and
 * salary; or, when `requisitionId` is given, from an APPROVED Manpower
 * Requisition, which supplies those details. Either way the opening gets its
 * own Job ID (JOB/YYYY/NNNN).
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
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const d = parsed.data;
  if (!d.requisitionId) return postDirect(d, companyId, createdByUserId);

  const req = await prisma.manpowerRequisition.findFirst({
    // Security audit 2026-11-07 (H6): company-scoped.
    where: { id: d.requisitionId, deletedAt: null, OR: [{ companyId }, { companyId: null }] },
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

/** A job posted directly — no requisition. */
async function postDirect(d: z.infer<typeof openingSchema>, companyId: number, createdByUserId: number | null) {
  const problems: string[] = [];
  if (!d.title) problems.push('Enter the job title.');
  if (!d.departmentId) problems.push('Choose the department.');
  if (!d.designationId) problems.push('Choose the designation.');
  if (!d.employmentType) problems.push('Choose the employee type.');
  if (d.minSalary != null && d.maxSalary != null && d.minSalary > d.maxSalary) problems.push('Minimum salary is more than the maximum.');
  if (d.minExperienceYears != null && d.maxExperienceYears != null && d.minExperienceYears > d.maxExperienceYears) problems.push('Minimum experience is more than the maximum.');
  if (problems.length) return NextResponse.json({ error: problems.join(' ') }, { status: 400 });

  const typeProblem = await employeeTypeProblem(d.employmentType!);
  if (typeProblem) return NextResponse.json({ error: typeProblem }, { status: 400 });
  const [dept, desig] = await Promise.all([
    prisma.department.findFirst({ where: { id: d.departmentId! }, select: { id: true } }),
    prisma.designation.findFirst({ where: { id: d.designationId! }, select: { id: true } }),
  ]);
  if (!dept) return NextResponse.json({ error: 'Department not found' }, { status: 400 });
  if (!desig) return NextResponse.json({ error: 'Designation not found' }, { status: 400 });
  if (d.jdId) {
    const jd = await prisma.jobDescription.findFirst({ where: { id: d.jdId, deletedAt: null, status: 'Active' }, select: { id: true } });
    if (!jd) return NextResponse.json({ error: 'Attach only an Active JD from JD Master' }, { status: 400 });
  }
  if (d.subDepartmentId) {
    const sub = await prisma.subDepartment.findFirst({ where: { id: d.subDepartmentId, departmentId: d.departmentId!, deletedAt: null }, select: { id: true } });
    if (!sub) return NextResponse.json({ error: 'That sub-department is not under the chosen department.' }, { status: 400 });
  }

  const jobCode = await allocateJobCode();
  const record = await prisma.jobPosting.create({
    data: {
      subDepartmentId: d.subDepartmentId ?? null,
      title: d.title!,
      departmentId: d.departmentId!,
      designationId: d.designationId!,
      jdId: d.jdId ?? null,
      vacancies: d.vacancies ?? 1,
      employmentType: d.employmentType!,
      minExperienceYears: d.minExperienceYears ?? null,
      maxExperienceYears: d.maxExperienceYears ?? null,
      minSalary: d.minSalary ?? null,
      maxSalary: d.maxSalary ?? null,
      locationId: d.locationId ?? null,
      closingDate: d.closingDate ?? null,
      jobCode,
      // Tied to a sub-department → a Draft: HR sets the JD and salary, then publishes (room check).
      status: d.subDepartmentId ? 'Draft' : 'Open',
      createdByUserId,
      companyId,
    },
    include: postingInclude,
  });
  return NextResponse.json(record, { status: 201 });
}
