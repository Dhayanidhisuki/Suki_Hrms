/**
 * GET /api/ess/my-profile/more
 *   Read-only mirror of the Employee Master tabs the employee cannot edit:
 *   Basic Details + Job Profile, the HR-controlled personal flags, Salary
 *   (own revisions, CTC), Benefits, Assets, Projects, Training, KPI / KRA and
 *   the extra emergency-contact columns. Same queries as the admin routes
 *   under /api/employees/[id]/*, but the employee is always resolved from the
 *   session (resolveSelf) — an employeeId is never read from the client.
 *   Internal audit data (the Activity tab) is intentionally not returned.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveSelf } from '@/lib/essSelfEdit';
import { assignmentInclude, serializeAssignment } from '@/lib/project-assignments';

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const personSelect = { firstName: true, lastName: true, employeeCode: true, oldEmployeeCode: true } as const;

export async function GET(request: NextRequest) {
  const self = await resolveSelf(request);
  if ('error' in self) return self.error;
  const employeeId = self.employeeId;

  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    select: {
      title: true,
      employeeCode: true,
      oldEmployeeCode: true,
      officeEmail: true,
      status: true,
      company: { select: { name: true } },
      reportingManager: { select: personSelect },
      secondReportingManager: { select: personSelect },
      personalDetails: {
        select: {
          issuedMobileNumber: true,
          mobileDeductionApplicable: true,
          canteenAllowanceApplicable: true,
          loanInstalmentMonth: true,
          ndaDocument: true,
          fitnessCertificate: true,
        },
      },
      emergencyContacts: { orderBy: { id: 'asc' } },
      jobInfos: {
        where: { effectiveTo: null },
        take: 1,
        include: {
          department: { select: { name: true } },
          subDepartment: { select: { name: true } },
          designation: { select: { name: true } },
          employeeType: { select: { name: true } },
          category: { select: { name: true } },
          grade: { select: { name: true } },
          level: { select: { name: true } },
          unit: { select: { name: true } },
          shiftMaster: { select: { name: true, startTime: true, endTime: true } },
          shiftRotationPlan: { select: { name: true } },
        },
      },
    },
  });
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

  const job = employee.jobInfos[0] ?? null;

  // Masters > Payroll Display Config > "Show Salary Details in Employee Self Service".
  // Off (the default) → no salary figures are sent at all (not just hidden on screen).
  const display = await prisma.payrollDisplayConfig.findUnique({ where: { companyId: self.companyId }, select: { showSalaryInEss: true } });
  const salaryVisible = display?.showSalaryInEss ?? false;

  const [revisions, ctcRows, benefits, assets, projects, training, goalSets] = await Promise.all([
    prisma.employeeSalaryRevision.findMany({
      where: { employeeId },
      include: { components: { include: { salaryComponent: { select: { name: true, code: true, type: true, grossTier: true } } } } },
      orderBy: { effectiveFrom: 'desc' },
    }),
    prisma.employeeCtc.findMany({ where: { employeeId }, orderBy: { effectiveFrom: 'desc' } }),
    prisma.employeeBenefit.findMany({
      where: { employeeId, isActive: true },
      include: { benefitRate: { select: { id: true, code: true, name: true, amount: true, employeeType: { select: { name: true } } } } },
    }),
    prisma.employeeAssetAllocation.findMany({
      where: { employeeId },
      include: { assetMaster: { select: { name: true } } },
      orderBy: { allocatedDate: 'desc' },
    }),
    prisma.projectAssignment.findMany({
      where: { employeeId },
      include: assignmentInclude,
      orderBy: [{ effectiveFrom: 'desc' }, { id: 'desc' }],
    }),
    prisma.trainingHistory.findMany({
      where: { companyId: self.companyId, employeeId, deletedAt: null },
      orderBy: { scheduledDate: 'desc' },
    }),
    // Draft sets are the manager's unpublished work, not yet assigned to the employee.
    prisma.employeeGoalSet.findMany({
      where: { companyId: self.companyId, employeeId, status: { not: 'DRAFT' } },
      include: {
        cycle: { select: { code: true, name: true } },
        kras: {
          include: {
            kra: { select: { code: true, name: true, category: true } },
            kpis: { include: { kpi: { select: { code: true, name: true } } }, orderBy: { id: 'asc' } },
          },
          orderBy: { id: 'asc' },
        },
      },
      orderBy: { updatedAt: 'desc' },
    }),
  ]);

  // CTC-only components hang off the current CTC revision (admin: ctc/components).
  const currentCtc = ctcRows.find((c) => !c.effectiveTo) ?? null;
  const ctcComponents = currentCtc
    ? await prisma.employeeCtcComponent.findMany({
        where: { employeeCtcId: currentCtc.id },
        include: { salaryComponent: { select: { name: true, code: true } } },
        orderBy: { id: 'asc' },
      })
    : [];

  const templateIds = [...new Set(goalSets.map((s) => s.templateId).filter((id): id is number => id != null))];
  const templates = templateIds.length
    ? await prisma.goalTemplate.findMany({ where: { id: { in: templateIds } }, select: { id: true, code: true, name: true } })
    : [];
  const templateById = new Map(templates.map((t) => [t.id, t]));

  return NextResponse.json({
    // Admin "Basic Details" fields not already on the overview + "Job Profile".
    job: {
      title: employee.title,
      officeEmail: employee.officeEmail,
      status: employee.status,
      company: employee.company?.name ?? null,
      unit: job?.unit?.name ?? null,
      department: job?.department.name ?? null,
      subDepartment: job?.subDepartment?.name ?? null,
      designation: job?.designation.name ?? null,
      employeeType: job?.employeeType.name ?? null,
      category: job?.category?.name ?? null,
      subCategory: job?.subCategory ?? null,
      grade: job?.grade?.name ?? null,
      level: job?.level?.name ?? null,
      additionalRole: job?.additionalRole ?? null,
      reportingManager: employee.reportingManager,
      secondReportingManager: employee.secondReportingManager,
      joinDate: job?.joinDate ?? null,
      probationPeriodMonths: job?.probationPeriodMonths ?? null,
      probationEndDate: job?.probationEndDate ?? null,
      confirmationDate: job?.confirmationDate ?? null,
      shiftAssignmentType: job?.shiftAssignmentType ?? 'GENERAL',
      shift: job?.shiftMaster ? `${job.shiftMaster.name} (${job.shiftMaster.startTime}–${job.shiftMaster.endTime})` : null,
      shiftRotationPlan: job?.shiftRotationPlan?.name ?? null,
      // Job Profile tab
      wageType: job?.wageType ?? null,
      paymentMode: job?.paymentMode ?? null,
      officialEmail: job?.officialEmail ?? null,
      petrolAllowance: job?.petrolAllowance ?? false,
      pfApplicable: job?.pfApplicable ?? true,
      esiApplicable: job?.esiApplicable ?? false,
      professionalTaxApplicable: job?.professionalTaxApplicable ?? false,
      bonusApplicable: job?.bonusApplicable ?? false,
      insuranceApplicable: job?.insuranceApplicable ?? false,
      insuranceAmount: num(job?.insuranceAmount),
      ltaEligible: job?.ltaEligible ?? false,
      pfRestrictionAmount: num(job?.pfRestrictionAmount),
      overtimeAllowed: job?.overtimeAllowed ?? false,
      overtimeFactor: num(job?.overtimeFactor),
      overtimeRatePerHour: num(job?.overtimeRatePerHour),
      lossOfMinutesDeductionApplicable: job?.lossOfMinutesDeductionApplicable ?? false,
      allowedLossOfMinutes: job?.allowedLossOfMinutes ?? null,
      numberOfLeavesAllowed: num(job?.numberOfLeavesAllowed),
      permissionRequestAllowed: job?.permissionRequestAllowed ?? false,
      permissionHours: num(job?.permissionHours),
      companyContact1: job?.companyContact1 ?? null,
      companyContact2: job?.companyContact2 ?? null,
      ipAddress1: job?.ipAddress1 ?? null,
      ipAddress2: job?.ipAddress2 ?? null,
    },
    // HR-controlled personal flags — display only, writes stay blocked by HR_CONTROLLED_FIELDS.
    personalHr: employee.personalDetails,
    emergencyContacts: employee.emergencyContacts.map((c) => ({
      id: c.id,
      contactName: c.contactName,
      relationship: c.relationship,
      homePhone: c.homePhone,
      alternatePhone: c.alternatePhone,
      email: c.email,
      address: c.address,
      remarks: c.remarks,
    })),
    salaryVisible,
    salary: !salaryVisible ? null : {
      revisions: revisions.map((r) => ({
        id: r.id,
        financialYear: r.financialYear,
        grossSalary: Number(r.grossSalary),
        netSalary: num(r.netSalary),
        effectiveFrom: r.effectiveFrom,
        effectiveTo: r.effectiveTo,
        components: r.components.map((c) => ({
          name: c.salaryComponent.name,
          code: c.salaryComponent.code,
          type: c.salaryComponent.type,
          amount: Number(c.amount),
        })),
      })),
      ctc: ctcRows.map((c) => ({
        id: c.id,
        effectiveFrom: c.effectiveFrom,
        effectiveTo: c.effectiveTo,
        basic: Number(c.basic),
        monthlyCtc: Number(c.monthlyCtc),
        annualCtc: Number(c.annualCtc),
      })),
      ctcComponents: ctcComponents.map((c) => ({ id: c.id, name: c.salaryComponent.name, amount: Number(c.amount) })),
    },
    benefits: benefits.map((b) => ({
      id: b.benefitRate.id,
      code: b.benefitRate.code,
      name: b.benefitRate.name,
      employeeType: b.benefitRate.employeeType?.name ?? 'All',
      amount: Number(b.benefitRate.amount),
    })),
    assets: assets.map((a) => ({
      id: a.id,
      assetTypeName: a.assetMaster.name,
      serialNumber: a.serialNumber,
      make: a.make,
      model: a.model,
      ram: a.ram,
      rom: a.rom,
      os: a.os,
      ipAddress: a.ipAddress,
      assetValue: num(a.assetValue),
      allocatedDate: a.allocatedDate,
      expectedReturnDate: a.expectedReturnDate,
      returnedDate: a.returnedDate,
      notes: a.notes,
    })),
    projects: projects.map((p) => {
      const s = serializeAssignment(p);
      return {
        id: s.id,
        projectCode: s.projectCode,
        projectName: s.projectName,
        clientName: s.clientName,
        batchName: s.batchName,
        contributionPercent: s.contributionPercent,
        effectiveFrom: s.effectiveFrom,
        effectiveTo: s.effectiveTo,
        status: s.status,
        remarks: s.remarks,
      };
    }),
    training: training.map((t) => ({
      id: t.id,
      programName: t.programName,
      scheduledDate: t.scheduledDate,
      method: t.method,
      attendanceStatus: t.attendanceStatus,
      attendancePercent: num(t.attendancePercent),
      result: t.result,
      status: t.status,
    })),
    kra: goalSets.map((s) => ({
      id: s.id,
      status: s.status,
      submittedAt: s.submittedAt,
      acceptedAt: s.acceptedAt,
      cycle: s.cycle,
      template: s.templateId ? (templateById.get(s.templateId) ?? null) : null,
      kras: s.kras.map((k) => ({
        id: k.id,
        code: k.kraCode ?? k.kra.code,
        name: k.kraName ?? k.kra.name,
        weightage: Number(k.weightage),
        kpis: k.kpis.map((p) => ({
          id: p.id,
          code: p.kpi.code,
          name: p.kpi.name,
          target: Number(p.target),
          unit: p.unit,
          weightage: Number(p.weightage),
        })),
      })),
    })),
  });
}
