/**
 * HR letter PDF + register. Templates follow KUN Forms/*.docx field sets.
 * Bytes are indexed into PlatformDocument (same store as the Document Module).
 */

import { PDFDocument } from 'pdf-lib';
import { prisma } from '@/lib/prisma';
import type { PlatformActor } from '@/lib/platform/contracts';
import { ensureDocumentType, findStoredGeneratedPdf, indexGeneratedPdf } from '@/lib/platform/document/index-document';
import { stampDeterministicMetadata } from '@/lib/pdf-metadata';
import { loadCompanyProfile } from '@/lib/company-profile';
import {
  INK,
  M,
  PAGE,
  drawLetterhead,
  drawSignature,
  prepareChrome,
  wrapToWidth,
} from '@/lib/letter-template';
import { applyRefPrefix } from '@/lib/doc-templates/branding';
import type { MatchContext } from '@/lib/doc-templates/content';
import { publishedLetterTemplate, renderLetterFromTemplate, wordingFor, type LetterWording } from '@/lib/doc-templates/templates';
import { activePlaceholderTemplate, loadCompanyLogo, prefillValues, renderPlaceholderLetter } from './letter-template-fill';
import type { LogoInput } from '@/lib/document-placeholders';

export const LETTER_TYPES = [
  'OFFER_LETTER',
  'APPOINTMENT_LETTER',
  'WARNING_LETTER',
  'SHOW_CAUSE',
  'SERVICE_LETTER',
  'BONAFIDE',
  'COMPANY_RELIEVING',
  'CONFIRMATION',
  'PROMOTION',
  'DESIGNATION_CHANGE',
  'INTERNAL_TRANSFER',
  'INTERNSHIP_ACCEPTANCE',
  'INTERNSHIP_COMPLETION',
  'INCREMENT_LETTER',
] as const;
export type LetterType = (typeof LETTER_TYPES)[number];

export const SPECS: Record<LetterType, { title: string; prefix: string; owner: 'EMPLOYEE' | 'CANDIDATE'; category: string; businessCategory: string }> = {
  OFFER_LETTER: { title: 'OFFER LETTER', prefix: 'HRM/OFL', owner: 'CANDIDATE', category: 'EMPLOYMENT', businessCategory: 'RECRUITMENT' },
  APPOINTMENT_LETTER: { title: 'APPOINTMENT ORDER', prefix: 'KAPLHR/Appt', owner: 'CANDIDATE', category: 'EMPLOYMENT', businessCategory: 'RECRUITMENT' },
  WARNING_LETTER: { title: 'WARNING LETTER', prefix: 'KAPLHR/Warn', owner: 'EMPLOYEE', category: 'EMPLOYMENT', businessCategory: 'LETTERS_CERTIFICATES' },
  SHOW_CAUSE: { title: 'SHOW CAUSE NOTICE', prefix: 'KAPLHR/SCN', owner: 'EMPLOYEE', category: 'EMPLOYMENT', businessCategory: 'LETTERS_CERTIFICATES' },
  SERVICE_LETTER: { title: 'SERVICE CERTIFICATE', prefix: 'KAPLHR/SL', owner: 'EMPLOYEE', category: 'EMPLOYMENT', businessCategory: 'LETTERS_CERTIFICATES' },
  BONAFIDE: { title: 'BONAFIDE CERTIFICATE', prefix: 'KAPLHR/BC', owner: 'EMPLOYEE', category: 'EMPLOYMENT', businessCategory: 'LETTERS_CERTIFICATES' },
  COMPANY_RELIEVING: { title: 'RELIEVING LETTER', prefix: 'KAPLHR/RL', owner: 'EMPLOYEE', category: 'EXIT', businessCategory: 'LETTERS_CERTIFICATES' },
  CONFIRMATION: { title: 'CONFIRMATION LETTER', prefix: 'KAPLHR/Conf', owner: 'EMPLOYEE', category: 'EMPLOYMENT', businessCategory: 'LETTERS_CERTIFICATES' },
  PROMOTION: { title: 'PROMOTION LETTER', prefix: 'KAPLHR/Promo', owner: 'EMPLOYEE', category: 'EMPLOYMENT', businessCategory: 'LETTERS_CERTIFICATES' },
  DESIGNATION_CHANGE: { title: 'DESIGNATION CHANGE LETTER', prefix: 'KAPLHR/Desig', owner: 'EMPLOYEE', category: 'EMPLOYMENT', businessCategory: 'LETTERS_CERTIFICATES' },
  INTERNAL_TRANSFER: { title: 'INTERNAL JOB TRANSFER LETTER', prefix: 'KAPLHR/Trans', owner: 'EMPLOYEE', category: 'EMPLOYMENT', businessCategory: 'LETTERS_CERTIFICATES' },
  INTERNSHIP_ACCEPTANCE: { title: 'INTERNSHIP ACCEPTANCE LETTER', prefix: 'KAPLHR/IntA', owner: 'CANDIDATE', category: 'EMPLOYMENT', businessCategory: 'LETTERS_CERTIFICATES' },
  INTERNSHIP_COMPLETION: { title: 'INTERNSHIP COMPLETION CERTIFICATE', prefix: 'KAPLHR/IntC', owner: 'EMPLOYEE', category: 'EMPLOYMENT', businessCategory: 'LETTERS_CERTIFICATES' },
  INCREMENT_LETTER: { title: 'INCREMENT LETTER', prefix: 'KAPLHR/Incr', owner: 'EMPLOYEE', category: 'EMPLOYMENT', businessCategory: 'LETTERS_CERTIFICATES' },
};

