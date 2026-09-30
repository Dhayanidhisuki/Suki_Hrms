/**
 * Server-side payslip PDF + Document Module archival.
 *
 * The KUN Document Module BRD requires payroll documents to be "created in
 * their respective modules and automatically indexed here". The existing
 * /api/payroll/runs/[id]/payslip-pdf endpoint returns JSON for the browser to
 * print, so no file ever reaches the server and nothing could be indexed.
 * This module renders the same payslip server-side and hands it to the
 * Document Module, following the pattern in fnf-statement.ts.
 */

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { prisma } from '@/lib/prisma';
import type { PlatformActor } from '@/lib/platform/contracts';
import { ensureDocumentType, indexGeneratedPdf } from '@/lib/platform/document/index-document';
import { formatKunMonth, readKunLogoBytes } from '@/lib/fnf/kun-statement';
import { stampDeterministicMetadata } from '@/lib/pdf-metadata';
import { ACCENT, wrapToWidth } from '@/lib/letter-template';
import { amountInWordsInr } from '@/lib/fnf/amount-in-words';
import { getPayslipData, type PayslipData as ReportPayslipData } from '@/lib/payslipReport';

const BLACK = rgb(0.15, 0.15, 0.15);
const MUTED = rgb(0.28, 0.28, 0.28);
const LINE = rgb(0.62, 0.62, 0.62);
const GRAY = rgb(0.847, 0.847, 0.847);
const WHITE = rgb(1, 1, 1);

// A4 usable width, same margins as the F&F statement.
const L = 32;
const R = 563;
const MID = 298; // earnings column | deductions column

function money(n: number | null | undefined): string {
  if (n == null) return '-';
  return Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function right(page: PDFPage, font: PDFFont, text: string, rightX: number, y: number, size: number, color = BLACK) {
  page.drawText(text, { x: rightX - font.widthOfTextAtSize(text, size), y, size, font, color });
}

/** Clip text to a column so a long component name cannot run into the amount. */
function clipped(font: PDFFont, text: string, size: number, maxWidth: number): string {
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && font.widthOfTextAtSize(`${out}…`, size) > maxWidth) out = out.slice(0, -1);
  return `${out}…`;
}

export type PayslipLine = { name: string; amount: number };
/**
 * One earnings row of the KUN payslip layout: "Actual (Rs)" is the FIXED
 * structure amount for that component (the employee's current salary
 * revision), "Earnings (Rs)" the amount the run actually paid. NULL actual =
 * the component has no structure row (an ad-hoc earning).
 */
export type PayslipEarningLine = { name: string; actual: number | null; amount: number };

export type PayslipData = {
  companyId: number;
  companyName: string;
  companyAddress: string;
  companyPhone: string | null;
  companyEmail: string | null;
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  designation: string | null;
  department: string | null;
  month: number;
  year: number;
  totalWorkingDays: number;
  payableDays: number;
  lopDays: number;
  uanNumber: string | null;
  esiNumber: string | null;
  fatherName: string | null;
  earnings: PayslipEarningLine[];
  deductions: PayslipLine[];
  grossEarnings: number;
  fixedGross: number;
  totalDeductions: number;
  netSalary: number;
  /** Leave balances at the run's year, keyed by the KUN sample's labels (EL / CL). */
  leaveBalances: { label: string; days: number }[];
};

/**
 * Adapt the report-side PayslipData (what the Payslip report page + ESS
 * "My Payslips" already load) to the render shape below. One row-building
 * implementation — src/lib/payslipReport.ts — feeds every payslip PDF so
 * the archived document is identical to the one the employee downloads.
 */
