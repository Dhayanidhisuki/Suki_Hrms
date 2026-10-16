/**
 * PDF generation for Visitor module.
 * Two pass types:
 *   1. Visitor pass — visitor badge with QR, host, validity, etc.
 *   2. Gate pass — full detail security copy.
 */

import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import QRCode from 'qrcode';
import type { VisitorGatePass, Employee, Company } from '@prisma/client';
import { fillDocumentTemplate } from '@/lib/document-template-fill';

type PassWithIncludes = VisitorGatePass & {
  company: Pick<Company, 'name'>;
  personToMeet: Pick<Employee, 'firstName' | 'lastName' | 'employeeCode' | 'oldEmployeeCode'>;
};

function formatDateTime(d: Date | null | undefined): string {
  if (!d) return '—';
  return new Date(d).toLocaleString('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDate(d: Date | null | undefined): string {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

async function embedQrPng(doc: PDFDocument, token: string, size: number): Promise<import('pdf-lib').PDFImage> {
  const dataUrl = await QRCode.toDataURL(token, { width: size, margin: 2 });
  const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
  const png = Buffer.from(base64, 'base64');
  return doc.embedPng(png);
}

/** Pass data keyed by document-template field source, plus the QR image. */
async function passTemplateData(pass: PassWithIncludes) {
  const host = `${pass.personToMeet?.firstName ?? ''} ${pass.personToMeet?.lastName ?? ''}`.trim();
  const hostCode = pass.personToMeet?.oldEmployeeCode ?? pass.personToMeet?.employeeCode ?? '';
  const qr = await QRCode.toBuffer(pass.qrToken, { width: 360, margin: 1 });
  return {
    values: {
      'pass.no': pass.gatePassNo,
      'pass.type': pass.passType === 'GATE_PASS' ? 'GATE PASS' : 'WORK PERMIT',
      'pass.status': pass.status,
      'pass.date': formatDate(pass.visitDate),
      'pass.validFrom': formatDateTime(pass.validFrom),
      'pass.validTo': formatDateTime(pass.validTo),
      'pass.visitorName': pass.visitorName,
      'pass.mobile': `${pass.mobilePrefix ?? ''} ${pass.mobileNo ?? ''}`.trim(),
      'pass.visitorType': pass.visitorTypeValue ?? '—',
      'pass.party': pass.partyName ?? '—',
      'pass.email': pass.email ?? '—',
      'pass.address': pass.address ?? '—',
      'pass.purpose': pass.purposeValue ?? '—',
      'pass.host': hostCode ? `${host} (${hostCode})` : host,
      'pass.persons': String(pass.noOfPersons ?? ''),
      'pass.plannedIn': pass.plannedInTime ?? '—',
      'pass.plannedOut': pass.plannedOutTime ?? '—',
      'pass.food': pass.foodRequired ? 'YES' : 'NO',
      'pass.foodCategory': pass.foodCategory ?? '—',
      'pass.foodType': pass.foodType ?? '—',
      'pass.gadgets': pass.gadgets ?? '—',
      'pass.checkIn': formatDateTime(pass.checkInTime),
      'pass.checkOut': formatDateTime(pass.checkOutTime),
      'pass.qrToken': pass.qrToken,
    },
    images: { 'pass.qr': { bytes: new Uint8Array(qr), type: 'png' as const } },
  };
}

export async function generateVisitorPassPdf(pass: PassWithIncludes): Promise<Uint8Array> {
  // The company's own visitor pass design with fields (Admin → Document Templates), filled.
  const t = await passTemplateData(pass);
  const filled = await fillDocumentTemplate(pass.companyId, 'VISITOR_PASS', t.values, { images: t.images, meta: { title: `Visitor pass ${pass.gatePassNo}` } });
  if (filled) return filled;
  const doc = await PDFDocument.create();
  const page = doc.addPage([420, 595]); // A5-ish badge
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const accent = rgb(0.12, 0.62, 0.38); // project green-ish

  let y = 560;
  const margin = 30;
  const line = 18;

  const write = (text: string, opts?: { size?: number; bold?: boolean }) => {
    page.drawText(text, {
      x: margin,
      y,
      size: opts?.size ?? 11,
      font: opts?.bold ? bold : font,
      color: rgb(0.1, 0.1, 0.1),
    });
    y -= opts?.size ? opts.size + 4 : line;
  };

  write(pass.company?.name ?? 'Suki HRMS', { size: 14, bold: true });
  y -= 10;
  write('VISITOR PASS', { size: 18, bold: true });
  y -= 15;

  write(`Name: ${pass.visitorName}`, { bold: true });
  write(`Mobile: ${pass.mobilePrefix} ${pass.mobileNo}`);
  write(`Type: ${pass.visitorTypeValue ?? '—'}`);
  write(`Purpose: ${pass.purposeValue ?? '—'}`);
  write(`To Meet: ${pass.personToMeet?.firstName ?? ''} ${pass.personToMeet?.lastName ?? ''}`);
  write(`Pass No: ${pass.gatePassNo}`);
  write(`Valid From: ${formatDateTime(pass.validFrom)}`);
  write(`Valid To:   ${formatDateTime(pass.validTo)}`);
  y -= 10;

  write(`No. of Persons: ${pass.noOfPersons}`);
  write(`Food Required: ${pass.foodRequired ? 'YES' : 'NO'}`);
  write(`Food Category: ${pass.foodCategory ?? '—'}`);
  write(`Food Type: ${pass.foodType ?? '—'}`);
  write(`Gadgets: ${pass.gadgets ?? '—'}`);
  y -= 10;

  const qrImg = await embedQrPng(doc, pass.qrToken, 180);
  page.drawImage(qrImg, { x: margin, y: y - 120, width: 120, height: 120 });
  y -= 140;

  write(`QR Token: ${pass.qrToken}`, { size: 8 });

  return doc.save();
}

/**
 * Mini pass — ID-card badge issued at the gate right after check-in.
 * Carries the live gate photo + QR so reception/security can match face to
 * pass. Emailed to the visitor on check-in and printed at the desk.
 */
export async function generateVisitorMiniPassPdf(pass: PassWithIncludes): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([340, 215]); // CR80-ish landscape badge
  const { width, height } = page.getSize();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const accent = rgb(0.12, 0.62, 0.38);

  page.drawRectangle({ x: 0, y: height - 34, width, height: 34, color: accent });
  page.drawText(pass.company?.name ?? 'Suki HRMS', {
    x: 14, y: height - 22, size: 11, font: bold, color: rgb(1, 1, 1),
  });
  page.drawText('VISITOR', { x: 14, y: height - 32, size: 7, font, color: rgb(1, 1, 1) });

  // Gate photo, top-left block under the header.
  if (pass.photoUrl) {
    try {
      const { readStoredFile } = await import('@/lib/file-storage');
      const buf = await readStoredFile(pass.photoUrl.replace(/^\/api\/uploads\//, ''));
      const img = /\.png$/i.test(pass.photoUrl) ? await doc.embedPng(buf) : await doc.embedJpg(buf);
      page.drawImage(img, { x: 14, y: height - 130, width: 76, height: 88 });
    } catch {
      // photo unreadable — the badge still prints, just without the image
    }
  }

  const tx = 100;
  let ty = height - 52;
  const put = (label: string, value: string, opts?: { size?: number; bold?: boolean }) => {
    page.drawText(label, { x: tx, y: ty, size: 6.5, font, color: rgb(0.45, 0.45, 0.45) });
    ty -= 11;
    page.drawText(value || '—', { x: tx, y: ty, size: opts?.size ?? 9, font: opts?.bold ? bold : font, color: rgb(0.08, 0.08, 0.08) });
    ty -= 12;
  };

  put('VISITOR', pass.visitorName, { size: 11, bold: true });
  put('TO MEET', `${pass.personToMeet?.firstName ?? ''} ${pass.personToMeet?.lastName ?? ''}`.trim());
  put('PURPOSE', pass.purposeValue ?? '—');
  put('PASS NO', pass.gatePassNo, { bold: true });
  put('VALID TILL', formatDateTime(pass.validTo), { size: 8 });
  // Food eligibility — clear YES/NO, with the category/type when entitled.
  const foodText = pass.foodRequired
    ? `YES${[pass.foodCategory, pass.foodType].filter(Boolean).length ? ` — ${[pass.foodCategory, pass.foodType].filter(Boolean).join(' / ')}` : ''}`
    : 'NO';
  put('FOOD', foodText, { bold: pass.foodRequired });

  const qrImg = await embedQrPng(doc, pass.qrToken, 140);
  page.drawImage(qrImg, { x: width - 78, y: height - 132, width: 66, height: 66 });

  if (pass.foodRequired) {
    // Green FOOD pill so the pantry/gate staff spots the entitlement fast.
    page.drawRectangle({ x: width - 78, y: height - 148, width: 66, height: 12, color: rgb(0.12, 0.62, 0.38) });
    page.drawText('FOOD YES', { x: width - 68, y: height - 144.5, size: 6.5, font: bold, color: rgb(1, 1, 1) });
  }

  page.drawText('Show this pass at reception. Check out at the gate when leaving.', {
    x: 14, y: 12, size: 6.5, font, color: rgb(0.45, 0.45, 0.45),
  });

  return doc.save();
}

export async function generateGatePassPdf(pass: PassWithIncludes): Promise<Uint8Array> {
  const t = await passTemplateData(pass);
  const filled = await fillDocumentTemplate(pass.companyId, 'GATE_PASS', t.values, { images: t.images, meta: { title: `Gate pass ${pass.gatePassNo}` } });
  if (filled) return filled;
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]); // A4
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  let y = 780;
  const margin = 50;
  const line = 20;

  const write = (text: string, opts?: { size?: number; bold?: boolean }) => {
    page.drawText(text, {
      x: margin,
      y,
      size: opts?.size ?? 11,
      font: opts?.bold ? bold : font,
      color: rgb(0.1, 0.1, 0.1),
    });
    y -= opts?.size ? opts.size + 6 : line;
  };

  write(pass.company?.name ?? 'Suki HRMS', { size: 16, bold: true });
  write('GATE PASS', { size: 14, bold: true });
  y -= 10;

  write(`Gate Pass No: ${pass.gatePassNo}`, { bold: true });
  write(`Pass Type: ${pass.passType === 'GATE_PASS' ? 'GATE PASS' : 'WORK PERMIT'}`);
  write(`Status: ${pass.status}`);
  write(`Date: ${formatDate(pass.visitDate)}`);
  write(`Valid From: ${formatDateTime(pass.validFrom)}`);
  write(`Valid To:   ${formatDateTime(pass.validTo)}`);
  y -= 5;

  write('VISITOR DETAILS', { bold: true });
  write(`Name: ${pass.visitorName}`);
  write(`Mobile: ${pass.mobilePrefix} ${pass.mobileNo}`);
  write(`Visitor Type: ${pass.visitorTypeValue ?? '—'}`);
  write(`Party: ${pass.partyName ?? '—'}`);
  write(`Email: ${pass.email ?? '—'}`);
  write(`Address: ${pass.address ?? '—'}`);
  write(`Purpose: ${pass.purposeValue ?? '—'}`);
  y -= 5;

  write('HOST & LOGISTICS', { bold: true });
  write(`Person To Meet: ${pass.personToMeet?.firstName ?? ''} ${pass.personToMeet?.lastName ?? ''}` +
        ` (${pass.personToMeet?.oldEmployeeCode ?? ''})`);
  write(`No. of Persons: ${pass.noOfPersons}`);
  write(`Planned In: ${pass.plannedInTime ?? '—'}`);
  write(`Planned Out: ${pass.plannedOutTime ?? '—'}`);
  write(`Food Required: ${pass.foodRequired ? 'YES' : 'NO'}`);
  write(`Food Category: ${pass.foodCategory ?? '—'}`);
  write(`Food Type: ${pass.foodType ?? '—'}`);
  write(`Gadgets: ${pass.gadgets ?? '—'}`);
  y -= 5;

  write('GATE MOVEMENT', { bold: true });
  write(`Check-In:  ${formatDateTime(pass.checkInTime)}`);
  write(`Check-Out: ${formatDateTime(pass.checkOutTime)}`);
  y -= 10;

  const qrImg = await embedQrPng(doc, pass.qrToken, 160);
  page.drawImage(qrImg, { x: margin, y: y - 120, width: 100, height: 100 });

  return doc.save();
}