function formatDate(d: Date): string {
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });
}

export type LetterFields = {
  /** The issuing company — its Document Branding prints the letterhead. */
  companyId?: number;
  companyName: string;
  /** From the Company record via loadCompanyProfile(); blank prints no address line. */
  companyAddress?: string | null;
  companyPhone?: string | null;
  companyEmail?: string | null;
  personName: string;
  employeeCode?: string;
  designation?: string;
  department?: string;
  joinDate?: Date;
  effectiveDate?: Date;
  lastWorkingDay?: Date;
  ctcText?: string;
  previousCtcText?: string;
  incrementPercentText?: string;
  purpose?: string;
  misconduct?: string;
  absencePeriod?: string;
  explanationDeadline?: Date;
  previousDesignation?: string;
  previousDepartment?: string;
  transferLocation?: string;
  internshipPeriod?: string;
  /** Offer / appointment: the recruitment offer's own terms. */
  employmentType?: string;
  probationMonths?: number;
  reportingManager?: string;
  workLocation?: string;
  offerValidUntil?: Date;
  extraLines?: string[];
  /** Who the letter is for — matched against a template's per-designation wording. */
  match?: MatchContext;
  /** Employee-master values for the person.* / salary.* template sources (employee-letter-sources.ts). */
  sourceValues?: Record<string, string>;
};

/** "six months" — the offer's own probation, not a fixed six. */
function probationLength(months: number | undefined): string {
  const n = months ?? 6;
  const words: Record<number, string> = { 1: 'one month', 2: 'two months', 3: 'three months', 4: 'four months', 5: 'five months', 6: 'six months', 9: 'nine months', 12: 'twelve months' };
  return words[n] ?? `${n} months`;
}

/**
 * Document Module type code a letter is filed under. A type serves one owner kind,
 * so a letter filed against the other kind (an intern's completion certificate
 * against the candidate) gets its own code — at most 30 characters.
 */
export function letterDocumentTypeCode(letterType: LetterType, ownerEntityType: 'CANDIDATE' | 'EMPLOYEE'): string {
  if (ownerEntityType === SPECS[letterType].owner) return letterType;
  if (letterType === 'INTERNSHIP_COMPLETION') return 'INTERN_COMPLETION_CANDIDATE';
  return `${letterType}_${ownerEntityType === 'CANDIDATE' ? 'CAND' : 'EMP'}`.slice(0, 30);
}

export async function allocateLetterRef(companyId: number, letterType: LetterType, year: number): Promise<string> {
  const spec = SPECS[letterType];
  const seq = await prisma.letterNumberSequence.upsert({
    where: { companyId_letterType_year: { companyId, letterType, year } },
    create: { companyId, letterType, year, lastNumber: 1 },
    update: { lastNumber: { increment: 1 } },
  });
  const branding = await prisma.documentBranding.findUnique({ where: { companyId }, select: { refPrefix: true } }).catch(() => null);
  return `${applyRefPrefix(spec.prefix, branding?.refPrefix)}/${year}/${String(seq.lastNumber).padStart(4, '0')}`;
}

