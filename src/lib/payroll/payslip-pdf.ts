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

import { salaryCycle, type CycleRule } from '@/lib/salaryCycle';
import { cycleRuleForCompany } from '@/lib/salaryCycleDb';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { prisma } from '@/lib/prisma';
import type { PlatformActor } from '@/lib/platform/contracts';
import { ensureDocumentType, indexGeneratedPdf } from '@/lib/platform/document/index-document';
import { formatKunMonth } from '@/lib/fnf/kun-statement';
import { stampDeterministicMetadata } from '@/lib/pdf-metadata';
import { ACCENT, embedCompanyLogo, pdfSafe, wrapToWidth } from '@/lib/letter-template';
import { loadFormView } from '@/lib/doc-templates/templates';
import type { FormSettings } from '@/lib/doc-templates/form-settings';
import { amountInWordsInr } from '@/lib/fnf/amount-in-words';
import { PUBLISHED_RUN_STATUSES, getPayslipData, type PayslipData as ReportPayslipData } from '@/lib/payslipReport';
import { fillTemplateFormFields, hasTemplateFormFields, loadTemplateWithLayout } from '@/lib/document-templates';
import { expandLayout } from '@/lib/document-template-layout';
import { fillDocumentTemplate } from '@/lib/document-template-fill';
import { computeLomMinutes } from '@/lib/attendanceCalc';
import { getApprovedPermissionMinutes, excusedMinutesFor, permissionWindowsFor } from '@/lib/permissionExcuse';
import { lomDaysByCounts } from '@/lib/lomByCounts';
import type { PayslipDisplay } from '@/lib/payroll/payslipDisplay';

const BLACK = rgb(0.15, 0.15, 0.15);
const MUTED = rgb(0.28, 0.28, 0.28);
const LINE = rgb(0.62, 0.62, 0.62);
const GRAY = rgb(0.847, 0.847, 0.847);
const WHITE = rgb(1, 1, 1);

// A4 usable width, same margins as the F&F statement.
const L = 32;
const R = 563;
const MID = 298; // earnings column | deductions column

