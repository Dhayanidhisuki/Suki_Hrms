/**
 * What an HR letter is issued for — the request body shared by issue,
 * prepare (template fields) and preview — and the HRMS lookup that turns it
 * into LetterFields.
 */

import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { LETTER_TYPES, type LetterFields } from './generate-letter';
import { employeeLetterSources } from './employee-letter-sources';

export const letterInputSchema = z.object({
  letterType: z.enum(LETTER_TYPES),
  employeeId: z.coerce.number().int().positive().optional(),
  /** Legacy applicant register (RecruitmentApplicant). */
  applicantId: z.coerce.number().int().positive().optional(),
  /** Recruitment pipeline candidate (Candidate) — offer / appointment letters. */
  candidateId: z.coerce.number().int().positive().optional(),
  purpose: z.string().trim().max(200).optional(),
  ctcText: z.string().trim().max(120).optional(),
  previousCtcText: z.string().trim().max(120).optional(),
  incrementPercentText: z.string().trim().max(60).optional(),
  misconduct: z.string().trim().max(500).optional(),
  absencePeriod: z.string().trim().max(200).optional(),
  joinDate: z.coerce.date().optional(),
  effectiveDate: z.coerce.date().optional(),
  lastWorkingDay: z.coerce.date().optional(),
  explanationDeadline: z.coerce.date().optional(),
  previousDesignation: z.string().trim().max(100).optional(),
  previousDepartment: z.string().trim().max(100).optional(),
  transferLocation: z.string().trim().max(200).optional(),
  internshipPeriod: z.string().trim().max(100).optional(),
});
export type LetterInput = z.infer<typeof letterInputSchema>;

/** Values edited on the letter screen ({{placeholder}} templates), plus a logo for this download only. */
export const templateEditSchema = z.object({
  values: z.record(z.string(), z.string().max(2000)).optional(),
  logoDataUrl: z.string().max(3_000_000).nullable().optional(),
});

/** Look up the employee / applicant and build the letter's fields. */
export async function buildLetterFields(
  companyId: number,
  input: LetterInput
): Promise<{ ok: true; fields: LetterFields } | { ok: false; status: number; error: string }> {
  const company = await prisma.company.findFirst({ where: { id: companyId }, select: { name: true } });
  if (!company) return { ok: false, status: 404, error: 'Company not found' };

  let personName = '';
  let employeeCode: string | undefined;
  let designation: string | undefined;
  let department: string | undefined;
  let reportingManager: string | undefined;
  let joinDate = input.joinDate;
  let sourceValues: Record<string, string> | undefined;

  if (input.employeeId) {
    const emp = await prisma.employee.findFirst({
      where: { id: input.employeeId, companyId, deletedAt: null },
      include: {
        jobInfos: {
          where: { effectiveTo: null },
          take: 1,
          include: { designation: true, department: true },
        },
        reportingManager: { select: { firstName: true, lastName: true } },
      },
    });
    if (!emp) return { ok: false, status: 404, error: 'Employee not found' };
    personName = `${emp.firstName} ${emp.lastName}`.trim();
    employeeCode = emp.oldEmployeeCode ?? undefined;
    designation = emp.jobInfos[0]?.designation?.name;
    department = emp.jobInfos[0]?.department?.name;
    if (emp.reportingManager) reportingManager = `${emp.reportingManager.firstName} ${emp.reportingManager.lastName ?? ''}`.trim();
    joinDate = joinDate ?? emp.jobInfos[0]?.joinDate ?? undefined;
    sourceValues = await employeeLetterSources(emp.id, { joinDate, asOf: input.effectiveDate });
  } else if (input.applicantId) {
    const app = await prisma.recruitmentApplicant.findFirst({ where: { id: input.applicantId, companyId } });
    if (!app) return { ok: false, status: 404, error: 'Applicant not found' };
    personName = `${app.firstName} ${app.lastName}`.trim();
    joinDate = joinDate ?? app.joiningDate ?? app.availableJoinDate ?? undefined;
  } else if (input.candidateId) {
    // Pipeline candidates are not company-scoped in the schema; the caller's
    // company is the issuing company (letterhead, numbering, document store).
    const cand = await prisma.candidate.findFirst({
      where: { id: input.candidateId, deletedAt: null },
      include: { department: { select: { name: true } }, designation: { select: { name: true } } },
    });
    if (!cand) return { ok: false, status: 404, error: 'Candidate not found' };
    personName = `${cand.title ? `${cand.title} ` : ''}${cand.firstName} ${cand.lastName}`.trim();
    employeeCode = cand.applicationNo;
    designation = cand.designation?.name ?? undefined;
    department = cand.department?.name ?? undefined;
    // No postal address is captured for a candidate — the letter's address block gets
    // their current location and contact details instead of printing blank.
    sourceValues = {
      'person.addressLine1': cand.currentLocation ?? '',
      'person.addressLine2': [cand.mobile, cand.email].filter(Boolean).join(' | '),
      'person.phone': cand.mobile ?? '',
      'person.email': cand.email ?? '',
    };
  } else {
    return { ok: false, status: 400, error: 'employeeId, applicantId or candidateId is required' };
  }

  return {
    ok: true,
    fields: {
      companyName: company.name,
      personName,
      employeeCode,
      designation,
      department,
      joinDate,
      effectiveDate: input.effectiveDate,
      lastWorkingDay: input.lastWorkingDay,
      ctcText: input.ctcText,
      previousCtcText: input.previousCtcText,
      incrementPercentText: input.incrementPercentText,
      purpose: input.purpose,
      misconduct: input.misconduct,
      absencePeriod: input.absencePeriod,
      explanationDeadline: input.explanationDeadline,
      previousDesignation: input.previousDesignation,
      previousDepartment: input.previousDepartment,
      transferLocation: input.transferLocation,
      internshipPeriod: input.internshipPeriod,
      reportingManager,
      sourceValues,
    },
  };
}