export function renderDataFromReport(d: ReportPayslipData): PayslipData {
  return {
    companyId: d.companyId,
    companyName: d.companyName,
    companyAddress: d.companyAddress ?? '',
    companyPhone: d.companyPhone,
    companyEmail: d.companyEmail,
    employeeId: d.employeeId,
    employeeCode: d.employeeCode,
    employeeName: d.employeeName,
    designation: d.designation,
    department: d.department,
    month: d.month,
    year: d.year,
    totalWorkingDays: d.nodWorking,
    payableDays: d.nodPayable,
    lopDays: d.lopDays,
    uanNumber: d.uanNumber,
    esiNumber: d.esiNumber,
    fatherName: d.fatherName,
    earnings: d.earnings.map((e) => ({ name: e.name, actual: e.actual ?? null, amount: e.amount })),
    deductions: d.deductions.map((x) => ({ name: x.name, amount: x.amount })),
    grossEarnings: d.totalEarnings,
    fixedGross: d.fixedGross,
    totalDeductions: d.totalDeductions,
    netSalary: d.netPay,
    leaveBalances: d.leaveBalances,
  };
}

/** Load one employee's payslip for a run. Returns null when there is no line. */
export async function loadPayslip(companyId: number, runId: number, employeeId: number): Promise<PayslipData | null> {
  const run = await prisma.payrollRun.findFirst({ where: { id: runId, companyId }, select: { year: true, month: true } });
  if (!run) return null;
  const data = await getPayslipData(companyId, run.year, run.month, employeeId);
  return data ? renderDataFromReport(data) : null;
}