function moneyTo(decimals: number, n: number | null | undefined): string {
  if (n == null) return '-';
  return Number(n).toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/** The company's decimal places (Masters > Payslip Display); 2 when not set. */
function moneyFor(d: PayslipData) {
  const decimals = d.display?.decimalPlaces ?? 2;
  return (n: number | null | undefined) => moneyTo(decimals, n);
}

/** A deduction's printed name — with its % of gross when the company shows it. */
function deductionLabel(d: PayslipData, x: PayslipLine): string {
  if (!d.display?.showDeductionPercent || !(d.display.gross > 0) || x.name === 'Round Off') return x.name;
  return `${x.name} (${Math.round((x.amount / d.display.gross) * 1000) / 10}%)`;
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
  /** The payroll run's status; anything but APPROVED / LOCKED prints marked DRAFT. */
  runStatus?: string;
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
  pfNumber: string | null;
  fatherName: string | null;
  dateOfJoining: string | null;
  bankAccountNo: string | null;
  bankName: string | null;
  earnings: PayslipEarningLine[];
  deductions: PayslipLine[];
  grossEarnings: number;
  fixedGross: number;
  totalDeductions: number;
  netSalary: number;
  /** Leave balances at the run's year, keyed by the KUN sample's labels (EL / CL). */
  leaveBalances: { label: string; days: number }[];
  /** Masters > Payslip Display. Absent (samples) = plain 2-decimal payslip. */
  display?: PayslipDisplay;
};

/**
 * Adapt the report-side PayslipData (what the Payslip report page + ESS
 * "My Payslips" already load) to the render shape below. One row-building
 * implementation — src/lib/payslipReport.ts — feeds every payslip PDF so
 * the archived document is identical to the one the employee downloads.
 */
export function renderDataFromReport(d: ReportPayslipData): PayslipData {
  return {
    runStatus: d.runStatus,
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
    pfNumber: d.pfNumber,
    fatherName: d.fatherName,
    dateOfJoining: d.dateOfJoining,
    bankAccountNo: d.bankAccountNo,
    bankName: d.bankName,
    earnings: d.earnings.map((e) => ({ name: e.name, actual: e.actual ?? null, amount: e.amount })),
    deductions: d.deductions.map((x) => ({ name: x.name, amount: x.amount })),
    grossEarnings: d.totalEarnings,
    fixedGross: d.fixedGross,
    totalDeductions: d.totalDeductions,
    netSalary: d.netPay,
    leaveBalances: d.leaveBalances,
    display: d.display,
  };
}

/** Load one employee's payslip for a run. Returns null when there is no line. */
export async function loadPayslip(companyId: number, runId: number, employeeId: number): Promise<PayslipData | null> {
  const run = await prisma.payrollRun.findFirst({ where: { id: runId, companyId }, select: { year: true, month: true } });
  if (!run) return null;
  const data = await getPayslipData(companyId, run.year, run.month, employeeId);
  return data ? renderDataFromReport(data) : null;
}

/** Field-name contract for fillable payslip templates: lowercased, alphanumeric only. */
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

const MONTH_NAMES_FULL = ['', 'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];

const ddmmyyyy = (d: Date) =>
  `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}`;

const isoToDdmmyyyy = (iso: string | null) => (iso && iso.length >= 10 ? `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}` : '');

/**
 * Every value a fillable payslip template may ask for, keyed by AcroForm
 * field name. Two addressing schemes exist side by side:
 *  - positional slots for blank-grid templates: earn_1_name / earn_1_fixed /
 *    earn_1_pay, ded_1_name / ded_1_amt, leave_1_label / leave_1_days
 *  - label-matched slots for templates that bake the component names into
 *    the design (e.g. a "Basic" row): earn_basic_fixed / earn_basic_pay /
 *    ded_basic_amt — the field name is the template's row label normalised.
 * Unknown field names in the PDF are simply left untouched.
 */
function payslipTemplateValues(data: PayslipData): Record<string, string> {
  const money = moneyFor(data);
  const ytd = data.display?.ytd;
  const values: Record<string, string> = {
    companyName: data.companyName,
    companyAddress: data.companyAddress,
    month: `${MONTH_NAMES_FULL[data.month] ?? data.month} - ${data.year}`,
    monthShort: formatKunMonth(data.year, data.month),
    titleLine: `PAYSLIP/TIME CARD AS PER THE RULE OF 25-B. FOR THE MONTH OF ${MONTH_NAMES_FULL[data.month] ?? data.month} - ${data.year}`,
    clBalance: (() => {
      const cl = data.leaveBalances.find((b) => b.label === 'CL');
      return cl ? `CL Balance : ${cl.days.toFixed(2)}` : '';
    })(),
    year: String(data.year),
    employeeName: data.employeeName,
    employeeCode: data.employeeCode,
    designation: data.designation ?? '',
    department: data.department ?? '',
    fatherName: data.fatherName ?? '',
    uanNumber: data.uanNumber ?? '',
    esiNumber: data.esiNumber ?? '',
    pfNumber: data.pfNumber ?? '',
    dateOfJoining: isoToDdmmyyyy(data.dateOfJoining),
    bankAccountNo: data.bankAccountNo ?? '',
    bankName: data.bankName ?? '',
    workingDays: String(data.totalWorkingDays),
    payDays: String(data.payableDays),
    lopDays: String(data.lopDays),
    fixedGross: money(data.fixedGross),
    grossEarnings: money(data.grossEarnings),
    totalDeductions: money(data.totalDeductions),
    netSalary: money(data.netSalary),
    netSalaryWords: amountInWordsInr(data.netSalary),
    generatedDate: ddmmyyyy(new Date(Date.UTC(data.year, data.month, 0))),
    ytdGross: ytd ? money(ytd.gross) : '',
    ytdNet: ytd ? money(ytd.net) : '',
    ytdPf: ytd ? money(ytd.pf) : '',
    ytdTds: ytd ? money(ytd.tds) : '',
  };
  data.earnings.forEach((e, i) => {
    const n = i + 1;
    values[`earn_${n}_name`] = e.name;
    values[`earn_${n}_fixed`] = e.actual === null ? '' : money(e.actual);
    values[`earn_${n}_pay`] = money(e.amount);
    const key = norm(e.name);
    if (key) {
      values[`earn_${key}_fixed`] = e.actual === null ? '' : money(e.actual);
      values[`earn_${key}_pay`] = money(e.amount);
    }
  });
  data.deductions.forEach((d, i) => {
    const n = i + 1;
    values[`ded_${n}_name`] = deductionLabel(data, d);
    values[`ded_${n}_amt`] = money(d.amount);
    const key = norm(d.name);
    if (key) values[`ded_${key}_amt`] = money(d.amount);
  });
  data.leaveBalances.forEach((b, i) => {
    const n = i + 1;
    values[`leave_${n}_label`] = b.label;
    values[`leave_${n}_days`] = String(b.days);
  });
  return values;
}

/** "2026-01-08" → "08-01-2026"; anything else as is. */
const dmy = (iso: string | null) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10).split('-').reverse().join('-') : iso ?? '');

