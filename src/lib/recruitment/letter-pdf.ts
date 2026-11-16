/**
 * Offer letter / appointment order PDFs for the recruitment pipeline.
 *
 * Both render through the HR letters engine, so the company's uploaded
 * Document Template (Admin → Document Templates, codes OFFER_LETTER and
 * APPOINTMENT_LETTER) is used when one is active, and the built-in letter
 * layout otherwise. The PDF is filed in the Document Module against the
 * candidate, under the offer's own HRM/OFL (or KAPLHR/Appt) number, and the
 * recruitment row keeps a download link in `generatedPdfUrl`.
 */

import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveActor } from '@/lib/platform/workflow/http';
import { publishedLetterTemplate } from '@/lib/doc-templates/templates';
import { issueHrLetter, type LetterFields, type LetterType } from '@/lib/letters/generate-letter';
import { buildLetterFields } from '@/lib/letters/letter-input';
import { activePlaceholderTemplate } from '@/lib/letters/letter-template-fill';
import { readStoredFile } from '@/lib/file-storage';
import { renderPlaceholders } from '@/lib/recruitment/mailer';
import { formatLetterDate } from '@/lib/letters/letter-template-fill';
import { candidateLetterSources, longDate } from './letter-sources';
import { LETTER_TYPE_OF, type InternshipLetterKind } from './internship-track';

export interface RenderedLetter {
  pdfUrl: string;
  platformDocumentId: number | null;
  referenceNo: string;
}

export class LetterPdfError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/** "Rs 12,00,000 / Annum" — Indian grouping, no paise. Accepts Prisma Decimal. */
export function formatCtcText(amount: { toString(): string } | number | string | null | undefined): string | undefined {
  if (amount === null || amount === undefined) return undefined;
  const n = Number(typeof amount === 'object' ? amount.toString() : amount);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return `Rs ${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(n)} / Annum`;
}

/**
 * The candidate's particulars from buildLetterFields (father's name, Aadhaar,
 * mobile, one-line address — from the joining form or candidate details) plus
 * the recruitment-letter values. A recruitment value that came out blank never
 * wipes a particular that is filled.
 */
export function withCandidateParticulars(particulars: Record<string, string> | undefined, recruitment: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = { ...(particulars ?? {}) };
  for (const [k, v] of Object.entries(recruitment)) if (v !== '' || !out[k]) out[k] = v;
  return out;
}

/** The offered annual CTC (CTC, else the proposed salary) as a number, or null. */
function annualCtcOf(offer: { ctc: { toString(): string } | null; proposedSalary: { toString(): string } | null }): number | null {
  const n = Number((offer.ctc ?? offer.proposedSalary)?.toString());
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** How long a new offer stays open. */
export function defaultOfferValidUntil(): Date {
  return new Date(Date.now() + (Number(process.env.RECRUITMENT_OFFER_VALID_DAYS) || 7) * 86_400_000);
}

export function documentDownloadUrl(platformDocumentId: number): string {
  return `/api/platform/document/${platformDocumentId}/download`;
}

async function scope(request: NextRequest) {
  const s = getCompanyId(request);
  if ('error' in s) throw new LetterPdfError('No company in session — sign in again to generate letters', 401);
  const actor = await resolveActor(request);
  return { companyId: s.companyId, actor };
}

/**
 * The uploaded template row can outlive its file (database shared across
 * machines, uploads folder not synced). Say so plainly rather than failing
 * deep inside the renderer with "File not found".
 */
const NAME_SOURCES = new Set(['person.name', 'person.titledName', 'person.titledNameUpper']);

async function assertTemplateFileAvailable(companyId: number, letterType: LetterType) {
  // A published Document Template prints the letter; an old upload is not used.
  if (await publishedLetterTemplate(companyId, letterType)) return;
  const template = await activePlaceholderTemplate(companyId, letterType);
  if (!template) return; // built-in layout, nothing to check
  const label = letterType.replace('_', ' ').toLowerCase();
  try {
    await readStoredFile(template.row.filePath);
  } catch {
    throw new LetterPdfError(
      `The ${label} template is registered but its PDF file is missing on this server (uploads/${template.row.filePath}). Re-upload it under Masters → Communication → Document Templates, or deactivate it to use the built-in layout.`,
      409,
    );
  }
  // A sample letter uploaded as the template keeps its sample candidate's name
  // unless that text is marked as a field — every candidate would get the
  // sample person's letter. Refuse rather than issue a wrong letter.
  if (!template.fields.some((f) => NAME_SOURCES.has(f.source))) {
    throw new LetterPdfError(
      `The active ${label} template ("${template.row.fileName}") has no field for the candidate's name, so every letter would print the sample name from the PDF. In Admin → Document Templates, open this template's fields and mark the sample name (and the other candidate details) — or upload a template that uses {{CandidateName}}.`,
      409,
    );
  }
}

/** The offer's CTC as the Salary sources (annual and ÷12) — a candidate has no Salary Details yet. */
function offerCtcSources(amount: { toString(): string } | number | null | undefined): Record<string, string> {
  const n = amount == null ? NaN : Number(typeof amount === 'object' ? amount.toString() : amount);
  if (!Number.isFinite(n) || n <= 0) return {};
  const money = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 0 });
  return { 'salary.annualCtc': money(n), 'salary.monthlyCtc': money(Math.round(n / 12)), 'salary.currency': 'Rs. ' };
}

