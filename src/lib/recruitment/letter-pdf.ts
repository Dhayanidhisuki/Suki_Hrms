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
import { issueHrLetter, type LetterFields, type LetterType } from '@/lib/letters/generate-letter';
import { buildLetterFields } from '@/lib/letters/letter-input';
import { activePlaceholderTemplate } from '@/lib/letters/letter-template-fill';
import { readStoredFile } from '@/lib/file-storage';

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
async function assertTemplateFileAvailable(companyId: number, letterType: LetterType) {
  const template = await activePlaceholderTemplate(companyId, letterType);
  if (!template) return; // built-in layout, nothing to check
  try {
    await readStoredFile(template.row.filePath);
  } catch {
    throw new LetterPdfError(
      `The ${letterType.replace('_', ' ').toLowerCase()} template is registered but its PDF file is missing on this server (uploads/${template.row.filePath}). Re-upload it under Admin → Document Templates, or deactivate it to use the built-in layout.`,
      409,
    );
  }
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

  const issued = await issueHrLetter({
    companyId,
    letterType: 'OFFER_LETTER',
    candidateId: offer.candidateId,
    referenceNo: offer.offerNo,
    fields: {
      ...built.fields,
      // The offer's own joining date anchors the letter date / year.
      effectiveDate: offer.joiningDate ?? undefined,
      ...(await offerTerms(offer)),
      purpose: offer.employmentType ? `${offer.employmentType} employment` : undefined,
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

/** Render (or re-render) the PDF for an appointment order row and store its link. */
export async function renderAppointmentOrderPdf(apptId: number, request: NextRequest): Promise<RenderedLetter> {
  const appt = await prisma.appointmentOrder.findUnique({
    where: { id: apptId },
    include: { offerLetter: { select: { ctc: true, proposedSalary: true, joiningDate: true, employmentType: true, probationMonths: true, reportingManagerId: true, locationId: true, unitId: true, validUntil: true } } },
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

  const issued = await issueHrLetter({
    companyId,
    letterType: 'APPOINTMENT_LETTER',
    candidateId: appt.candidateId,
    referenceNo: appt.apptNo,
    fields: {
      ...built.fields,
      ...(offer ? await offerTerms(offer) : {}),
      purpose: offer?.employmentType ? `${offer.employmentType} employment` : undefined,
    },
    actor,
  });

  if (!issued.platformDocumentId) {
    throw new LetterPdfError('The PDF was rendered but could not be filed in the Document Module', 500);
  }
  const pdfUrl = documentDownloadUrl(issued.platformDocumentId);
  await prisma.appointmentOrder.update({ where: { id: apptId }, data: { generatedPdfUrl: pdfUrl } });
  return { pdfUrl, platformDocumentId: issued.platformDocumentId, referenceNo: issued.referenceNo };
}