/**
 * Loss-of-minutes the pay run deducted for this employee and month: the
 * approved LOM minutes (src/lib/payrollCalculation.ts). Months paid before
 * 2026-11-25 could deduct unapproved minutes; their payslips still derive them
 * per day after grace, the daily cap and approved permissions. Payroll stores only the ₹
 * amount, so the payslip derives the minutes it printed from the same data.
 */
async function lomMinutesFor(d: PayslipData): Promise<number> {
  try {
    const cycle = salaryCycle(d.year, d.month, await cycleRuleForCompany(d.companyId));
    const start = cycle.start;
    const end = cycle.endExclusive;
    const cfg = await prisma.lomConfig.findUnique({ where: { companyId: d.companyId } });
    // LOM by counts: the days cut, as minutes of an 8-hour day.
    if (cfg?.deductionMode === 'COUNTS') return Math.round((await lomDaysByCounts(d.employeeId, cycle, cfg)) * 480);
    const approved = await prisma.dailyAttendance.findMany({
      where: { employeeId: d.employeeId, date: { gte: start, lt: end }, lomApprovalStatus: 'approved', lomApprovedMinutes: { gt: 0 } },
      select: { lomApprovedMinutes: true },
    });
    if (approved.length > 0) return approved.reduce((sum, r) => sum + (r.lomApprovedMinutes ?? 0), 0);

    const lite = cfg ? { graceMinutesExempt: cfg.graceMinutesExempt, dailyLomCap: cfg.dailyLomCap } : null;
    const days = await prisma.dailyAttendance.findMany({
      where: { employeeId: d.employeeId, date: { gte: start, lt: end }, NOT: { lomApprovalStatus: { in: ['rejected', 'revoked'] } } },
      include: { shiftMaster: { select: { startTime: true, endTime: true, graceMinutes: true } } },
    });
    const excused = await getApprovedPermissionMinutes([d.employeeId], start, end);
    let minutes = 0;
    for (const day of days) {
      minutes += computeLomMinutes(Number(day.lateMinutes ?? 0), Number(day.earlyOutMinutes ?? 0), day.shiftMaster, lite, excusedMinutesFor(excused, d.employeeId, day.date), day.workingMinutes, permissionWindowsFor(excused, d.employeeId, day.date));
    }
    return minutes;
  } catch {
    return 0;
  }
}

