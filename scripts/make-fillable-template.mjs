// One-off tooling: turn a flat, fully-designed payslip PDF into a fillable
// AcroForm template by stamping named text fields over its blank value cells.
// Coordinates below were measured against SUKI_Empty_Payslip_Template_Blue_Logo.pdf
// via scripts/extract-pdf-text.mjs (pdfjs text extraction; requires
// `npm i --no-save pdfjs-dist` for that script — this one needs only pdf-lib).
//
// Field-name contract (filled by payslipTemplateValues in payslip-pdf.ts):
//   scalars:   month, employeeName, employeeCode, department, designation,
//              dateOfJoining, uanNumber, esiNumber, pfNumber, bankAccountNo,
//              bankName, workingDays, payDays, lopDays, nopHolidays, lomDays,
//              generatedDate, fixedGross, grossEarnings, totalDeductions,
//              netSalary, netSalaryWords, companyName, companyAddress
//   labelled:  earn_<label>_fixed / earn_<label>_pay / ded_<label>_amt
//              where <label> = the row's printed name, lowercase, [^a-z0-9] stripped
//
// Usage: node scripts/make-fillable-template.mjs <in.pdf> <out.pdf>
import { PDFDocument, TextAlignment, rgb } from 'pdf-lib';
import { readFileSync, writeFileSync } from 'node:fs';

const [inPath, outPath] = process.argv.slice(2);
if (!inPath || !outPath) {
  console.error('usage: node scripts/make-fillable-template.mjs <in.pdf> <out.pdf>');
  process.exit(1);
}

// ── Field placements (PDF user space: origin bottom-left, points) ─────────
// Baseline of each printed line = 841.89 − extracted y; box sits 3.5pt below
// the baseline and 13pt tall so the ~9pt template text is fully inside.

const INFO_COL1_X = 115, INFO_COL1_W = 95;   // after "Label :" col 1
const INFO_COL2_X = 288, INFO_COL2_W = 86;   // after "Label :" col 2
const INFO_COL3_X = 427, INFO_COL3_W = 110;  // after "Label :" col 3

const fields = [
  // FOR THE MONTH OF ______ — white cover hides the baked underscores.
  { name: 'month', x: 250, y: 727.8, w: 112, h: 13, cover: true },

  // Info grid rows — five label-triples, top to bottom
  { name: 'employeeName', x: INFO_COL1_X, y: 703.9, w: 98, h: 13, size: 7.5 },
  { name: 'uanNumber', x: INFO_COL2_X, y: 703.9, w: INFO_COL2_W, h: 13 },
  { name: 'workingDays', x: INFO_COL3_X, y: 703.9, w: INFO_COL3_W, h: 13, align: 'right' },
  { name: 'employeeCode', x: INFO_COL1_X, y: 686.3, w: INFO_COL1_W, h: 13 },
  { name: 'esiNumber', x: INFO_COL2_X, y: 686.3, w: INFO_COL2_W, h: 13 },
  { name: 'payDays', x: INFO_COL3_X, y: 686.3, w: INFO_COL3_W, h: 13, align: 'right' },
  { name: 'department', x: INFO_COL1_X, y: 668.7, w: INFO_COL1_W, h: 13 },
  { name: 'bankAccountNo', x: INFO_COL2_X, y: 668.7, w: INFO_COL2_W, h: 13 },
  { name: 'nopHolidays', x: INFO_COL3_X, y: 668.7, w: INFO_COL3_W, h: 13, align: 'right' },
  { name: 'designation', x: INFO_COL1_X, y: 651.1, w: 98, h: 13, size: 7.5 },
  { name: 'bankName', x: INFO_COL2_X, y: 651.1, w: INFO_COL2_W, h: 13 },
  { name: 'lopDays', x: INFO_COL3_X, y: 651.1, w: INFO_COL3_W, h: 13, align: 'right' },
  { name: 'dateOfJoining', x: INFO_COL1_X, y: 633.6, w: INFO_COL1_W, h: 13 },
  { name: 'generatedDate', x: INFO_COL2_X, y: 633.6, w: INFO_COL2_W, h: 13 },
  { name: 'lomDays', x: INFO_COL3_X, y: 633.6, w: INFO_COL3_W, h: 13, align: 'right' },
];

// Salary table — the row labels are painted into the template, so each row's
// name field carries an opaque white background: filled, it covers the baked
// label with the real component name; empty, it blanks the printed label so
// unused rows don't show stale text. Columns: name 45–190 | Fixed 190–283 |
// Earnings 285–360 | Ded name 360–490 | Amount 490–545.
const ROW_Y = [596.5, 578.3, 560.2, 542.0, 523.9, 505.7, 487.6, 469.5]; // box y per row (8 rows)
for (let i = 0; i < ROW_Y.length; i++) {
  const n = i + 1;
  const y = ROW_Y[i];
  fields.push({ name: `earn_${n}_name`, x: 48, y, w: 138, h: 13, cover: true });
  fields.push({ name: `earn_${n}_fixed`, x: 192, y, w: 90, h: 13, align: 'right', cover: true });
  fields.push({ name: `earn_${n}_pay`, x: 287, y, w: 70, h: 13, align: 'right', cover: true });
  fields.push({ name: `ded_${n}_name`, x: 360, y, w: 127, h: 13, cover: true });
  fields.push({ name: `ded_${n}_amt`, x: 488, y, w: 54, h: 13, align: 'right', cover: true });
}

// Summary band: "Salary (Fixed):" | "Gross Amount:" | "Deduction Amount:" |
// "Net Amount:" — value sits right of each label.
fields.push(
  { name: 'fixedGross', x: 130, y: 449.5, w: 78, h: 13, align: 'right' },
  { name: 'grossEarnings', x: 280, y: 449.5, w: 68, h: 13, align: 'right' },
  { name: 'totalDeductions', x: 434, y: 449.5, w: 52, h: 13, align: 'right' },
  { name: 'netSalary', x: 545, y: 432.5, w: 45, h: 13, align: 'right', size: 8 },
);

// ── Stamp ────────────────────────────────────────────────────────────────
const doc = await PDFDocument.load(readFileSync(inPath));
const page = doc.getPages()[0];
const form = doc.getForm();
for (const f of fields) {
  const field = form.createTextField(f.name);
  field.addToPage(page, {
    x: f.x, y: f.y, width: f.w, height: f.h,
    borderWidth: 0,
    ...(f.cover ? { backgroundColor: rgb(1, 1, 1) } : {}),
  });
  field.setFontSize(f.size ?? 8);
  if (f.align === 'right') field.setAlignment(TextAlignment.Right);
}
await form.updateFieldAppearances();
writeFileSync(outPath, await doc.save());
console.log(`wrote ${outPath} — ${fields.length} fields`);