export async function generateLetterPdf(
  title: string,
  referenceNo: string,
  fields: LetterFields,
  letterType?: LetterType,
  /** The letter's own text (e.g. an Appointment Template master body), greeting included — replaces the built-in "Dear …" + body. */
  customBody?: string,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  // Anchored to the letter's own effective/join date so re-issuing the same
  // letter reproduces identical bytes (see pdf-metadata.ts).
  stampDeterministicMetadata(doc, {
    anchor: fields.effectiveDate ?? fields.joinDate ?? null,
    title: `${title} — ${referenceNo}`,
  });
  const page = doc.addPage([PAGE.width, PAGE.height]);
  const chrome = await prepareChrome(doc, fields.companyId);
  const bodyWidth = M.right - M.left;

  let y = drawLetterhead(page, chrome, {
    companyName: fields.companyName,
    companyAddress: fields.companyAddress,
    companyPhone: fields.companyPhone,
    companyEmail: fields.companyEmail,
    title,
    referenceNo,
    date: formatDate(fields.effectiveDate ?? new Date()),
  });

  const custom = customBody?.trim() ? customBody.replace(/\r\n/g, '\n').split('\n') : null;
  if (!custom) {
    page.drawText(`Dear ${fields.personName},`, { x: M.left, y, size: 11, font: chrome.font, color: INK });
    y -= 24;
  }

  for (const line of custom ?? letterBody(title, fields, letterType)) {
    if (!line) {
      y -= 10;
      continue;
    }
    for (const wrapped of wrapToWidth(chrome.font, line, 11, bodyWidth)) {
      page.drawText(wrapped, { x: M.left, y, size: 11, font: chrome.font, color: INK });
      y -= 16;
    }
    y -= 6;
  }

  drawSignature(page, chrome, y - 24, { companyName: fields.companyName });
  return doc.save();
}

/**
 * Body text for a letter.
 *
 * Prefer `letterType`: matching on the display title is case-sensitive and
 * falls through to the relieving-letter text for anything unrecognised, so a
 * caller passing "Service Letter" instead of "SERVICE CERTIFICATE" would
 * silently issue the wrong letter. The title match is kept only as a fallback
 * for callers that have no type to hand.
 */