/** Payslip data keyed by document-template field source (document-placeholder-sources.ts). */
function payslipSourceValues(d: PayslipData, lomMinutes = 0, cycleRule: CycleRule | null = null): Record<string, string> {
  const money = moneyFor(d);
  const ytd = d.display?.ytd;
  const monthName = new Date(Date.UTC(d.year, d.month - 1, 1)).toLocaleString('en-IN', { month: 'long', timeZone: 'UTC' }).toUpperCase();
  const periodEnd = salaryCycle(d.year, d.month, cycleRule).end;
  const lom = d.deductions.find((x) => /loss of min|\blom\b/i.test(x.name));
  // Leave in Credit has two cells: every leave type with its balance, split between them
  // ("CL 6" | "EL 12"; with more types each cell carries several: "CL 6, SL 4" | "EL 12, CO 1").
  const days = (n: number) => String(Math.round(n * 100) / 100);
  const balances = d.leaveBalances.map((b) => `${b.label} ${days(b.days)}`);
  const half = Math.ceil(balances.length / 2);
  const leaveCells = [balances.slice(0, half).join(', '), balances.slice(half).join(', ')];
  return {
    'payslip.month': `${monthName} ${d.year}`,
    'payslip.title': `PAYSLIP FOR THE MONTH OF ${monthName} ${d.year}`,
    // The pay period's last day, not today — the same payslip must stay byte-identical.
    'payslip.generated': periodEnd.toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' }),
    'person.name': d.employeeName,
    'person.code': d.employeeCode,
    'person.department': d.department ?? '',
    'person.designation': d.designation ?? '',
    // A {{date_of_joining}} placeholder auto-maps to the shared person.joinDate
    // source (the letters use it), so the payslip must supply it too.
    'person.joinDate': dmy(d.dateOfJoining),
    'payslip.uan': d.uanNumber ?? '-',
    'payslip.esi': d.esiNumber ?? '-',
    'payslip.pf': d.pfNumber ?? '-',
    'payslip.nodw': String(d.totalWorkingDays),
    'payslip.nopl': String(d.payableDays),
    'payslip.noph': '-',
    'payslip.lop': String(d.lopDays),
    // Minutes lost (what the header cell means) — the ₹ deduction stays in the deductions table.
    'payslip.lom': lom ? String(lomMinutes) : '0',
    'payslip.doj': dmy(d.dateOfJoining),
    'payslip.father': d.fatherName ?? '-',
    'payslip.bankAccount': d.bankAccountNo ?? '-',
    'payslip.bankName': d.bankName ?? '-',
    // Sum of the Fixed (Rs) column — the salary structure. d.fixedGross is what payroll
    // stored after loss-of-pay, i.e. the earned amount, not the structure.
    'payslip.fixedTotal': money(d.earnings.reduce((sum, e) => sum + (e.actual ?? 0), 0)),
    'payslip.grossTotal': money(d.grossEarnings),
    'payslip.dedTotal': money(d.totalDeductions),
    // Plain figure: designs print their own "Rs." before {{netSalary}} (the
    // reference template does), so a prefixed value came out as "Rs. Rs. …".
    'payslip.net': money(d.netSalary),
    'payslip.netWords': amountInWordsInr(d.netSalary),
    // A design with a CL cell and an EL cell of its own: just the days.
    'payslip.clBalance': (() => { const b = d.leaveBalances.find((x) => x.label === 'CL'); return b ? days(b.days) : '-'; })(),
    'payslip.elBalance': (() => { const b = d.leaveBalances.find((x) => x.label === 'EL'); return b ? days(b.days) : '-'; })(),
    'payslip.leave1': leaveCells[0] || '-',
    'payslip.leave2': leaveCells[1] || '',
    'payslip.ytdGross': ytd ? money(ytd.gross) : '-',
    'payslip.ytdNet': ytd ? money(ytd.net) : '-',
    'payslip.ytdPf': ytd ? money(ytd.pf) : '-',
    'payslip.ytdTds': ytd ? money(ytd.tds) : '-',
  };
}

/**
 * The payslip PDF. A payslip from a run that isn't approved or locked yet is
 * marked "DRAFT — payroll not approved" on every page, so a pre-approval copy
 * HR prints can never pass for the final one.
 */
export async function generatePayslipPdf(data: PayslipData, opts: { settings?: FormSettings | null } = {}): Promise<Uint8Array> {
  const pdf = await renderPayslipPdf(data, opts);
  if (!data.runStatus || PUBLISHED_RUN_STATUSES.includes(data.runStatus)) return pdf;
  try {
    const doc = await PDFDocument.load(pdf);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const text = `DRAFT — payroll not approved (${data.runStatus})`;
    for (const page of doc.getPages()) {
      const { width, height } = page.getSize();
      const size = 11;
      page.drawText(text, { x: (width - bold.widthOfTextAtSize(text, size)) / 2, y: height - 18, size, font: bold, color: rgb(0.8, 0.1, 0.1) });
    }
    return doc.save();
  } catch {
    return pdf;
  }
}

