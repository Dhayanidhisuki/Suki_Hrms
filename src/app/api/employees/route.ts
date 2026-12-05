/**
 * GET  /api/employees          — list employees (paginated, filterable)
 * POST /api/employees          — create employee with Basic/Personal/Contact/Job Profile
 */

import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { checkEmployeePermission, checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { employeeCreateSchema } from '@/lib/validations/employee';
import { summarizeExpiry } from '@/lib/document-expiry';
import { logActivity } from '@/lib/activity-log';
import { calculateProbationEndDate } from '@/lib/employee-form-fields';
import { randomUUID } from 'crypto';
import { allocateEmployeeCode } from '@/lib/employee/codePolicy';
import { allocateEmpId, empIdTakenMessage } from '@/lib/employee/empIdPolicy';
import { creationChain, initialiseLifecycle } from '@/lib/employee/lifecycle';
import { recordReportingChange, resolveNoticePeriod } from '@/lib/employee/resolveJob';
import { scopeContextFromHeaders, visibleEmployeeWhere } from '@/lib/employee/scope';
import { audit } from '@/lib/platform/audit/service';
import { emitPlatformEvent } from '@/lib/platform/events';
import { safeErrorMessage } from '@/lib/safeError';
import { shiftJobWhere } from '@/lib/dashboardOrgFilter';
import { empId } from '@/lib/employeeId';

/**
 * Sort allowlist for the Employees list (UI-redesign scope exception —
 * see CLAUDE.md: sortBy/sortDir on a GET list endpoint, fields never taken
 * from the client string directly). `name` sorts by first name then last
 * name; department/designation/unit are deliberately not offered — they
 * live on `jobInfos`, a to-many relation Prisma can't order a query by
 * without a raw query or a schema change, out of scope here.
 */
const EMPLOYEE_SORT_FIELDS: Record<string, Prisma.EmployeeOrderByWithRelationInput[]> = {
  name: [{ firstName: 'asc' }, { lastName: 'asc' }],
  employeeCode: [{ employeeCode: 'asc' }],
  oldEmployeeCode: [{ oldEmployeeCode: 'asc' }],
  createdAt: [{ createdAt: 'asc' }],
  status: [{ status: 'asc' }],
};

function employeeOrderBy(sortBy: string | null, sortDir: string | null): Prisma.EmployeeOrderByWithRelationInput[] {
  const fields = sortBy ? EMPLOYEE_SORT_FIELDS[sortBy] : undefined;
  // Unknown/absent sortBy falls back to the exact pre-existing default —
  // every caller that never passes sortBy is unaffected.
  if (!fields) return [{ createdAt: 'desc' }];
  const dir = sortDir === 'desc' ? 'desc' : 'asc';
  return fields.map((f) => {
    const [key] = Object.keys(f);
    return { [key]: dir } as Prisma.EmployeeOrderByWithRelationInput;
  });
}

export async function GET(request: NextRequest) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;
  // Scoped here since new callers (Time Office pickers) depend on it not
  // leaking other companies' employees — the rest of this module's routes
  // still trust client-supplied companyId (pre-existing gap, flagged
  // separately, out of scope to fix in full right now).
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = parseInt(searchParams.get('limit') ?? '20');
  const search = searchParams.get('search') ?? '';
  const status = searchParams.get('status');
  const departmentId = searchParams.get('departmentId');
  const designationId = searchParams.get('designationId');
  const employeeTypeId = searchParams.get('employeeTypeId');
  const unitId = searchParams.get('unitId');
  // Optional (dashboard drill-down links): current job's shift. Absent → no change.
  const shiftIdRaw = Number(searchParams.get('shiftId'));
  const shiftId = Number.isInteger(shiftIdRaw) && shiftIdRaw > 0 ? shiftIdRaw : null;
  // Optional: web-attendance site (Masters › Sites, mapped in Job Profile).
  // Absent → no change for existing callers.
  const siteIdRaw = Number(searchParams.get('siteId'));
  const siteId = Number.isInteger(siteIdRaw) && siteIdRaw > 0 ? siteIdRaw : null;
  const sortBy = searchParams.get('sortBy');
  const sortDir = searchParams.get('sortDir');

  const jobInfoFilter =
    departmentId || designationId || employeeTypeId || unitId || shiftId
      ? {
          some: {
            effectiveTo: null,
            ...(departmentId ? { departmentId: parseInt(departmentId) } : {}),
            ...(designationId ? { designationId: parseInt(designationId) } : {}),
            ...(employeeTypeId ? { employeeTypeId: parseInt(employeeTypeId) } : {}),
            ...(unitId ? { unitId: parseInt(unitId) } : {}),
            ...(shiftId ? shiftJobWhere(shiftId) : {}),
          },
        }
      : undefined;

  // BRD 01 §20: the caller sees the union of their data scopes (+ SELF);
  // superadmin bypasses. Applied in the query, never after the read.
  const ctx = scopeContextFromHeaders(request.headers);
  const scopeWhere = await visibleEmployeeWhere(ctx.userId, scope.companyId, { isSuperAdmin: ctx.isSuperAdmin });

  const where = {
    AND: [scopeWhere],
    companyId: scope.companyId,
    deletedAt: null,
    ...(status ? { status } : {}),
    ...(jobInfoFilter ? { jobInfos: jobInfoFilter } : {}),
    ...(siteId ? { attendanceSites: { some: { siteId } } } : {}),
    ...(search
      ? {
          OR: [
            { employeeCode: { contains: search } },
            { oldEmployeeCode: { contains: search } },
            { firstName: { contains: search } },
            { lastName: { contains: search } },
          ],
        }
      : {}),
  };

  // view=directory (useEmployeeDirectory, ~120 pages): only the org placement
  // the lookup reads — same permission, scope and filters, but none of the
  // personal details, managers or documents the full list carries per row.
  // view=options (2026-12-05): employee pickers — id, codes and name only, one
  // query, so a dropdown can hold the whole company instead of the first 200.
  if (searchParams.get('view') === 'options') {
    const rows = await prisma.employee.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: employeeOrderBy(sortBy, sortDir),
      select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true, isActive: true, status: true },
    });
    return NextResponse.json({ data: rows, pagination: { page, limit, total: rows.length, totalPages: 1 } });
  }

  if (searchParams.get('view') === 'directory') {
    const rows = await prisma.employee.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: employeeOrderBy(sortBy, sortDir),
      select: {
        id: true,
        employeeCode: true,
        oldEmployeeCode: true,
        firstName: true,
        lastName: true,
        profilePhotoPath: true,
        isActive: true,
        jobInfos: {
          where: { effectiveTo: null },
          take: 1,
          select: {
            shiftMasterId: true,
            shiftAssignmentType: true,
            department: { select: { id: true, name: true } },
            designation: { select: { name: true } },
            employeeType: { select: { name: true } },
            unit: { select: { id: true, name: true } },
            shiftRotationPlan: { select: { slots: { select: { shiftMasterId: true } } } },
          },
        },
      },
    });
    return NextResponse.json({ data: rows, pagination: { page, limit, total: rows.length, totalPages: 1 } });
  }

  const [employees, total] = await Promise.all([
    prisma.employee.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: employeeOrderBy(sortBy, sortDir),
      // The photo bytes (VarBinary) went out as a JSON number array — 15 rows
      // were 4.5 MB and took 20–40 s (Suki, 5 Dec). The list shows the photo
      // through profilePhotoPath → /api/employees/[id]/photo instead.
      omit: { profilePhoto: true },
      include: {
        company: { select: { id: true, name: true } },
        personalDetails: true,
        jobInfos: {
          where: { effectiveTo: null },
          include: {
            department: { select: { id: true, name: true } },
            designation: { select: { id: true, name: true } },
            employeeType: { select: { id: true, name: true } },
            unit: { select: { id: true, name: true } },
            shiftRotationPlan: { select: { slots: { select: { shiftMasterId: true } } } },
          },
          take: 1,
        },
        reportingManager: {
          select: { id: true, firstName: true, lastName: true, employeeCode: true, isActive: true, status: true },
        },
        secondReportingManager: {
          select: { id: true, firstName: true, lastName: true, employeeCode: true, isActive: true, status: true },
        },
        documents: {
          select: { id: true, expiryDate: true },
        },
      },
    }),
    prisma.employee.count({ where }),
  ]);

  return NextResponse.json({
    data: employees.map((emp) => ({
      ...emp,
      documentExpirySummary: summarizeExpiry(emp.documents),
    })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
}

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'employee.create');
  if (permErr) return permErr;

  const body = await request.json();

  // Always server-generated from the company's code policy (BRD 01 §7.2),
  // allocated inside the create transaction — ignore whatever the client sent.
  body.employeeCode = '__AUTO__';

  const parsed = employeeCreateSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const performedByUserId = Number(request.headers.get('x-user-id')) || null;
  const actor = { userId: performedByUserId };

  if (data.reportingManagerId) {
    const manager = await prisma.employee.findFirst({
      where: { id: data.reportingManagerId, deletedAt: null },
      select: { id: true },
    });
    if (!manager) {
      return NextResponse.json({ error: 'Reporting manager not found' }, { status: 400 });
    }
  }

  if (data.secondReportingManagerId) {
    const secondManager = await prisma.employee.findFirst({
      where: { id: data.secondReportingManagerId, deletedAt: null },
      select: { id: true },
    });
    if (!secondManager) {
      return NextResponse.json({ error: 'Second reporting manager not found' }, { status: 400 });
    }
  }

  if (data.costCentreId) {
    const cc = await prisma.costCentre.findFirst({
      where: { id: data.costCentreId, companyId: data.companyId, deletedAt: null, isActive: true },
      select: { id: true },
    });
    if (!cc) return NextResponse.json({ error: 'Cost centre not found or inactive in this company' }, { status: 400 });
  }

  if (data.oldEmployeeCode) {
    const taken = await empIdTakenMessage(data.companyId, data.oldEmployeeCode);
    if (taken) return NextResponse.json({ error: taken }, { status: 409 });
  }

  try {
    const employee = await prisma.$transaction(async (tx) => {
      const employeeCode = await allocateEmployeeCode(data.companyId, tx);
      const newEmpId = data.oldEmployeeCode ?? (await allocateEmpId(data.companyId, tx));
      // §19: offer value not carried by the manual form → grade default, else policy.
      const notice = await resolveNoticePeriod(data.companyId, data.gradeId ?? null, null, tx);
      const created = await tx.employee.create({
        data: {
          companyId: data.companyId,
          title: data.title,
          firstName: data.firstName,
          middleName: data.middleName ?? null,
          lastName: data.lastName,
          fatherName: data.fatherName ?? null,
          employeeCode,
          oldEmployeeCode: newEmpId,
          officeEmail: data.officeEmail,
          status: data.status,
          personUid: randomUUID(),
          reportingManagerId: data.reportingManagerId,
          secondReportingManagerId: data.secondReportingManagerId,
          profilePhotoPath: data.profilePhotoPath,
          signaturePath: data.signaturePath,
          jobInfos: {
            create: [
              {
                departmentId: data.departmentId,
                subDepartmentId: data.subDepartmentId,
                designationId: data.designationId,
                employeeTypeId: data.employeeTypeId,
                categoryId: data.categoryId,
                subCategory: data.subCategory,
                gradeId: data.gradeId,
                levelId: data.levelId,
                unitId: data.unitId,
                costCentreId: data.costCentreId ?? null,
                productionLine: data.productionLine,
                additionalRole: data.additionalRole,
                teamGroup: data.teamGroup,
                joinDate: data.joinDate,
                probationPeriodMonths: data.probationPeriodMonths,
                probationEndDate: calculateProbationEndDate(data.joinDate, data.probationPeriodMonths),
                shiftMasterId: data.shiftMasterId,
                shiftAssignmentType: data.shiftAssignmentType,
                shiftRotationPlanId: data.shiftAssignmentType === 'ROTATIONAL' ? data.shiftRotationPlanId : null,
                effectiveFrom: data.joinDate,
                noticePeriodDays: notice.days,
                noticePeriodSource: notice.source,
                changeReason: 'JOINING',
                ...(data.jobProfile ?? {}),
              },
            ],
          },
          personalDetails: data.personalDetails ? { create: data.personalDetails } : undefined,
          contactDetails: data.contactDetails ? { create: data.contactDetails } : undefined,
          bankDetail: data.bankDetail ? { create: data.bankDetail } : undefined,
          dependents: data.dependents ? { create: data.dependents } : undefined,
          experiences: data.experiences ? { create: data.experiences } : undefined,
          educations: data.educations ? { create: data.educations } : undefined,
          employeeBenefits: data.benefitRateIds?.length
            ? { create: data.benefitRateIds.map((benefitRateId) => ({ benefitRateId })) }
            : undefined,
        },
        include: {
          company: true,
          personalDetails: true,
          contactDetails: true,
          jobInfos: { include: { department: true, designation: true, employeeType: true } },
          bankDetail: true,
        },
      });

      await logActivity(tx, {
        employeeId: created.id,
        activityType: 'created',
        module: 'basic',
        performedByUserId,
        newValue: { employeeCode: empId(created), firstName: created.firstName, lastName: created.lastName },
      });

      // §8.2 rules 1–5 in the creating transaction; §17 dated reporting line.
      const lifecycleState = await initialiseLifecycle(
        data.companyId,
        created.id,
        creationChain({ probationMonths: data.probationPeriodMonths }),
        { trigger: 'MANUAL_CREATE', effectiveDate: data.joinDate, actor },
        tx
      );
      await recordReportingChange(
        {
          companyId: data.companyId,
          employeeId: created.id,
          primaryManagerId: data.reportingManagerId ?? null,
          secondaryManagerId: data.secondReportingManagerId ?? null,
          effectiveFrom: data.joinDate,
          changeReason: 'JOINING',
          actor,
        },
        tx
      );
      await audit(
        {
          companyId: data.companyId,
          entityType: 'Employee',
          entityId: created.id,
          entityRef: empId(created),
          action: 'CREATE',
          actor,
          after: { employeeCode: empId(created), firstName: created.firstName, lastName: created.lastName, lifecycleState },
        },
        tx
      );

      return { ...created, lifecycleState };
    });

    await emitPlatformEvent(data.companyId, 'EMPLOYEE_CREATED', {
      moduleCode: 'CORE',
      sourceEntityType: 'Employee',
      sourceEntityId: employee.id,
      subjectEmpId: employee.id,
      linkPath: `/employees/${employee.id}`,
      data: { Employee: { code: empId(employee), source: 'MANUAL' } },
    });

    return NextResponse.json(employee, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: safeErrorMessage(err, 'Failed to create employee') },
      { status: 400 }
    );
  }
}