export function letterBody(title: string, f: LetterFields, letterType?: LetterType): string[] {
  const desig = f.designation ?? 'the stated designation';
  const dept = f.department ?? 'the stated department';
  const is = (type: LetterType, titleNeedle: string) =>
    letterType ? letterType === type : title.toUpperCase().includes(titleNeedle);

  if (is('OFFER_LETTER', 'OFFER')) {
    return [
      `We are pleased to offer you the position of ${desig} in ${dept}.`,
      f.joinDate ? `Your proposed date of joining is ${formatDate(f.joinDate)}.` : '',
      f.ctcText ? `The compensation offered is ${f.ctcText}.` : '',
      f.probationMonths === 0
        ? 'This offer is subject to document verification.'
        : `This offer is subject to document verification and a probation period of ${probationLength(f.probationMonths)}.`,
      f.reportingManager ? `You will report to ${f.reportingManager}.` : '',
      f.workLocation ? `Your place of work will be ${f.workLocation}.` : '',
      f.offerValidUntil ? `This offer is valid until ${formatDate(f.offerValidUntil)}.` : '',
      'Please sign and return a copy of this letter to confirm acceptance.',
    ];
  }
  if (is('APPOINTMENT_LETTER', 'APPOINTMENT')) {
    return [
      `You are hereby appointed as ${desig} in ${dept} with effect from ${formatDate(f.effectiveDate ?? f.joinDate ?? new Date())}.`,
      f.ctcText ? `Your compensation is ${f.ctcText}.` : '',
      f.probationMonths === 0
        ? 'Notice period is three months.'
        : `Probation is ${probationLength(f.probationMonths)} unless confirmed earlier in writing. Notice during probation is one month; after confirmation, three months.`,
      f.reportingManager ? `You will report to ${f.reportingManager}.` : '',
      f.workLocation ? `Your place of work is ${f.workLocation}.` : '',
      'All other terms are as per company standing orders and HR policy.',
    ];
  }
  if (is('WARNING_LETTER', 'WARNING')) {
    return [
      `This is a warning regarding ${f.misconduct ?? 'the misconduct recorded below'}.`,
      f.absencePeriod ? `Period / dates: ${f.absencePeriod}.` : '',
      'You are required to improve immediately. Further occurrence may lead to disciplinary action including termination.',
    ];
  }
  if (is('SHOW_CAUSE', 'SHOW CAUSE')) {
    return [
      `You are required to explain ${f.misconduct ?? 'the charge stated below'}.`,
      f.absencePeriod ? `Particulars: ${f.absencePeriod}.` : '',
      f.explanationDeadline
        ? `Submit your written explanation on or before ${formatDate(f.explanationDeadline)}, failing which action will be taken as deemed fit.`
        : 'Submit your written explanation without delay.',
    ];
  }
  if (is('SERVICE_LETTER', 'SERVICE')) {
    return [
      `This is to certify that ${f.personName}${f.employeeCode ? ` (Emp ID ${f.employeeCode})` : ''} was employed as ${desig} in ${dept}.`,
      f.joinDate ? `Date of joining: ${formatDate(f.joinDate)}.` : '',
      f.lastWorkingDay ? `Relieved on: ${formatDate(f.lastWorkingDay)}.` : 'The employee is currently in service.',
      'During the tenure, conduct was found satisfactory to the best of our knowledge.',
    ];
  }
  if (is('BONAFIDE', 'BONAFIDE')) {
    return [
      `This is to certify that ${f.personName}${f.employeeCode ? ` (Emp ID ${f.employeeCode})` : ''} is a bona fide employee of ${f.companyName}, working as ${desig} in ${dept}.`,
      f.joinDate ? `Date of joining: ${formatDate(f.joinDate)}.` : '',
      f.purpose ? `This certificate is issued for the purpose of ${f.purpose}.` : 'This certificate is issued at the employee’s request.',
    ];
  }
  if (is('CONFIRMATION', 'CONFIRMATION')) {
    return [
      `We are pleased to confirm your services with ${f.companyName} with effect from ${formatDate(f.effectiveDate ?? new Date())}.`,
      `You continue as ${desig} in ${dept}.`,
      'All other terms and conditions of your appointment remain unchanged.',
      'We look forward to your continued contribution.',
    ];
  }
  if (is('PROMOTION', 'PROMOTION')) {
    return [
      `We are pleased to inform you that you have been promoted to the position of ${desig}${f.previousDesignation ? ` from ${f.previousDesignation}` : ''} with effect from ${formatDate(f.effectiveDate ?? new Date())}.`,
      f.ctcText ? `Your revised compensation is ${f.ctcText}.` : '',
      'Your commitment and performance have earned this recognition. We are confident you will excel in your new role.',
    ];
  }
  if (is('DESIGNATION_CHANGE', 'DESIGNATION CHANGE')) {
    return [
      `This is to inform you that your designation stands changed to ${desig}${f.previousDesignation ? ` from ${f.previousDesignation}` : ''} with effect from ${formatDate(f.effectiveDate ?? new Date())}.`,
      'All other terms of employment remain unchanged.',
    ];
  }
  if (is('INTERNAL_TRANSFER', 'INTERNAL') || is('INTERNAL_TRANSFER', 'TRANSFER')) {
    return [
      `You are hereby transferred${f.transferLocation ? ` to ${f.transferLocation}` : ''}${f.previousDepartment ? ` from ${f.previousDepartment}` : ''} with effect from ${formatDate(f.effectiveDate ?? new Date())}.`,
      `You will continue as ${desig} in ${dept}.`,
      'Please report to your new reporting manager on the effective date.',
    ];
  }
  if (is('INTERNSHIP_ACCEPTANCE', 'INTERNSHIP ACCEPTANCE')) {
    return [
      `We are pleased to offer you an internship with ${f.companyName} in ${dept}.`,
      f.internshipPeriod ? `Internship period: ${f.internshipPeriod}.` : '',
      f.joinDate ? `Proposed start date: ${formatDate(f.joinDate)}.` : '',
      'This internship does not constitute an offer of employment.',
    ];
  }
  if (is('INTERNSHIP_COMPLETION', 'INTERNSHIP COMPLETION')) {
    return [
      `This is to certify that ${f.personName} has successfully completed an internship with ${f.companyName} in ${dept}.`,
      f.internshipPeriod ? `Internship period: ${f.internshipPeriod}.` : '',
      'During the internship the candidate demonstrated sincere effort and willingness to learn.',
      'We wish them success in their future endeavours.',
    ];
  }
  if (is('INCREMENT_LETTER', 'INCREMENT')) {
    return [
      `We are pleased to inform you that your salary has been revised, effective ${formatDate(f.effectiveDate ?? new Date())}.`,
      f.previousCtcText ? `Your previous compensation was ${f.previousCtcText}.` : '',
      f.ctcText ? `Your revised compensation is ${f.ctcText}.` : '',
      f.incrementPercentText ? `This reflects an increment of ${f.incrementPercentText}.` : '',
      'All other terms of your employment remain unchanged.',
      'We appreciate your contribution and look forward to your continued performance.',
    ];
  }
  return [
    `This is to confirm that ${f.personName}${f.employeeCode ? ` (Emp ID ${f.employeeCode})` : ''} has been relieved from services as ${desig}.`,
    f.lastWorkingDay ? `Last working day: ${formatDate(f.lastWorkingDay)}.` : '',
    'Full and final settlement will be processed as per company policy.',
  ];
}