async function renderPayslipPdf(data: PayslipData, opts: { settings?: FormSettings | null } = {}): Promise<Uint8Array> {
  const money = moneyFor(data);
  // The company's own payslip design with fields (Admin → Document Templates),
  // filled; null = none uploaded → the layouts below.
  const filled = await fillDocumentTemplate(data.companyId, 'PAYSLIP', payslipSourceValues(data, await lomMinutesFor(data), await cycleRuleForCompany(data.companyId)), {
    tables: {
      'payslip.earnings': data.earnings.map((e) => [e.name, e.actual === null ? '' : money(e.actual), money(e.amount)]),
      'payslip.deductions': data.deductions.map((x) => [deductionLabel(data, x), money(x.amount)]),
    },
    meta: {
      anchor: new Date(Date.UTC(data.year, data.month - 1, 1)),
      title: `Payslip ${data.employeeCode} ${data.year}-${String(data.month).padStart(2, '0')}`,
    },
  });
  if (filled) return filled;

  // Company-uploaded skeleton (Admin → Document Templates): the uploaded PDF
  // supplies the header branding + footer/sign-off band, and we draw only the
  // data regions on top. Anything that goes wrong with the upload falls back
  // to the built-in layout — a broken template must never break payroll.
  const loaded = await loadTemplateWithLayout(data.companyId, 'PAYSLIP');
  const templateBytes = loaded?.bytes ?? null;
  const layout = loaded?.layout ?? null;
  let doc: PDFDocument;
  let page: PDFPage;
  let usingTemplate = false;
  if (templateBytes) {
    try {
      doc = await PDFDocument.load(templateBytes);
      page = doc.getPages()[0] ?? doc.addPage([595.28, 841.89]);
      usingTemplate = true;
    } catch {
      doc = await PDFDocument.create();
      page = doc.addPage([595.28, 841.89]);
    }
  } else {
    doc = await PDFDocument.create();
    page = doc.addPage([595.28, 841.89]);
  }
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const logoImg = usingTemplate ? null : await embedCompanyLogo(doc, data.companyId);

  // Anchored to the pay period so identical payslip data always produces
  // identical bytes — see pdf-metadata.ts for why this matters.
  stampDeterministicMetadata(doc, {
    anchor: new Date(Date.UTC(data.year, data.month - 1, 1)),
    title: `Payslip ${data.employeeCode} ${data.year}-${String(data.month).padStart(2, '0')}`,
  });

  // Fillable-form mode: when the uploaded template carries AcroForm fields it
  // owns the whole page — every label, box and line is painted by the upload,
  // so nothing is drawn here; only the named field values are injected.
  if (usingTemplate && hasTemplateFormFields(doc)) {
    await fillTemplateFormFields(doc, payslipTemplateValues(data));
    // useObjectStreams:false — a plain page tree is friendlier to older
    // viewers and text-extraction tooling than pdf-lib's default streams.
    return doc.save({ useObjectStreams: false });
  }

  // Admin-drawn layout (visual editor) for a flat/image upload: the PDF already
  // paints every label and grid line, so only the values are written into the
  // cells the admin placed. No layout saved yet -> skeleton mode below.
  if (usingTemplate && layout) {
    const tFont = await doc.embedFont(StandardFonts.TimesRoman);
    const tBold = await doc.embedFont(StandardFonts.TimesRomanBold);
    const values = payslipTemplateValues(data);
    for (const cell of expandLayout(layout)) {
      if (cell.cover) page.drawRectangle({ x: cell.x, y: cell.y, width: cell.w, height: cell.h, color: WHITE });
      const text = values[cell.name];
      if (!text?.trim()) continue;
      const f = cell.bold ? tBold : tFont;
      let size = cell.size ?? 8;
      while (size > 5 && f.widthOfTextAtSize(text, size) > cell.w - 4) size -= 0.5;
      const w = f.widthOfTextAtSize(text, size);
      const x = cell.align === 'right' ? cell.x + cell.w - w - 2 : cell.align === 'center' ? cell.x + (cell.w - w) / 2 : cell.x + 2;
      page.drawText(text, { x, y: cell.y + (cell.h - size) / 2 + size * 0.15, size, font: f, color: BLACK });
    }
    return doc.save({ useObjectStreams: false });
  }

  // The company's form settings (Document Templates → Payslip): title, labels,
  // hidden rows, note, footer note — the built-in layout below only.
  const v = await loadFormView(data.companyId, 'PAYSLIP', opts.settings);
  const T = v.label;

  let y = 812;

  // ── Header ────────────────────────────────────────────────────────────────
  // Skipped when an uploaded template supplies the branding band — the admin
  // owns everything in the top strip; only the y offset is kept so the data
  // grid still starts at the same place.
  const hHeader = 62;
  if (!usingTemplate) {
    page.drawRectangle({ x: L, y: y - hHeader, width: R - L, height: hHeader, color: WHITE, borderColor: LINE, borderWidth: 0.6 });
    // Company Branding logo on the left, company name + address + contacts
    // right-aligned beside it; the title row runs full width underneath.
    const bandTop = y - 4;
    const bandH = 44;
    let logoW = 0;
    if (logoImg) {
      const scale = Math.min(90 / logoImg.width, bandH / logoImg.height);
      logoW = logoImg.width * scale;
      const logoH = logoImg.height * scale;
      page.drawImage(logoImg, { x: L + 8, y: bandTop - (bandH + logoH) / 2, width: logoW, height: logoH });
    }
    const textW = R - L - 16 - (logoW ? logoW + 14 : 0);
    let nameSize = 16;
    while (nameSize > 10 && bold.widthOfTextAtSize(data.companyName, nameSize) > textW) nameSize -= 0.5;
    right(page, bold, clipped(bold, data.companyName, nameSize, textW), R - 8, y - 18, nameSize);
    // An address saved on several lines is one line here.
    const address = data.companyAddress.split(/\s*[\r\n]+\s*/).filter((s) => s && s !== data.companyName).join(', ');
    if (address) right(page, font, clipped(font, address, 8, textW), R - 8, y - 31, 8, MUTED);
    const contactLine = [data.companyPhone, data.companyEmail].filter(Boolean).join('  ·  ');
    if (contactLine) right(page, font, clipped(font, contactLine, 8, textW), R - 8, y - 42, 8, MUTED);
    // The Factories Act heading the client's own payslip carries.
    page.drawText(pdfSafe(v.title('PAYSLIP / TIME CARD AS PER RULE 103-B')), { x: L + 8, y: y - 56, size: 10, font: bold, color: BLACK });
    right(page, bold, `FOR THE MONTH ${formatKunMonth(data.year, data.month).toUpperCase()}`, R - 8, y - 56, 10);
    page.drawLine({ start: { x: L, y: y - hHeader }, end: { x: R, y: y - hHeader }, thickness: 1, color: ACCENT });
  }
  y -= hHeader;

  // ── Employee / attendance grid ────────────────────────────────────────────
  // Two columns, each without the rows the company hid; the rows close up.
  const leftCol: [string, string][] = ([
    ['Name', data.employeeName],
    ['Emp ID', data.employeeCode],
    ['UAN No', data.uanNumber ?? '—'],
    ['ESI No', data.esiNumber ?? '—'],
    ['Father Name', data.fatherName ?? '—'],
  ] as [string, string][]).filter(([l]) => v.shows(l));
  const rightCol: [string, string][] = ([
    ['Working days', String(data.totalWorkingDays)],
    ['Pay days', String(data.payableDays)],
    ['LOP days', String(data.lopDays)],
    ['Designation', data.designation ?? '—'],
    ['Department', data.department ?? '—'],
  ] as [string, string][]).filter(([l]) => v.shows(l));
  for (let i = 0; i < Math.max(leftCol.length, rightCol.length); i++) {
    const [l1, v1] = leftCol[i] ?? ['', ''];
    const [l2, v2] = rightCol[i] ?? ['', ''];
    page.drawRectangle({ x: L, y: y - 15, width: R - L, height: 15, borderColor: LINE, borderWidth: 0.6 });
    if (l1) page.drawText(pdfSafe(T(l1)), { x: L + 4, y: y - 11, size: 8, font, color: MUTED });
    if (l1) page.drawText(clipped(bold, v1, 8, 150), { x: L + 110, y: y - 11, size: 8, font: bold, color: BLACK });
    if (l2) page.drawText(pdfSafe(T(l2)), { x: MID + 30, y: y - 11, size: 8, font, color: MUTED });
    if (l2) right(page, bold, clipped(bold, v2, 8, 120), R - 6, y - 11, 8);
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
  const showActual = v.shows('Actual (Rs)');
  page.drawText(pdfSafe(T('Earnings')), { x: L + 6, y: y - 12, size: 9, font: bold, color: BLACK });
  if (showActual) right(page, bold, pdfSafe(T('Actual (Rs)')), eActX, y - 12, 8.5);
  right(page, bold, pdfSafe(T('Earnings (Rs)')), eErnX, y - 12, 8.5);
  page.drawRectangle({ x: MID, y: y - bandH, width: R - MID, height: bandH, color: GRAY, borderColor: LINE, borderWidth: 0.6 });
  page.drawText(pdfSafe(T('Deductions')), { x: MID + 6, y: y - 12, size: 9, font: bold, color: BLACK });
  right(page, bold, pdfSafe(T('Amount')), R - 6, y - 12, 9);
  y -= bandH;

  // Leave-in-credit rows ride under the deductions, aligned with them.
  const leaveRows = data.leaveBalances.length && v.shows('Leave In Credit') ? 1 + data.leaveBalances.length : 0;
  const dedRows = data.deductions.length + leaveRows;
  const rows = Math.max(data.earnings.length, dedRows);
  const rowH = 14;
  for (let i = 0; i < rows; i++) {
    page.drawRectangle({ x: L, y: y - rowH, width: MID - L, height: rowH, borderColor: LINE, borderWidth: 0.4 });
    page.drawRectangle({ x: MID, y: y - rowH, width: R - MID, height: rowH, borderColor: LINE, borderWidth: 0.4 });
    const e = data.earnings[i];
    if (e) {
      page.drawText(clipped(font, e.name, 8, 110), { x: L + 6, y: y - 10, size: 8, font, color: BLACK });
      if (!showActual) {
        // the company hid the fixed-structure column
      } else if (e.actual !== null) right(page, font, money(e.actual), eActX, y - 10, 8);
      else page.drawText('—', { x: eActX - 8, y: y - 10, size: 8, font, color: MUTED });
      right(page, font, money(e.amount), eErnX, y - 10, 8);
    }
    const d = data.deductions[i];
    if (d) {
      page.drawText(clipped(font, deductionLabel(data, d), 8, 170), { x: MID + 6, y: y - 10, size: 8, font, color: BLACK });
      right(page, font, money(d.amount), R - 6, y - 10, 8);
    } else if (i === data.deductions.length && leaveRows) {
      page.drawText(pdfSafe(T('Leave In Credit')), { x: MID + 6, y: y - 10, size: 8, font: bold, color: BLACK });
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
  page.drawText(pdfSafe(T('Total')), { x: L + 6, y: y - 12, size: 9, font: bold, color: BLACK });
  if (showActual) right(page, bold, money(data.earnings.reduce((sum, e) => sum + (e.actual ?? 0), 0)), eActX, y - 12, 8.5);
  right(page, bold, money(data.grossEarnings), eErnX, y - 12, 8.5);
  page.drawRectangle({ x: MID, y: y - bandH, width: R - MID, height: bandH, color: GRAY, borderColor: LINE, borderWidth: 0.6 });
  page.drawText(pdfSafe(T('Total Deductions')), { x: MID + 6, y: y - 12, size: 9, font: bold, color: BLACK });
  right(page, bold, money(data.totalDeductions), R - 6, y - 12, 9);
  y -= bandH;

  y -= 12;
  const netH = 22;
  page.drawRectangle({ x: L, y: y - netH, width: R - L, height: netH, color: WHITE, borderColor: LINE, borderWidth: 0.8 });
  page.drawText(pdfSafe(T('Net Salary')), { x: L + 8, y: y - 15, size: 11, font: bold, color: BLACK });
  right(page, bold, money(data.netSalary), R - 8, y - 15, 12);
  y -= netH;

  y -= 14;
  if (v.shows('Amount in words:')) {
    page.drawText(pdfSafe(T('Amount in words:')), { x: L, y, size: 8, font, color: MUTED });
    for (const line of wrapToWidth(font, amountInWordsInr(data.netSalary), 8.5, R - L - 74)) {
      page.drawText(line, { x: L + 74, y, size: 8.5, font: bold, color: BLACK });
      y -= 11;
    }
  }
  // Year to date and the TDS working, when the company shows them.
  const boxes: { title: string; cells: [string, string][] }[] = [];
  const { ytd, tax } = data.display ?? {};
  if (ytd) {
    boxes.push({
      title: `Year to date (${ytd.label})`,
      cells: [['Gross', money(ytd.gross)], ['PF', money(ytd.pf)], ['ESI', money(ytd.esi)], ['PT', money(ytd.pt)], ['TDS', money(ytd.tds)], ['Net', money(ytd.net)]],
    });
  }
  if (tax) {
    boxes.push({
      title: `Tax (TDS) ${tax.regime ? `- ${tax.regime} regime` : ''}`.trim(),
      cells: [
        ...(tax.declared === null ? [] : ([['Declared', money(tax.declared)], ['HRA exempt', money(tax.hra)], ['Other income', money(tax.otherIncome)]] as [string, string][])),
        ['TDS this month', money(tax.tdsThisMonth)],
        ['TDS this year', money(tax.tdsYear)],
      ],
    });
  }
  for (const box of boxes) {
    const h = 40;
    if (y - h - 6 < 100) break;
    y -= 4;
    page.drawRectangle({ x: L, y: y - h, width: R - L, height: h, borderColor: LINE, borderWidth: 0.6 });
    page.drawText(pdfSafe(box.title), { x: L + 6, y: y - 11, size: 8, font: bold, color: BLACK });
    const w = (R - L) / box.cells.length;
    box.cells.forEach(([label, value], i) => {
      page.drawText(pdfSafe(label), { x: L + 6 + i * w, y: y - 23, size: 7, font, color: MUTED });
      page.drawText(clipped(bold, value, 8, w - 8), { x: L + 6 + i * w, y: y - 34, size: 8, font: bold, color: BLACK });
    });
    y -= h + 4;
  }
  // The company's own note, above the sign-off.
  if (v.note && !usingTemplate) {
    y -= 6;
    for (const line of wrapToWidth(font, v.note, 8, R - L).slice(0, 4)) {
      if (y < 100) break;
      page.drawText(line, { x: L, y, size: 8, font, color: BLACK });
      y -= 10;
    }
  }

  // ── Footer: the acknowledgement + seal/signature block the client's payslip
  // carries. Skipped under an uploaded template — the bottom band is the
  // admin's own sign-off design.
  if (!usingTemplate) {
    page.drawLine({ start: { x: L, y: 92 }, end: { x: R, y: 92 }, thickness: 0.4, color: LINE });
    if (v.shows('Received payment as per Form 25B')) page.drawText(pdfSafe(T('Received payment as per Form 25B')), { x: L, y: 80, size: 8, font: bold, color: BLACK });
    if (v.shows('Seal Of the Company')) page.drawText(pdfSafe(T('Seal Of the Company')), { x: L + 180, y: 64, size: 8, font, color: MUTED });
    if (v.shows('Signature Of Employee')) right(page, font, pdfSafe(T('Signature Of Employee')), R - 8, 64, 8, MUTED);
    const footer = v.footerNote || 'This is a computer-generated payslip and does not require a signature.';
    page.drawText(wrapToWidth(font, footer, 7.5, R - L)[0] ?? '', { x: L, y: 48, size: 7.5, font, color: MUTED });
  }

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