export async function generatePayslipPdf(data: PayslipData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const logoBytes = await readKunLogoBytes();
  const logoImg = logoBytes ? await doc.embedPng(logoBytes) : null;

  // Anchored to the pay period so identical payslip data always produces
  // identical bytes — see pdf-metadata.ts for why this matters.
  stampDeterministicMetadata(doc, {
    anchor: new Date(Date.UTC(data.year, data.month - 1, 1)),
    title: `Payslip ${data.employeeCode} ${data.year}-${String(data.month).padStart(2, '0')}`,
  });

  let y = 812;

  // ── Header ────────────────────────────────────────────────────────────────
  const hHeader = 52;
  page.drawRectangle({ x: L, y: y - hHeader, width: R - L, height: hHeader, color: WHITE, borderColor: LINE, borderWidth: 0.6 });
  page.drawText(data.companyName, { x: L + 8, y: y - 18, size: 16, font: bold, color: BLACK });
  const contactLine = [data.companyPhone, data.companyEmail].filter(Boolean).join('  ·  ');
  page.drawText(data.companyAddress, { x: L + 8, y: y - 32, size: 8, font, color: MUTED });
  if (contactLine) right(page, font, contactLine, R - 8, y - 32, 8, MUTED);
  // The Factories Act heading the client's own payslip carries.
  page.drawText('PAYSLIP / TIME CARD AS PER RULE 103-B', { x: L + 8, y: y - 46, size: 10, font: bold, color: BLACK });
  right(page, bold, `FOR THE MONTH ${formatKunMonth(data.year, data.month).toUpperCase()}`, R - 8, y - 46, 10);
  page.drawLine({ start: { x: L, y: y - hHeader }, end: { x: R, y: y - hHeader }, thickness: 1, color: ACCENT });
  if (logoImg) {
    const maxH = hHeader - 14;
    const scale = Math.min(70 / logoImg.width, maxH / logoImg.height);
    page.drawImage(logoImg, {
      x: R - 8 - logoImg.width * scale,
      y: y - hHeader + (hHeader - logoImg.height * scale) / 2,
      width: logoImg.width * scale,
      height: logoImg.height * scale,
    });
  }
  y -= hHeader;

  // ── Employee / attendance grid ────────────────────────────────────────────
  const info: Array<[string, string, string, string]> = [
    ['Name', data.employeeName, 'Working days', String(data.totalWorkingDays)],
    ['Code', data.employeeCode, 'Pay days', String(data.payableDays)],
    ['UAN No', data.uanNumber ?? '—', 'LOP days', String(data.lopDays)],
    ['ESI No', data.esiNumber ?? '—', 'Designation', data.designation ?? '—'],
    ['Father Name', data.fatherName ?? '—', 'Department', data.department ?? '—'],
  ];
  for (const [l1, v1, l2, v2] of info) {
    page.drawRectangle({ x: L, y: y - 15, width: R - L, height: 15, borderColor: LINE, borderWidth: 0.6 });
    page.drawText(l1, { x: L + 4, y: y - 11, size: 8, font, color: MUTED });
    page.drawText(clipped(bold, v1, 8, 150), { x: L + 110, y: y - 11, size: 8, font: bold, color: BLACK });
    page.drawText(l2, { x: MID + 30, y: y - 11, size: 8, font, color: MUTED });
    right(page, bold, clipped(bold, v2, 8, 120), R - 6, y - 11, 8);
    y -= 15;
  }

  y -= 10;

  // ── Earnings (Actual | Earnings dual columns) | Deductions + leave ────────
  // The client's own layout: the left block carries the FIXED structure
  // amount ("Actual (Rs)") beside the paid amount ("Earnings (Rs)"); the
  // right block itemises deductions and closes with the leave-in-credit.
  const bandH = 16;
  const eActX = L + 118; // "Actual" right edge
  const eErnX = MID - 6; // "Earnings" right edge
  page.drawRectangle({ x: L, y: y - bandH, width: MID - L, height: bandH, color: GRAY, borderColor: LINE, borderWidth: 0.6 });
  page.drawText('Earnings', { x: L + 6, y: y - 12, size: 9, font: bold, color: BLACK });
  right(page, bold, 'Actual (Rs)', eActX, y - 12, 8.5);
  right(page, bold, 'Earnings (Rs)', eErnX, y - 12, 8.5);
  page.drawRectangle({ x: MID, y: y - bandH, width: R - MID, height: bandH, color: GRAY, borderColor: LINE, borderWidth: 0.6 });
  page.drawText('Deductions', { x: MID + 6, y: y - 12, size: 9, font: bold, color: BLACK });
  right(page, bold, 'Amount', R - 6, y - 12, 9);
  y -= bandH;

  // Leave-in-credit rows ride under the deductions, aligned with them.
  const leaveRows = data.leaveBalances.length ? 1 + data.leaveBalances.length : 0;
  const dedRows = data.deductions.length + leaveRows;
  const rows = Math.max(data.earnings.length, dedRows);
  const rowH = 14;
  for (let i = 0; i < rows; i++) {
    page.drawRectangle({ x: L, y: y - rowH, width: MID - L, height: rowH, borderColor: LINE, borderWidth: 0.4 });
    page.drawRectangle({ x: MID, y: y - rowH, width: R - MID, height: rowH, borderColor: LINE, borderWidth: 0.4 });
    const e = data.earnings[i];
    if (e) {
      page.drawText(clipped(font, e.name, 8, 110), { x: L + 6, y: y - 10, size: 8, font, color: BLACK });
      if (e.actual !== null) right(page, font, money(e.actual), eActX, y - 10, 8);
      else page.drawText('—', { x: eActX - 8, y: y - 10, size: 8, font, color: MUTED });
      right(page, font, money(e.amount), eErnX, y - 10, 8);
    }
    const d = data.deductions[i];
    if (d) {
      page.drawText(clipped(font, d.name, 8, 150), { x: MID + 6, y: y - 10, size: 8, font, color: BLACK });
      right(page, font, money(d.amount), R - 6, y - 10, 8);
    } else if (i === data.deductions.length && leaveRows) {
      page.drawText('Leave In Credit', { x: MID + 6, y: y - 10, size: 8, font: bold, color: BLACK });
      const first = data.leaveBalances[0];
      right(page, font, first ? `${first.label} ${first.days}` : '', R - 6, y - 10, 8);
    } else if (i > data.deductions.length && leaveRows && i - data.deductions.length - 1 < data.leaveBalances.length) {
      const b = data.leaveBalances[i - data.deductions.length - 1];
      right(page, font, `${b.label} ${b.days}`, R - 6, y - 10, 8);
    }
    y -= rowH;
  }

  // ── Totals ────────────────────────────────────────────────────────────────
  page.drawRectangle({ x: L, y: y - bandH, width: MID - L, height: bandH, color: GRAY, borderColor: LINE, borderWidth: 0.6 });
  page.drawText('Total', { x: L + 6, y: y - 12, size: 9, font: bold, color: BLACK });
  right(page, bold, money(data.fixedGross), eActX, y - 12, 8.5);
  right(page, bold, money(data.grossEarnings), eErnX, y - 12, 8.5);
  page.drawRectangle({ x: MID, y: y - bandH, width: R - MID, height: bandH, color: GRAY, borderColor: LINE, borderWidth: 0.6 });
  page.drawText('Total Deductions', { x: MID + 6, y: y - 12, size: 9, font: bold, color: BLACK });
  right(page, bold, money(data.totalDeductions), R - 6, y - 12, 9);
  y -= bandH;

  y -= 12;
  const netH = 22;
  page.drawRectangle({ x: L, y: y - netH, width: R - L, height: netH, color: WHITE, borderColor: LINE, borderWidth: 0.8 });
  page.drawText('Net Salary', { x: L + 8, y: y - 15, size: 11, font: bold, color: BLACK });
  right(page, bold, money(data.netSalary), R - 8, y - 15, 12);
  y -= netH;

  y -= 14;
  page.drawText('Amount in words:', { x: L, y, size: 8, font, color: MUTED });
  for (const line of wrapToWidth(font, amountInWordsInr(data.netSalary), 8.5, R - L - 74)) {
    page.drawText(line, { x: L + 74, y, size: 8.5, font: bold, color: BLACK });
    y -= 11;
  }

  // ── Footer: the acknowledgement + seal/signature block the client's payslip carries.
  page.drawLine({ start: { x: L, y: 92 }, end: { x: R, y: 92 }, thickness: 0.4, color: LINE });
  page.drawText('Received payment as per Form 25B', { x: L, y: 80, size: 8, font: bold, color: BLACK });
  page.drawText('Seal Of the Company', { x: L + 180, y: 64, size: 8, font, color: MUTED });
  right(page, font, 'Signature Of Employee', R - 8, 64, 8, MUTED);
  page.drawText('This is a computer-generated payslip and does not require a signature.', { x: L, y: 48, size: 7.5, font, color: MUTED });

  return doc.save();
}