export async function issueHrLetter(input: {
  companyId: number;
  letterType: LetterType;
  employeeId?: number | null;
  /** Legacy applicant register (RecruitmentApplicant) — owner of a CANDIDATE letter. */
  applicantId?: number | null;
  /** Recruitment pipeline Candidate — owner of a CANDIDATE letter (offer / appointment). */
  candidateId?: number | null;
  fields: LetterFields;
  actor: PlatformActor;
  purpose?: string | null;
  /**
   * Values edited on the letter screen. Used when the company uploaded a
   * {{placeholder}} template for this letter type; a logo here replaces the
   * company logo for this one letter.
   */
  templateEdits?: { values?: Record<string, string>; logo?: LogoInput | null; wording?: LetterWording };
  /**
   * Use this reference instead of allocating one — the recruitment offer /
   * appointment rows already carry their own HRM/OFL / KAPLHR/Appt number,
   * and the letter must print and file under the same number.
   */
  referenceNo?: string;
  /**
   * The letter text from a template master (recruitment Appointment Template),
   * placeholders already filled. Replaces the built-in body — in the built-in
   * layout and in an uploaded template's {{Letter Body}} field.
   */
  customBody?: string;
  /** File the letter against this owner instead of the letter type's usual one. */
  ownerEntityType?: 'CANDIDATE' | 'EMPLOYEE';
}): Promise<{ id: number; referenceNo: string; platformDocumentId: number | null; pdf: Uint8Array }> {
  const spec = SPECS[input.letterType];
  const year = (input.fields.effectiveDate ?? new Date()).getUTCFullYear();
  const referenceNo = input.referenceNo ?? (await allocateLetterRef(input.companyId, input.letterType, year));

  // Company identity always comes from the record being issued against, so a
  // caller cannot accidentally print another company's letterhead.
  const profile = await loadCompanyProfile(input.companyId);
  const fields: LetterFields = {
    ...input.fields,
    companyId: input.companyId,
    companyName: profile?.name ?? input.fields.companyName,
    companyAddress: profile?.address ?? input.fields.companyAddress ?? null,
    companyPhone: profile?.phone ?? null,
    companyEmail: profile?.email ?? null,
  };
  // Which layout prints the letter, in order: the company's published Document
  // Template (Masters → Communication → Document Templates), its uploaded
  // {{placeholder}} PDF, else the built-in layout.
  const editable = await publishedLetterTemplate(input.companyId, input.letterType);
  const template = editable ? null : await activePlaceholderTemplate(input.companyId, input.letterType);
  let pdf: Uint8Array;
  let valuesJson: string | null = null;
  // A published template's printed wording (one-off edits included) for the register copy.
  let templateText: string | null = null;
  if (editable) {
    const rendered = await renderLetterFromTemplate({
      companyId: input.companyId,
      docType: input.letterType,
      content: wordingFor(editable.content, fields.match ?? {}, input.templateEdits?.wording),
      letter: fields,
      referenceNo,
      mode: 'issue',
    });
    pdf = rendered.pdf;
    templateText = rendered.text;
    valuesJson = JSON.stringify({ documentTemplateId: editable.id, versionNo: editable.versionNo, variants: rendered.variants, values: rendered.values });
  } else if (template) {
    const rendered = await renderPlaceholderLetter({
      templateFilePath: template.row.filePath,
      fields: template.fields,
      prefill: await prefillValues(input.companyId, template.fields, fields, {
        referenceNo,
        body: input.customBody?.trim() ? input.customBody : letterBody(spec.title, fields, input.letterType).join('\n'),
      }),
      edited: input.templateEdits?.values ?? {},
      logo: input.templateEdits?.logo ?? (await loadCompanyLogo(input.companyId)),
      referenceNo,
    });
    pdf = rendered.pdf;
    valuesJson = JSON.stringify({ templateFileId: template.row.id, values: rendered.values });
  } else {
    pdf = await generateLetterPdf(spec.title, referenceNo, fields, input.letterType, input.customBody);
  }
  const bytes = Buffer.from(pdf);

  // An intern's completion certificate is filed against the candidate: the intern is not an employee.
  const ownerEntityType = input.ownerEntityType ?? spec.owner;
  const ownerEntityId = ownerEntityType === 'CANDIDATE' ? (input.applicantId ?? input.candidateId) : input.employeeId;
  if (!ownerEntityId) {
    throw new Error(`${input.letterType} requires a ${ownerEntityType.toLowerCase()} id`);
  }

  // A document type serves one owner kind, so a letter filed against the other kind has its own type.
  const documentTypeCode = letterDocumentTypeCode(input.letterType, ownerEntityType);
  await ensureDocumentType(input.companyId, documentTypeCode, {
    name: spec.title,
    category: spec.category,
    businessCategory: spec.businessCategory,
    uploadMode: 'HR_ONLY',
    appliesToEntity: ownerEntityType,
    documentClass: 'CONFIDENTIAL',
    verificationRequired: false,
    allowedFileTypes: 'pdf',
    maxFileSizeMb: 10,
  });

  const indexed = await indexGeneratedPdf({
    companyId: input.companyId,
    documentTypeCode,
    ownerEntityType,
    ownerEntityId,
    fileName: `${input.letterType}-${referenceNo.replace(/\//g, '-')}.pdf`,
    bytes,
    actor: { ...input.actor, source: 'system' },
  });
  // indexGeneratedPdf skips a file whose bytes are already stored. The letter
  // is still issued, so point it at that document — otherwise the register row
  // has no file to download and nothing new shows in the employee's ESS.
  const stored =
    indexed ??
    (await findStoredGeneratedPdf({ companyId: input.companyId, documentTypeCode, ownerEntityType, ownerEntityId, bytes }));
  const platformDocumentId = indexed?.id ?? stored?.id ?? null;

  // A caller-supplied reference re-issues the same letter (regenerate after a
  // template change); the register keeps one row per reference.
  if (input.referenceNo) {
    await prisma.generatedHrLetter.deleteMany({ where: { companyId: input.companyId, referenceNo } });
  }

  const row = await prisma.generatedHrLetter.create({
    data: {
      companyId: input.companyId,
      letterType: input.letterType,
      referenceNo,
      employeeId: input.employeeId ?? null,
      applicantId: input.applicantId ?? null,
      issuedDate: input.fields.effectiveDate ?? new Date(),
      purpose: input.purpose ?? input.fields.purpose ?? null,
      // Same type-keyed dispatch as the PDF, so the register snapshot can
      // never describe a different letter from the one that was issued.
      // A published Document Template's letter records the wording it actually printed.
      bodySnapshot: templateText || letterBody(spec.title, fields, input.letterType).filter(Boolean).join('\n'),
      platformDocumentId,
      issuedByUserId: input.actor.userId,
      valuesJson,
    },
  });

  return { id: row.id, referenceNo, platformDocumentId, pdf };
}
