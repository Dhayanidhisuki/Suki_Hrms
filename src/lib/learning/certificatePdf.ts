/**
 * The printable training certificate, for online courses and classroom sessions
 * alike. Masters → Learning → Certificates chooses the template: a built-in A4
 * landscape design (classic or modern, with the company's own wording) or the
 * company's uploaded PDF with {{placeholders}}. Company logo, name, accent
 * colour and seal come from Document Branding; the signatory and signature from
 * the certificate setup, else from branding.
 *
 * Masters → Document Templates → Training Certificate, once a design is
 * active, prints every certificate whose course / program has no template of
 * its own (useDocumentTemplate) — the version active on the issue date, so a
 * re-download keeps the design it was issued with. Its published title and
 * note fill in where the template's wording is empty.
 */

import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from 'pdf-lib';
import { INK, MUTED, RULE, pdfSafe, prepareChrome, textWidth, wrapToWidth } from '@/lib/letter-template';
import { fillTemplatePdf, logoTypeOf, readPlaceholders } from '@/lib/document-placeholders';
import { readStoredFile } from '@/lib/file-storage';
import { stampDeterministicMetadata } from '@/lib/pdf-metadata';
import { certificatePlaceholder, fillPlaceholders, type CertificateValueKey } from './certificatePlaceholders';
import { fillDocumentTemplate } from '@/lib/document-template-fill';
import { formSettings as publishedFormSettings } from '@/lib/doc-templates/templates';
import type { FormSettings } from '@/lib/doc-templates/form-settings';

export interface CertificateTemplateInput {
  kind: string; // DESIGN | UPLOAD
  style?: string | null; // CLASSIC | MODERN
  title?: string | null;
  introText?: string | null;
  completionText?: string | null;
  noteText?: string | null;
  filePath?: string | null;
}

export interface CertificateSetupInput {
  signatoryName?: string | null;
  signatoryTitle?: string | null;
  signaturePath?: string | null;
  showLogo?: boolean;
  showSeal?: boolean;
}

export interface CertificatePdfInput {
  companyId: number;
  companyName: string;
  certificateNumber: string;
  employeeName: string;
  employeeCode: string;
  /** Course or training program the certificate is for. */
  title: string;
  mode: 'ONLINE' | 'CLASSROOM' | null;
  /** When the course was completed or the session was held. */
  completedOn: Date | null;
  hours: number | null;
  issueDate: Date | null;
  expiryDate: Date | null;
  template?: CertificateTemplateInput | null;
  setup?: CertificateSetupInput | null;
  /** A skill level certificate: the skill and the level reached. */
  skill?: string | null;
  level?: string | null;
  /** Try the company's Document Templates design first (false when the course / program has its own template). */
  useDocumentTemplate?: boolean;
  /** Document Templates → Training Certificate settings (a draft, for its preview); else the published ones. */
  formSettings?: FormSettings | null;
}

export const DEFAULT_WORDING = {
  title: 'Certificate of Completion',
  introText: 'This is to certify that',
  completionText: 'has successfully completed',
};

const PAGE_W = 841.89;
const PAGE_H = 595.28;
const EDGE = 70;

