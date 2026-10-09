/**
 * Generates sample-templates/00-Payslip-TEMPLATE-Reference.pdf — a styled
 * payslip skeleton with every dynamic area marked ({{placeholders}} and a
 * logo slot). This is the design-language reference: the UI team replicates
 * its look for all other documents.
 *
 *   node scripts/make-payslip-template-sample.mjs
 */

import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { mkdir, writeFile } from 'fs/promises';
import path from 'path';

const NAVY = rgb(0.1, 0.18, 0.42);
const ACCENT = rgb(0.13, 0.45, 0.78);
const BAND = rgb(0.93, 0.96, 0.99);
const LINE = rgb(0.55, 0.62, 0.72);
const INK = rgb(0.15, 0.15, 0.15);
const MUTED = rgb(0.42, 0.45, 0.5);
const HOLDER = rgb(0.55, 0.58, 0.65);
const WHITE = rgb(1, 1, 1);

const W = 595.28, H = 841.89, L = 36, R = W - 36;

const doc = await PDFDocument.create();
const page = doc.addPage([W, H]);
const font = await doc.embedFont(StandardFonts.Helvetica);
const bold = await doc.embedFont(StandardFonts.HelveticaBold);
const italic = await doc.embedFont(StandardFonts.HelveticaOblique);

const text = (t, x, y, size = 8, f = font, c = INK) => page.drawText(t, { x, y, size, font: f, color: c });
const right = (t, rx, y, size = 8, f = font, c = INK) => text(t, rx - f.widthOfTextAtSize(t, size), y, size, f, c);
const center = (t, x0, x1, y, size = 8, f = font, c = INK) =>
  text(t, x0 + (x1 - x0 - f.widthOfTextAtSize(t, size)) / 2, y, size, f, c);
const hline = (y, x0 = L, x1 = R, th = 0.6, c = LINE) => page.drawLine({ start: { x: x0, y }, end: { x: x1, y }, thickness: th, color: c });
const vline = (x, y0, y1, th = 0.5, c = LINE) => page.drawLine({ start: { x, y: y0 }, end: { x, y: y1 }, thickness: th, color: c });
const box = (x, y, w, h, opts = {}) => page.drawRectangle({ x, y, width: w, height: h, borderColor: LINE, borderWidth: 0.6, ...opts });

// ── Header band ──────────────────────────────────────────────────────────────
page.drawRectangle({ x: 0, y: H - 92, width: W, height: 92, color: BAND });
page.drawRectangle({ x: 0, y: H - 96, width: W, height: 4, color: NAVY });

// Logo slot — dashed box.
page.drawRectangle({
  x: L, y: H - 78, width: 64, height: 52,
  borderColor: ACCENT, borderWidth: 0.8,
  borderDash: [3, 2], color: WHITE,
});
center('LOGO', L, L + 64, H - 50, 9, bold, HOLDER);
center('(your logo', L, L + 64, H - 62, 6.5, font, HOLDER);
center('~ 180×150 px)', L, L + 64, H - 70, 6.5, font, HOLDER);

text('{{companyName}}', L + 76, H - 40, 16, bold, NAVY);
text('{{companyAddress}}', L + 76, H - 55, 8, font, MUTED);
text('{{companyPhone}}  ·  {{companyEmail}}', L + 76, H - 68, 8, font, MUTED);

// ── Title bar ────────────────────────────────────────────────────────────────
let y = H - 122;
center('PAYSLIP FOR THE MONTH OF {{month}}', L, R, y, 12, bold, NAVY);
y -= 10;
text('(Payslip / Time Card as per Factories Act)', L, y - 4, 7.5, italic, MUTED);
right('Generated: {{generatedDate}}', R, y - 4, 7.5, italic, MUTED);
y -= 16;
hline(y, L, R, 0.4);

// ── Employee info — 3 columns of label:value ─────────────────────────────────
y -= 10;
const infoCol = [L, L + 174, L + 354];
const infoRows = [
  ['Emp Name', '{{employeeName}}', 'UAN No', '{{uanNumber}}', 'NODW', '{{workingDays}}'],
  ['Emp Code', '{{employeeCode}}', 'ESI No', '{{esiNumber}}', 'NOPL', '{{payDays}}'],
  ['Department', '{{department}}', 'PF No', '{{pfNumber}}', 'NOPH', '{{nophDays}}'],
  ['Designation', '{{designation}}', 'Bank A/c', '{{bankAccountNo}}', 'LOP', '{{lopDays}}'],
  ['Date of Joining', '{{dateOfJoining}}', 'Bank Name', '{{bankName}}', 'LOM', '{{lomDays}}'],
];
for (const r of infoRows) {
  for (let c = 0; c < 3; c++) {
    text(`${r[c * 2]} :`, infoCol[c], y, 8, font, MUTED);
    text(r[c * 2 + 1], infoCol[c] + 62, y, 8, bold, INK);
  }
  y -= 17;
}
hline(y + 6, L, R, 0.4);
y -= 6;

