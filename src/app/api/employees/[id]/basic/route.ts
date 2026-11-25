/**
 * GET /api/employees/[id]/basic   — Basic Details tab (Employee identity/
 *                                    classification + current JobInfo)
 * PUT /api/employees/[id]/basic   — atomic save, logs an EmployeeActivity entry
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { empIdTakenMessage } from '@/lib/employee/empIdPolicy';
import { checkEmployeePermission } from '@/lib/rbac-employee';
import { basicDetailsSchema } from '@/lib/validations/employee';
import { logActivity } from '@/lib/activity-log';
import { calculateProbationEndDate } from '@/lib/employee-form-fields';
import { recordReportingChange } from '@/lib/employee/resolveJob';
import { safeErrorMessage } from '@/lib/safeError';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;

  const { id } = await params;
  const employeeId = parseInt(id);

  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    include: {
      jobInfos: { where: { effectiveTo: null }, take: 1 },
      // Official (company-issued) mobile is stored on PersonalDetails but edited on the Basic tab.
      personalDetails: { select: { issuedMobileNumber: true } },
    },
  });

  if (!employee) {
    return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
  }

  const currentJob = employee.jobInfos[0] ?? null;

  return NextResponse.json({
    companyId: employee.companyId,
    title: employee.title,
    firstName: employee.firstName,
    middleName: employee.middleName,
    lastName: employee.lastName,
    fatherName: employee.fatherName,
    employeeCode: employee.employeeCode,
    oldEmployeeCode: employee.oldEmployeeCode,
    officeEmail: employee.officeEmail,
    issuedMobileNumber: employee.personalDetails?.issuedMobileNumber ?? null,
    status: employee.status,
    reportingManagerId: employee.reportingManagerId,
    secondReportingManagerId: employee.secondReportingManagerId,
    profilePhotoPath: employee.profilePhotoPath,
    signaturePath: employee.signaturePath,
    departmentId: currentJob?.departmentId ?? null,
    subDepartmentId: currentJob?.subDepartmentId ?? null,
    designationId: currentJob?.designationId ?? null,
    employeeTypeId: currentJob?.employeeTypeId ?? null,
    categoryId: currentJob?.categoryId ?? null,
    subCategory: currentJob?.subCategory ?? null,
    gradeId: currentJob?.gradeId ?? null,
    levelId: currentJob?.levelId ?? null,
    unitId: currentJob?.unitId ?? null,
    productionLine: currentJob?.productionLine ?? null,
    additionalRole: currentJob?.additionalRole ?? null,
    teamGroup: currentJob?.teamGroup ?? null,
    joinDate: currentJob?.joinDate ?? null,
    probationPeriodMonths: currentJob?.probationPeriodMonths ?? null,
    probationEndDate: currentJob?.probationEndDate ?? null,
    confirmationDate: currentJob?.confirmationDate ?? null,
    shiftMasterId: currentJob?.shiftMasterId ?? null,
    shiftAssignmentType: currentJob?.shiftAssignmentType ?? 'GENERAL',
    shiftRotationPlanId: currentJob?.shiftRotationPlanId ?? null,
  });
}

async function wouldCreateCycle(employeeId: number, candidateManagerId: number): Promise<boolean> {
  if (candidateManagerId === employeeId) return true;
  let currentId: number | null = candidateManagerId;
  for (let depth = 0; depth < 50 && currentId !== null; depth++) {
    const manager: { reportingManagerId: number | null } | null = await prisma.employee.findUnique({
      where: { id: currentId },
      select: { reportingManagerId: true },
    });
    if (!manager) break;
    if (manager.reportingManagerId === employeeId) return true;
    currentId = manager.reportingManagerId;
  }
  return false;
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;

  const { id } = await params;
  const employeeId = parseInt(id);
  const performedByUserId = Number(request.headers.get('x-user-id')) || null;

  const body = await request.json();
  const parsed = basicDetailsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  const data = parsed.data;

  const existingEmployee = await prisma.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    include: { jobInfos: { where: { effectiveTo: null }, take: 1 } },
  });
  if (!existingEmployee) {
    return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
  }

  if (data.reportingManagerId) {
    if (await wouldCreateCycle(employeeId, data.reportingManagerId)) {
      return NextResponse.json(
        { error: 'Reporting manager cannot be the employee themselves or create a reporting cycle' },
        { status: 400 }
      );
    }
  }

  if (data.secondReportingManagerId) {
    if (data.secondReportingManagerId === employeeId) {
      return NextResponse.json(
        { error: 'Second reporting manager cannot be the employee themselves' },
        { status: 400 }
      );
    }
    if (await wouldCreateCycle(employeeId, data.secondReportingManagerId)) {
      return NextResponse.json(
        { error: 'Second reporting manager cannot create a reporting cycle' },
        { status: 400 }
      );
    }
  }

  if (data.employeeCode) {
    const codeConflict = await prisma.employee.findFirst({
      where: { companyId: data.companyId, employeeCode: data.employeeCode, NOT: { id: employeeId } },
    });
    if (codeConflict) {
      return NextResponse.json({ error: 'Employee code already exists in this company' }, { status: 409 });
    }
  }
  const currentEmpId = (await prisma.employee.findUnique({ where: { id: employeeId }, select: { oldEmployeeCode: true } }))?.oldEmployeeCode?.trim() || null;
  if (data.oldEmployeeCode && data.oldEmployeeCode.toUpperCase() !== currentEmpId?.toUpperCase()) {
    const taken = await empIdTakenMessage(data.companyId, data.oldEmployeeCode, employeeId);
    if (taken) return NextResponse.json({ error: taken }, { status: 409 });
  }

  try {
    const updated = await prisma.$transaction(async (tx) => {
      const employee = await tx.employee.update({
        where: { id: employeeId },
        data: {
          companyId: data.companyId,
          title: data.title,
          firstName: data.firstName,
          middleName: data.middleName ?? null,
          lastName: data.lastName,
          fatherName: data.fatherName ?? null,
          employeeCode: data.employeeCode,
          oldEmployeeCode: data.oldEmployeeCode,
          officeEmail: data.officeEmail,
          status: data.status,
          reportingManagerId: data.reportingManagerId,
          secondReportingManagerId: data.secondReportingManagerId,
          profilePhotoPath: data.profilePhotoPath,
          signaturePath: data.signaturePath,
        },
      });

      // Official mobile lives on PersonalDetails. Absent from the body → left alone.
      if (data.issuedMobileNumber !== undefined) {
        const issuedMobileNumber = data.issuedMobileNumber?.trim() || null;
        await tx.personalDetails.upsert({
          where: { employeeId },
          update: { issuedMobileNumber },
          create: { employeeId, issuedMobileNumber },
        });
      }

      const jobInfoData = {
        departmentId: data.departmentId,
        subDepartmentId: data.subDepartmentId,
        designationId: data.designationId,
        employeeTypeId: data.employeeTypeId,
        categoryId: data.categoryId,
        subCategory: data.subCategory,
        gradeId: data.gradeId,
        levelId: data.levelId,
        unitId: data.unitId,
        productionLine: data.productionLine,
        additionalRole: data.additionalRole,
        teamGroup: data.teamGroup,
        joinDate: data.joinDate,
        probationPeriodMonths: data.probationPeriodMonths,
        probationEndDate: calculateProbationEndDate(data.joinDate, data.probationPeriodMonths),
        // confirmationDate is intentionally NOT set here — only the
        // Confirmation approval workflow may set it.
        shiftMasterId: data.shiftMasterId,
        shiftAssignmentType: data.shiftAssignmentType,
        shiftRotationPlanId: data.shiftAssignmentType === 'ROTATIONAL' ? data.shiftRotationPlanId : null,
      };

      const currentJob = existingEmployee.jobInfos[0];
      if (currentJob) {
        await tx.jobInfo.update({ where: { id: currentJob.id }, data: jobInfoData });
      } else {
        await tx.jobInfo.create({
          data: { employeeId, effectiveFrom: data.joinDate, ...jobInfoData },
        });
      }

      await logActivity(tx, {
        employeeId,
        activityType: 'basic_details_updated',
        module: 'basic',
        performedByUserId,
        oldValue: {
          firstName: existingEmployee.firstName,
          lastName: existingEmployee.lastName,
          status: existingEmployee.status,
        },
        newValue: { firstName: data.firstName, lastName: data.lastName, status: data.status },
      });

      // BRD 01 §17: every reporting change also writes the dated history row.
      // A field ABSENT from the body means "leave it alone" — coercing it to
      // null here would record a phantom "manager removed" history row on
      // every save whose payload didn't carry the field (the form only sends
      // what GET returned; see the reporting-history overwrite bug).
      const newPrimary = data.reportingManagerId !== undefined
        ? data.reportingManagerId
        : existingEmployee.reportingManagerId;
      const newSecondary = data.secondReportingManagerId !== undefined
        ? data.secondReportingManagerId
        : existingEmployee.secondReportingManagerId;
      if (newPrimary !== existingEmployee.reportingManagerId || newSecondary !== existingEmployee.secondReportingManagerId) {
        await recordReportingChange(
          {
            companyId: employee.companyId,
            employeeId,
            primaryManagerId: newPrimary,
            secondaryManagerId: newSecondary,
            effectiveFrom: new Date(),
            changeReason: 'REPORTING_CHANGE',
            actor: { userId: performedByUserId },
          },
          tx
        );
      }

      return employee;
    });

    return NextResponse.json(updated);
  } catch (err) {
    return NextResponse.json(
      { error: safeErrorMessage(err, 'Failed to update basic details') },
      { status: 400 }
    );
  }
}
