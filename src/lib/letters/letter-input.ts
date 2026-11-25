/**
 * What an HR letter is issued for — the request body shared by issue,
 * prepare (template fields) and preview — and the HRMS lookup that turns it
 * into LetterFields.
 */

import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { LETTER_TYPES, type LetterFields } from './generate-letter';
import { employeeLetterSources, formatAadhaar, oneLineAddress } from './employee-letter-sources';
import type { MatchContext } from '@/lib/doc-templates/content';
import { empId } from '@/lib/employeeId';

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
  /** This letter's own wording (published Document Template), by section — not saved to the template. */
  wording: z
    .object({
      greeting: z.string().max(200).optional(),
      sections: z.array(z.object({ id: z.string().max(40), body: z.string().max(20_000) })).max(40),
    })
    .optional(),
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
  // Who the letter is for, for the template's per-designation wording.
  let match: MatchContext = {};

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
    // The code people know them by: the old (legacy) code when set, else the system code.
    employeeCode = empId(emp);
    const job = emp.jobInfos[0];
    match = job
      ? { designationId: job.designationId, gradeId: job.gradeId, departmentId: job.departmentId, employeeTypeId: job.employeeTypeId, unitId: job.unitId }
      : {};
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
    // Older candidates carry no company; one that does must be the issuing company's.
    const cand = await prisma.candidate.findFirst({
      where: { id: input.candidateId, deletedAt: null, OR: [{ companyId }, { companyId: null }] },
      include: {
        department: { select: { name: true } },
        designation: { select: { name: true } },
        detail: { select: { communicationAddress: true, permanentAddress: true } },
        joiningForm: { select: { fatherName: true, communicationAddress: true, permanentAddress: true, mobile: true } },
      },
    });
    if (!cand) return { ok: false, status: 404, error: 'Candidate not found' };
    personName = `${cand.title ? `${cand.title} ` : ''}${cand.firstName} ${cand.lastName}`.trim();
    employeeCode = cand.applicationNo;
    const offer = await prisma.offerLetter.findFirst({
      where: { candidateId: cand.id },
      orderBy: { id: 'desc' },
      select: { employmentType: true, unitId: true },
    });
    match = { designationId: cand.designationId, departmentId: cand.departmentId, employmentType: offer?.employmentType ?? null, unitId: offer?.unitId ?? null };
    designation = cand.designation?.name ?? undefined;
    department = cand.department?.name ?? undefined;
    // Template values (address, Aadhaar, father's name) from the candidate's
    // details and joining form, so an uploaded offer / appointment template
    // prints the candidate's own particulars. No PAN is held for candidates.
    const jf = cand.joiningForm;
    const address =
      jf?.communicationAddress || cand.detail?.communicationAddress || jf?.permanentAddress || cand.detail?.permanentAddress || '';
    const addressLines = address.split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean);
    sourceValues = {
      'person.fatherName': jf?.fatherName ?? '',
      'person.aadhaar': formatAadhaar(cand.aadhaar),
      'person.phone': jf?.mobile || cand.mobile || '',
      'person.email': cand.email ?? '',
      'person.address': oneLineAddress([address]),
      'person.addressLine1': addressLines[0] ?? '',
      // No address on file yet (before the joining form): contact details instead of a blank block.
      'person.addressLine2': addressLines.length ? addressLines.slice(1).join(', ') : [cand.mobile, cand.email].filter(Boolean).join(' | '),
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
      match,
    },
  };
}