// ── Salary table ─────────────────────────────────────────────────────────────
const T = { name: L, fixed: 268, earn: 352, dedName: 424, amt: 500, end: R };
const headH = 18;
page.drawRectangle({ x: L, y: y - headH, width: R - L, height: headH, color: NAVY });
text('SALARY DESCRIPTION', T.name + 6, y - 13, 8, bold, WHITE);
right('FIXED (Rs)', T.earn - 8, y - 13, 8, bold, WHITE);
right('EARNINGS (Rs)', T.dedName - 8, y - 13, 8, bold, WHITE);
text('DEDUCTIONS', T.dedName + 6, y - 12.5, 7.5, bold, WHITE);
right('AMOUNT (Rs)', T.end - 8, y - 12.5, 7.5, bold, WHITE);
y -= headH;

// Row 1 — the repeatable row, marked.
const rowH = 17;
box(L, y - rowH, R - L, rowH);
for (const x of [T.fixed, T.earn, T.dedName, T.amt]) vline(x, y, y - rowH);
text('{{earn_N_name}}', T.name + 6, y - 12, 8, font, INK);
right('{{earn_N_fixed}}', T.earn - 8, y - 12, 8, font, INK);
right('{{earn_N_pay}}', T.dedName - 8, y - 12, 8, font, INK);
text('{{ded_N_name}}', T.dedName + 6, y - 11.5, 7, font, INK);
right('{{ded_N_amt}}', T.end - 6, y - 11.5, 7, font, INK);
y -= rowH;

// Ghost rows — dashed, show repetition.
for (let i = 0; i < 5; i++) {
  page.drawRectangle({ x: L, y: y - rowH, width: R - L, height: rowH, borderColor: LINE, borderWidth: 0.4, borderDash: [2, 2] });
  for (const x of [T.fixed, T.earn, T.dedName, T.amt]) {
    page.drawLine({ start: { x, y }, end: { x, y: y - rowH }, thickness: 0.4, color: LINE, dash: [2, 2] });
  }
  if (i === 2) center('· · · row repeats per salary component (max 9) · · ·', L, T.dedName, y - 12, 6.5, italic, HOLDER);
  y -= rowH;
}

// Totals band.
const totH = 18;
page.drawRectangle({ x: L, y: y - totH, width: R - L, height: totH, color: BAND, borderColor: LINE, borderWidth: 0.6 });
for (const x of [T.fixed, T.earn, T.dedName, T.amt]) vline(x, y, y - totH);
text('TOTAL', T.name + 6, y - 13, 8, bold, NAVY);
right('{{fixedGross}}', T.earn - 8, y - 13, 8, bold, INK);
right('{{grossEarnings}}', T.dedName - 8, y - 13, 8, bold, INK);
text('TOTAL DED.', T.dedName + 6, y - 12.5, 7.5, bold, NAVY);
right('{{totalDeductions}}', T.end - 6, y - 12, 7, bold, INK);
y -= totH + 14;

// ── Net salary band ──────────────────────────────────────────────────────────
page.drawRectangle({ x: L, y: y - 24, width: R - L, height: 24, color: NAVY });
text('NET SALARY', L + 8, y - 16, 11, bold, WHITE);
right('Rs. {{netSalary}}', R - 10, y - 16, 11, bold, WHITE);
y -= 24 + 10;
text('Amount in words: {{netSalaryWords}}', L + 2, y, 8, italic, MUTED);

// ── Footer ───────────────────────────────────────────────────────────────────
const fy = 96;
hline(fy + 30, L, R, 0.4);
text('Seal of the Company', L + 6, fy, 8, font, MUTED);
center('For {{companyName}}', W / 2 - 90, W / 2 + 90, fy + 12, 8.5, bold, INK);
hline(fy + 4, W / 2 - 80, W / 2 + 80, 0.5);
center('Authorised Signatory', W / 2 - 80, W / 2 + 80, fy - 6, 7.5, font, MUTED);
right('Signature of Employee', R - 6, fy, 8, font, MUTED);
text('This is a computer-generated payslip.', L, 40, 7, italic, MUTED);
right('Page 1 of 1', R, 40, 7, font, MUTED);

const out = path.join(process.cwd(), 'sample-templates', '00-Payslip-TEMPLATE-Reference.pdf');
await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, await doc.save({ useObjectStreams: false }));
console.log('wrote', out);