/** Dates are stored as UTC midnight — format in UTC so the day never shifts. */
export function certificateDate(d: Date): string {
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function certificateHours(hours: number | null): string | null {
  if (!hours || !(hours > 0)) return null;
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} minutes`;
  const h = Math.round(hours * 10) / 10;
  return `${h} hour${h === 1 ? '' : 's'}`;
}

export function certificateValues(input: CertificatePdfInput, signatory: { name: string; title: string }, company: string): Record<CertificateValueKey, string> {
  return {
    employeeName: input.employeeName.trim() || input.employeeCode,
    employeeCode: input.employeeCode,
    courseTitle: input.title,
    mode: input.mode === 'ONLINE' ? 'Online course' : input.mode === 'CLASSROOM' ? 'Classroom training' : '',
    completedOn: input.completedOn ? certificateDate(input.completedOn) : '',
    hours: certificateHours(input.hours) ?? '',
    certificateNumber: input.certificateNumber,
    issueDate: input.issueDate ? certificateDate(input.issueDate) : '',
    expiryDate: input.expiryDate ? certificateDate(input.expiryDate) : '',
    companyName: company,
    signatoryName: signatory.name,
    signatoryTitle: signatory.title,
  };
}

async function embed(doc: PDFDocument, filePath: string | null | undefined): Promise<PDFImage | null> {
  if (!filePath) return null;
  try {
    const bytes = new Uint8Array(await readStoredFile(filePath));
    const type = logoTypeOf(bytes);
    return type === 'png' ? await doc.embedPng(bytes) : type === 'jpg' ? await doc.embedJpg(bytes) : null;
  } catch {
    return null; // a missing image must never stop a certificate printing
  }
}

/** An uploaded design: every {{placeholder}} it knows is filled where it was typed. */
async function fillUploaded(filePath: string, values: Record<CertificateValueKey, string>, input: CertificatePdfInput): Promise<Uint8Array> {
  const bytes = new Uint8Array(await readStoredFile(filePath));
  const placeholders = await readPlaceholders(bytes);
  // A placeholder alone on its line stays centred where it was typed, however long the value.
  const fields = placeholders.map((p) => ({ key: p.key, label: p.label, source: 'manual', editable: false, align: 'center' as const }));
  const filled = Object.fromEntries(placeholders.map((p) => {
    const key = certificatePlaceholder(p.label);
    return [p.key, key ? values[key] : ''];
  }));
  return fillTemplatePdf(bytes, fields, filled, null, {}, { anchor: input.issueDate, title: `Certificate ${input.certificateNumber}` });
}

/** The largest size up to `size` at which the text fits `maxWidth` on one line. */
function fitted(font: PDFFont, text: string, size: number, maxWidth: number): number {
  const w = textWidth(font, pdfSafe(text), size);
  return w > maxWidth ? (size * maxWidth) / w : size;
}

/** Text centred on `middle`. */
function centred(page: PDFPage, font: PDFFont, text: string, middle: number, y: number, size: number, color: RGB = INK) {
  const safe = pdfSafe(text);
  page.drawText(safe, { x: middle - textWidth(font, safe, size) / 2, y, size, font, color });
}

export async function generateCertificatePdf(input: CertificatePdfInput): Promise<Uint8Array> {
  const chromeDoc = await PDFDocument.create();
  const chrome = await prepareChrome(chromeDoc, input.companyId);
  const company = chrome.brand?.name || input.companyName;
  const signatory = {
    name: input.setup?.signatoryName || chrome.brand?.signatoryName || '',
    title: input.setup?.signatoryTitle || chrome.brand?.signatoryTitle || 'Authorised Signatory',
  };
  const values = certificateValues(input, signatory, company);

  if (input.useDocumentTemplate) {
    // End of the issue day: a design uploaded on the day a certificate was issued prints it.
    const asOf = input.issueDate ? new Date(input.issueDate.getTime() + 86_399_999) : new Date();
    const filled = await fillDocumentTemplate(input.companyId, 'TRAINING_CERTIFICATE', {
      'person.name': values.employeeName,
      'person.code': values.employeeCode,
      'cert.title': values.courseTitle,
      'cert.mode': values.mode,
      'cert.completedOn': values.completedOn,
      'cert.hours': values.hours,
      'cert.number': values.certificateNumber,
      'cert.issueDate': values.issueDate,
      'cert.expiryDate': values.expiryDate,
      'cert.skill': input.skill ?? '',
      'cert.level': input.level ?? '',
      'cert.signatoryName': values.signatoryName,
      'cert.signatoryTitle': values.signatoryTitle,
    }, { asOf, meta: { anchor: input.issueDate, title: `Certificate ${input.certificateNumber}` } });
    if (filled) return filled;
  }

  const form = input.formSettings ?? (await publishedFormSettings(input.companyId, 'TRAINING_CERTIFICATE').catch(() => null));
  const template: CertificateTemplateInput | null = {
    kind: input.template?.kind ?? 'DESIGN',
    ...input.template,
    title: input.template?.title || form?.title || null,
    noteText: input.template?.noteText || form?.note || null,
  };
  if (template?.kind === 'UPLOAD' && template.filePath) return fillUploaded(template.filePath, values, input);

  // Built-in design, drawn into the document the branding images were embedded in.
  const doc = chromeDoc;
  // Anchored to the issue date so downloading again gives the same bytes.
  stampDeterministicMetadata(doc, { anchor: input.issueDate, title: `Certificate ${input.certificateNumber}` });
  const page = doc.addPage([PAGE_W, PAGE_H]);
  const { font, bold, italic, accent } = chrome;
  const logo = input.setup?.showLogo === false ? null : chrome.logo;
  const seal = input.setup?.showSeal === false ? null : chrome.seal;
  const signature = (await embed(doc, input.setup?.signaturePath)) ?? chrome.signature;
  const modern = template?.style === 'MODERN';
  const BAND = 54;
  const middle = modern ? (PAGE_W + BAND) / 2 : PAGE_W / 2;
  const textMax = PAGE_W - EDGE * 2 - (modern ? BAND : 0);

  if (modern) {
    page.drawRectangle({ x: 0, y: 0, width: BAND, height: PAGE_H, color: accent });
    page.drawRectangle({ x: BAND, y: PAGE_H - 10, width: PAGE_W - BAND, height: 10, color: accent });
  } else {
    page.drawRectangle({ x: 24, y: 24, width: PAGE_W - 48, height: PAGE_H - 48, borderColor: accent, borderWidth: 3, color: rgb(1, 1, 1) });
    page.drawRectangle({ x: 34, y: 34, width: PAGE_W - 68, height: PAGE_H - 68, borderColor: accent, borderWidth: 0.7 });
  }

  let y = PAGE_H - 66;
  if (logo) {
    const h = Math.min(46, (200 * logo.height) / logo.width);
    const w = (logo.width / logo.height) * h;
    page.drawImage(logo, { x: middle - w / 2, y: y - h, width: w, height: h });
    y -= h + 14;
  }
  y -= 16;
  centred(page, bold, company, middle, y, fitted(bold, company, 17, textMax));

  const heading = fillPlaceholders(template?.title || DEFAULT_WORDING.title, values).toUpperCase();
  y -= 52;
  centred(page, bold, heading, middle, y, fitted(bold, heading, 28, textMax), accent);
  const intro = fillPlaceholders(template?.introText || DEFAULT_WORDING.introText, values);
  y -= 38;
  centred(page, italic, intro, middle, y, fitted(italic, intro, 13, textMax), MUTED);

  y -= 42;
  centred(page, bold, values.employeeName, middle, y, fitted(bold, values.employeeName, 27, textMax));
  page.drawLine({ start: { x: middle - 170, y: y - 10 }, end: { x: middle + 170, y: y - 10 }, thickness: 0.6, color: RULE });
  y -= 26;
  centred(page, font, `Employee ID: ${input.employeeCode}`, middle, y, 10, MUTED);

  const completion = fillPlaceholders(template?.completionText || DEFAULT_WORDING.completionText, values);
  y -= 30;
  centred(page, italic, completion, middle, y, fitted(italic, completion, 13, textMax), MUTED);
  y -= 28;
  // A long title gets smaller until it fits on three lines, so nothing is cut off.
  let titleSize = 18;
  let titleLines = wrapToWidth(bold, input.title, titleSize, textMax);
  while (titleLines.length > 3 && titleSize > 11) {
    titleSize -= 1;
    titleLines = wrapToWidth(bold, input.title, titleSize, textMax);
  }
  for (const line of titleLines.slice(0, 3)) {
    centred(page, bold, line, middle, y, fitted(bold, line, titleSize, textMax));
    y -= titleSize + 5;
  }

  const details = [
    values.mode,
    values.completedOn ? `${input.mode === 'CLASSROOM' ? 'Held on' : 'Completed on'} ${values.completedOn}` : '',
    values.hours,
  ].filter(Boolean).join('  ·  ');
  if (details) centred(page, font, details, middle, y + 2, 11, MUTED);

  if (template?.noteText) {
    let noteY = y - 22;
    for (const line of wrapToWidth(italic, fillPlaceholders(template.noteText, values), 10.5, textMax - 120).slice(0, 3)) {
      centred(page, italic, line, middle, noteY, 10.5, MUTED);
      noteY -= 14;
    }
  }

  const left = modern ? BAND + 40 : EDGE;
  const facts: Array<[string, string]> = [['Certificate No.', input.certificateNumber]];
  if (values.issueDate) facts.push(['Issued on', values.issueDate]);
  if (values.expiryDate) facts.push(['Valid until', values.expiryDate]);
  let factY = 70 + (facts.length - 1) * 16;
  for (const [label, value] of facts) {
    page.drawText(label, { x: left, y: factY, size: 9.5, font, color: MUTED });
    page.drawText(pdfSafe(value), { x: left + 82, y: factY, size: 9.5, font: bold, color: INK });
    factY -= 16;
  }

  const right = PAGE_W - EDGE;
  const signLeft = right - 190;
  const forLine = pdfSafe(`For ${company}`);
  page.drawText(forLine, { x: signLeft, y: 142, size: fitted(bold, forLine, 10, 190), font: bold, color: INK });
  if (signature) {
    const w = Math.min((signature.width / signature.height) * 34, 150);
    page.drawImage(signature, { x: signLeft, y: 100, width: w, height: (w / signature.width) * signature.height });
  }
  page.drawLine({ start: { x: signLeft, y: 96 }, end: { x: right, y: 96 }, thickness: 0.6, color: RULE });
  let signY = 82;
  if (signatory.name) {
    page.drawText(pdfSafe(signatory.name), { x: signLeft, y: signY, size: 10, font: bold, color: INK });
    signY -= 13;
  }
  page.drawText(pdfSafe(signatory.title), { x: signLeft, y: signY, size: 9, font, color: MUTED });
  if (seal) page.drawImage(seal, { x: signLeft - 80, y: 76, width: 64, height: (64 / seal.width) * seal.height });

  return doc.save();
}