/** The offer's own terms as letter fields — manager, unit (or an older offer's site), probation, employment type, validity. */
async function offerTerms(offer: {
  employmentType: string | null;
  probationMonths: number;
  reportingManagerId: number | null;
  locationId: number | null;
  unitId: number | null;
  validUntil: Date | null;
}): Promise<Pick<LetterFields, 'employmentType' | 'probationMonths' | 'reportingManager' | 'workLocation' | 'offerValidUntil'>> {
  const [manager, site, unit] = await Promise.all([
    offer.reportingManagerId ? prisma.employee.findUnique({ where: { id: offer.reportingManagerId }, select: { firstName: true, lastName: true } }) : null,
    offer.locationId ? prisma.site.findUnique({ where: { id: offer.locationId }, select: { name: true, city: true } }) : null,
    offer.unitId ? prisma.unit.findUnique({ where: { id: offer.unitId }, select: { name: true } }) : null,
  ]);
  return {
    employmentType: offer.employmentType ?? undefined,
    probationMonths: offer.probationMonths,
    reportingManager: manager ? `${manager.firstName} ${manager.lastName}`.trim() : undefined,
    workLocation: unit?.name ?? (site ? [site.name, site.city].filter(Boolean).join(', ') : undefined),
    offerValidUntil: offer.validUntil ?? undefined,
  };
}