/**
 * Render and file one employee's payslip into the Document Module.
 *
 * Safe to call repeatedly: indexGeneratedPdf de-duplicates on the file hash,
 * so re-archiving an unchanged payslip returns null instead of a second copy.
 */
export async function archivePayslip(
  companyId: number,
  runId: number,
  employeeId: number,
  actor: PlatformActor,
): Promise<boolean> {
  const data = await loadPayslip(companyId, runId, employeeId);
  if (!data) return false;

  await ensureDocumentType(companyId, 'PAYSLIP', {
    name: 'Payslip',
    category: 'FINANCIAL',
    businessCategory: 'PAYROLL',
    uploadMode: 'HR_ONLY',
    appliesToEntity: 'EMPLOYEE',
    documentClass: 'CONFIDENTIAL',
    verificationRequired: false,
    allowedFileTypes: 'pdf',
    maxFileSizeMb: 10,
  });

  const pdf = await generatePayslipPdf(data);
  const indexed = await indexGeneratedPdf({
    companyId,
    documentTypeCode: 'PAYSLIP',
    ownerEntityId: employeeId,
    fileName: `Payslip-${data.employeeCode}-${data.year}-${String(data.month).padStart(2, '0')}.pdf`,
    bytes: Buffer.from(pdf),
    actor: { ...actor, source: 'system' },
  });
  return indexed != null;
}

/** Archive every payslip in a run. Returns how many new documents were filed. */
export async function archiveRunPayslips(companyId: number, runId: number, actor: PlatformActor): Promise<{ filed: number; skipped: number }> {
  const lines = await prisma.payrollLine.findMany({
    where: { payrollRunId: runId, payrollRun: { companyId } },
    select: { employeeId: true },
    orderBy: { employeeId: 'asc' },
  });
  let filed = 0;
  let skipped = 0;
  for (const line of lines) {
    // Sequential on purpose: each archive writes a file and a row, and a
    // payroll run can be thousands of employees.
    const created = await archivePayslip(companyId, runId, line.employeeId, actor);
    if (created) filed += 1;
    else skipped += 1;
  }
  return { filed, skipped };
}