/** Render (or re-render) the PDF for an offer letter row and store its link. */
export async function renderOfferLetterPdf(offerId: number, request: NextRequest): Promise<RenderedLetter> {
  let offer = await prisma.offerLetter.findUnique({ where: { id: offerId } });
  if (!offer) throw new LetterPdfError('Offer letter not found', 404);
  if (offer.status === 'Draft' || offer.status === 'Pending Offer') {
    throw new LetterPdfError('Generate the offer first — a proposal has no letter yet', 409);
  }
  // The letter prints its validity date, so the period has to be set before it is made.
  if (!offer.validUntil) {
    offer = await prisma.offerLetter.update({ where: { id: offerId }, data: { validUntil: defaultOfferValidUntil() } });
  }

  const { companyId, actor } = await scope(request);
  await assertTemplateFileAvailable(companyId, 'OFFER_LETTER');
  const built = await buildLetterFields(companyId, {
    letterType: 'OFFER_LETTER',
    candidateId: offer.candidateId,
    ctcText: formatCtcText(offer.ctc ?? offer.proposedSalary),
    joinDate: offer.joiningDate ?? undefined,
  });
  if (!built.ok) throw new LetterPdfError(built.error, built.status);

  const terms = await offerTerms(offer);
  const issued = await issueHrLetter({
    companyId,
    letterType: 'OFFER_LETTER',
    candidateId: offer.candidateId,
    referenceNo: offer.offerNo,
    fields: {
      ...built.fields,
      // The offer's own joining date anchors the letter date / year.
      effectiveDate: offer.joiningDate ?? undefined,
      ...terms,
      purpose: offer.employmentType ? `${offer.employmentType} employment` : undefined,
      sourceValues: {
        ...withCandidateParticulars(built.fields.sourceValues, await candidateLetterSources({
          companyId,
          candidateId: offer.candidateId,
          joinDate: offer.joiningDate,
          offer: { annualCtc: annualCtcOf(offer), reportingManager: terms.reportingManager, probationMonths: offer.probationMonths },
        })),
        ...offerCtcSources(offer.ctc ?? offer.proposedSalary),
      },
    },
    actor,
  });

  if (!issued.platformDocumentId) {
    throw new LetterPdfError('The PDF was rendered but could not be filed in the Document Module', 500);
  }
  const pdfUrl = documentDownloadUrl(issued.platformDocumentId);
  await prisma.offerLetter.update({ where: { id: offerId }, data: { generatedPdfUrl: pdfUrl } });
  return { pdfUrl, platformDocumentId: issued.platformDocumentId, referenceNo: issued.referenceNo };
}

/**
 * The order's Appointment Template (Masters → Appointment Templates) body with
 * its {Placeholders} filled, or undefined → the built-in appointment text.
 * Accepts {Name} and {{Name}}; unknown placeholders print empty.
 */
async function appointmentTemplateBody(
  templateId: number | null,
  vars: { apptNo: string; offerNo?: string | null; fields: LetterFields },
): Promise<string | undefined> {
  if (!templateId) return undefined;
  const tpl = await prisma.appointmentTemplate.findFirst({ where: { id: templateId, deletedAt: null }, select: { body: true } });
  if (!tpl?.body?.trim()) return undefined;
  const f = vars.fields;
  const date = (d: Date | null | undefined) => (d ? formatLetterDate(d) : '');
  return renderPlaceholders(tpl.body, {
    CandidateName: f.personName ?? '',
    CompanyName: f.companyName ?? '',
    Designation: f.designation ?? '',
    Department: f.department ?? '',
    JoiningDate: date(f.joinDate ?? f.effectiveDate),
    CTC: f.ctcText ?? '',
    EmploymentType: f.employmentType ?? '',
    ProbationMonths: f.probationMonths == null ? '' : String(f.probationMonths),
    ReportingManager: f.reportingManager ?? '',
    WorkLocation: f.workLocation ?? '',
    OfferNo: vars.offerNo ?? '',
    AppointmentNo: vars.apptNo,
    Date: formatLetterDate(new Date()),
  });
}

/**
 * Issue an intern's acceptance letter or completion certificate from the
 * internship record (Admin → Document Templates INTERNSHIP_ACCEPTANCE /
 * INTERNSHIP_COMPLETION, else the built-in layout), filed against the candidate.
 */
export async function renderInternshipLetterPdf(
  internshipId: number,
  kind: InternshipLetterKind,
  request: NextRequest,
): Promise<RenderedLetter & { pdf: Uint8Array; candidateId: number }> {
  const internship = await prisma.internship.findUnique({
    where: { id: internshipId },
    include: { department: { select: { name: true } }, mentor: { select: { firstName: true, lastName: true } } },
  });
  if (!internship) throw new LetterPdfError('Internship not found', 404);
  const letterType = LETTER_TYPE_OF[kind];
  const { companyId, actor } = await scope(request);
  await assertTemplateFileAvailable(companyId, letterType);
  const period = `${longDate(internship.trainingStart)} to ${longDate(internship.trainingEnd)}`;
  const built = await buildLetterFields(companyId, {
    letterType,
    candidateId: internship.candidateId,
    joinDate: internship.trainingStart,
    effectiveDate: kind === 'completion' ? internship.trainingEnd : internship.trainingStart,
    internshipPeriod: period,
  });
  if (!built.ok) throw new LetterPdfError(built.error, built.status);

  const issued = await issueHrLetter({
    companyId,
    letterType,
    candidateId: internship.candidateId,
    ownerEntityType: 'CANDIDATE',
    fields: {
      ...built.fields,
      department: internship.department?.name ?? built.fields.department,
      reportingManager: internship.mentor ? `${internship.mentor.firstName} ${internship.mentor.lastName}`.trim() : undefined,
      purpose: `Internship ${internship.internId}`,
      sourceValues: withCandidateParticulars(built.fields.sourceValues, await candidateLetterSources({
        companyId,
        candidateId: internship.candidateId,
        internship: {
          college: internship.college,
          regNo: internship.regNo,
          course: internship.course,
          trainingStart: internship.trainingStart,
          trainingEnd: internship.trainingEnd,
        },
      })),
    },
    actor,
  });
  if (!issued.platformDocumentId) {
    throw new LetterPdfError('The PDF was rendered but could not be filed in the Document Module', 500);
  }
  return {
    pdfUrl: documentDownloadUrl(issued.platformDocumentId),
    platformDocumentId: issued.platformDocumentId,
    referenceNo: issued.referenceNo,
    pdf: issued.pdf,
    candidateId: internship.candidateId,
  };
}

/** Render (or re-render) the PDF for an appointment order row and store its link. */
export async function renderAppointmentOrderPdf(apptId: number, request: NextRequest): Promise<RenderedLetter> {
  const appt = await prisma.appointmentOrder.findUnique({
    where: { id: apptId },
    include: { offerLetter: { select: { offerNo: true, ctc: true, proposedSalary: true, joiningDate: true, employmentType: true, probationMonths: true, reportingManagerId: true, locationId: true, unitId: true, validUntil: true } } },
  });
  if (!appt) throw new LetterPdfError('Appointment order not found', 404);

  const { companyId, actor } = await scope(request);
  await assertTemplateFileAvailable(companyId, 'APPOINTMENT_LETTER');
  const offer = appt.offerLetter;
  const built = await buildLetterFields(companyId, {
    letterType: 'APPOINTMENT_LETTER',
    candidateId: appt.candidateId,
    ctcText: formatCtcText(offer?.ctc ?? offer?.proposedSalary),
    effectiveDate: offer?.joiningDate ?? undefined,
    joinDate: offer?.joiningDate ?? undefined,
  });
  if (!built.ok) throw new LetterPdfError(built.error, built.status);

  const terms = offer ? await offerTerms(offer) : null;
  const fields: LetterFields = {
    ...built.fields,
    ...(terms ?? {}),
    purpose: offer?.employmentType ? `${offer.employmentType} employment` : undefined,
    sourceValues: {
      ...withCandidateParticulars(built.fields.sourceValues, await candidateLetterSources({
        companyId,
        candidateId: appt.candidateId,
        joinDate: offer?.joiningDate,
        offer: { annualCtc: offer ? annualCtcOf(offer) : null, reportingManager: terms?.reportingManager, probationMonths: offer?.probationMonths },
      })),
      ...offerCtcSources(offer?.ctc ?? offer?.proposedSalary),
    },
  };
  const issued = await issueHrLetter({
    companyId,
    letterType: 'APPOINTMENT_LETTER',
    candidateId: appt.candidateId,
    referenceNo: appt.apptNo,
    fields,
    customBody: await appointmentTemplateBody(appt.appointmentTemplateId, { apptNo: appt.apptNo, offerNo: offer?.offerNo, fields }),
    actor,
  });

  if (!issued.platformDocumentId) {
    throw new LetterPdfError('The PDF was rendered but could not be filed in the Document Module', 500);
  }
  const pdfUrl = documentDownloadUrl(issued.platformDocumentId);
  await prisma.appointmentOrder.update({ where: { id: apptId }, data: { generatedPdfUrl: pdfUrl } });
  return { pdfUrl, platformDocumentId: issued.platformDocumentId, referenceNo: issued.referenceNo };
}
