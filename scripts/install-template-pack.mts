/**
 * Installs the SUKI document template pack (Admin → Document Templates) with a
 * hand-checked field map for every design, so each download prints every value.
 *
 *   npx tsx --tsconfig tsconfig.json scripts/install-template-pack.mts "<folder of the PDFs>"            # check only
 *   npx tsx --tsconfig tsconfig.json scripts/install-template-pack.mts "<folder of the PDFs>" --apply    # install
 *   … --company 1   (default 1)
 *   … --force       also replace a document whose active version was uploaded after the pack
 *
 * The folder is the "HRMS TEMPLATE PDF NEW" export (2026-11-10): one PDF per
 * document, the appointment order as four one-page files (merged here, in
 * order).
 *
 * ⚠ Run it where the app serves its uploads from. The database can be shared
 * between machines (this Mac and hrms.sukierp.com both use suki_hrms) while
 * each keeps its own uploads/ folder: installing on one machine makes versions
 * active that the other cannot open. On --apply each PDF is stored under uploads/document-templates/<company>/
 * and becomes the active version of its document type (older versions stay,
 * inactive — re-activate one on the admin page to roll back).
 *
 * The map starts from the upload auto-detection (document-aware) and then
 * fixes what a design cannot say by itself: one placeholder used for several
 * values ({{Date}} = start and end, {{Amount}} = monthly and annual), sample
 * text typed into the design ("Sr. Engineer", "04.06.2024"), the bank /
 * payslip / F&F row tables and where the pass QR code goes.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { prisma } from '../src/lib/prisma';
import { deleteStoredFile, saveUploadedFile } from '../src/lib/file-storage';
import { scanTemplate, type TemplateScan } from '../src/lib/document-placeholders';
import { detectTemplateFields } from '../src/lib/letters/letter-template-fill';
import { FIXED_SOURCE, MANUAL_SOURCE, LOGO_SOURCE, isKnownSource, placeholderKey, type TemplateField } from '../src/lib/document-placeholder-sources';

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith('--'));
const apply = args.includes('--apply');
const companyId = Number(args[args.indexOf('--company') + 1]) || 1;
/** Replace a newer upload someone made on the admin page (otherwise that document is skipped). */
const force = args.includes('--force');
if (!dir) {
  console.error('Usage: scripts/install-template-pack.mts "<folder of the PDFs>" [--apply] [--company 1]');
  process.exit(1);
}

// ── field builders ─────────────────────────────────────────────────────────

type Opts = Partial<TemplateField>;
const k = (label: string) => placeholderKey(label);
/** A {{placeholder}} (or one occurrence / line of it) filled from a source. */
const P = (label: string, source: string, o: Opts = {}): TemplateField => ({
  key: o.key ?? k(label), label: o.label ?? label, source, editable: true, placeholder: k(label), ...o,
});
/** Sample text in the design replaced by a value. */
const M = (text: string, source: string, lineIds: string[], o: Opts = {}): TemplateField => ({
  key: o.key ?? `m_${k(text).slice(0, 40)}_${lineIds.join('_')}`, label: o.label ?? text, source, editable: true, match: text, lineIds, ...o,
});
/** Fixed text (or nothing) in place of a placeholder / sample text. */
const FIX = (f: TemplateField, text: string): TemplateField => ({ ...f, source: FIXED_SOURCE, fixed: text, editable: false, hidden: true });

type Table = { source: string; rows: string[][]; aligns?: ('left' | 'right')[]; fit?: NonNullable<TemplateField['table']>['fit']; color?: [number, number, number] };
type Spec = {
  docType: string;
  files: string[];
  /** Auto-detected fields to drop (by key). */
  drop?: string[];
  /** Changes to auto-detected fields (by key). */
  set?: Record<string, Opts>;
  add?: TemplateField[] | ((scan: TemplateScan) => TemplateField[]);
  tables?: Table[];
};

const AMOUNT_LINES = (pairs: [string, string, string, string][]) =>
  pairs.flatMap(([ph, monthLine, yearLine, base]) => [
    P(ph, `salary.${base}Monthly`, { key: `${base}_monthly`, label: `${base} — monthly`, lineIds: [monthLine], color: INK }),
    P(ph, `salary.${base}Yearly`, { key: `${base}_yearly`, label: `${base} — yearly`, lineIds: [yearLine], color: INK }),
  ]);

const SUKI_CIN = 'U72400TN2010PTC078545';
const SUKI_OFFICE = 'Plot A, No. 9, Prasanth Colony 3rd Street, Thirumalai Nagar, Sembakkam, Tambaram, Chennai, Tamil Nadu 600073, India.';
/** Values print dark where the design's sample is a grey placeholder. */
const INK: [number, number, number] = [26, 26, 26];
const SUKI_WEB = 'www.sukisoft.com';
const PACK = 'Template pack 2026-11-10 (scripts/install-template-pack.mts)';

const SPECS: Spec[] = [
  {
    docType: 'OFFER_LETTER',
    files: ['Offer letter — consolidated A4.pdf'],
    drop: ['amount'],
    set: {
      date: { source: 'person.joinMonth', label: 'Joining month' },
      year: { source: 'person.joinYear', label: 'Joining year' },
      company_cin: { source: FIXED_SOURCE, fixed: SUKI_CIN, editable: false },
      company_website: { source: FIXED_SOURCE, fixed: SUKI_WEB, editable: false },
      // The letterhead's address (the company master's address differs).
      registered_office_address: { source: FIXED_SOURCE, fixed: SUKI_OFFICE, editable: false },
    },
    add: [
      ...AMOUNT_LINES([
        ['amount', 'p0-l35', 'p0-l36', 'basic'],
        ['amount', 'p0-l39', 'p0-l40', 'hra'],
        ['amount', 'p0-l43', 'p0-l44', 'conveyance'],
        ['amount', 'p0-l46', 'p0-l47', 'special'],
        ['amount', 'p0-l49', 'p0-l50', 'other'],
        ['amount', 'p0-l53', 'p0-l54', 'employerPf'],
        ['amount', 'p0-l57', 'p0-l58', 'healthInsurance'],
      ]),
      P('amount', 'salary.monthlyCtc', { key: 'ctc_monthly', label: 'Total CTC — monthly', lineIds: ['p0-l61'], color: INK, bold: true }),
      P('amount', 'salary.annualCtc', { key: 'ctc_yearly', label: 'Total CTC — yearly', lineIds: ['p0-l62'], color: INK, bold: true }),
    ],
  },
  {
    docType: 'APPOINTMENT_LETTER',
    files: ['appointment order.pdf', 'appointment order-1.pdf', 'appointment order-2.pdf', 'appointment order-3.pdf'],
    drop: ['amount'],
    set: { date: { source: 'person.joinDate', label: 'Date of joining' } },
    add: (scan) => [
      P('Amount', 'salary.monthlyCtc', { key: 'monthly_salary', label: 'Monthly salary', lineIds: ['p0-l11'], prefix: 'Rs. ' }),
      P('Amount', 'salary.annualCtc', { key: 'annual_ctc', label: 'Annual CTC', lineIds: ['p0-l12'], prefix: 'Rs. ' }),
      M('Engineer - Quality', 'person.designation', ['p0-l9'], { key: 'designation', label: 'Designation' }),
      M('to.', 'letter.reportingManager', ['p0-l13'], { key: 'reporting_manager', label: 'Reporting manager', prefix: 'to ', suffix: '.' }),
      M('Six Months', 'letter.probation', ['p0-l23'], { key: 'probation', label: 'Probation period' }),
      // Four one-page exports: "Page 1 of 1" on each becomes "Page n of 4".
      ...scan.lines
        .filter((l) => l.text.trim() === 'Page 1 of 1')
        .map((l) => FIX(M('Page 1 of 1', FIXED_SOURCE, [l.id], { key: `page_${l.page + 1}` }), `Page ${l.page + 1} of ${scan.pages.length}`)),
    ],
  },
  {
    docType: 'BONAFIDE',
    files: ['bonafied letter.pdf'],
    set: { name: { source: 'person.fatherName', label: "Father's name" }, date: { source: 'person.joinDate', label: 'Date of joining' } },
    add: [
      M('Assistant Manager - Engineering & Projects', 'person.designation', ['p0-l9'], { key: 'designation', label: 'Designation' }),
      M('applying for a Housing loan', 'letter.purpose', ['p0-l10'], { key: 'purpose', label: 'Purpose' }),
      M('Srimath Narayanan', 'person.name', ['p0-l11'], { key: 'name_in_text', label: 'Employee name (closing line)' }),
      M('son of', 'person.sonDaughter', ['p0-l8'], { key: 'son_daughter', label: 'son / daughter', suffix: ' of' }),
    ],
  },
  {
    docType: 'CONFIRMATION',
    files: ['confirmation letter.pdf'],
    set: { date: { source: 'letter.effectiveDate', label: 'Confirmed with effect from' } },
    add: [M('Development', 'person.department', ['p0-l13'], { key: 'department_in_text', label: 'Department (body)' })],
  },
  {
    docType: 'DESIGNATION_CHANGE',
    files: ['designation change letter.pdf'],
    set: { date: { source: 'letter.effectiveDate', label: 'Effective date' } },
    add: [
      M('HR Trainee', 'letter.previousDesignation', ['p0-l14'], { key: 'previous_designation', label: 'Previous designation' }),
      M('Junior Executive – HR & Admin', 'person.designation', ['p0-l14'], { key: 'new_designation', label: 'New designation' }),
    ],
  },
  {
    docType: 'INTERNAL_TRANSFER',
    files: ['Internal Job Transfer Letter.pdf'],
    set: { date: { source: 'letter.effectiveDate', label: 'Effective date' } },
    add: [
      M('Costing & Estimation', 'letter.previousDepartment', ['p0-l13'], { key: 'previous_department', label: 'Previous department' }),
      M('Management Representative', 'person.department', ['p0-l14', 'p0-l17'], { key: 'new_department', label: 'New department' }),
      M('Trainee - MR', 'person.designation', ['p0-l16'], { key: 'new_designation', label: 'New designation' }),
    ],
  },
  {
    docType: 'INTERNSHIP_ACCEPTANCE',
    files: ['Internship Acceptance Letter.pdf'],
    drop: ['date'],
    add: [
      P('Date', 'letter.effectiveDate', { key: 'internship_start', label: 'Internship start date', lineIds: ['p0-l12'], nth: 1 }),
      P('Date', 'letter.lastWorkingDay', { key: 'internship_end', label: 'Internship end date', lineIds: ['p0-l12'], nth: 2 }),
      M('Finance', 'person.department', ['p0-l11', 'p0-l13'], { key: 'department', label: 'Department' }),
      M('Suki Software Solutions', 'company.name', ['p0-l13'], { key: 'company_in_text', label: 'Company name (body)' }),
    ],
  },
  {
    docType: 'INTERNSHIP_COMPLETION',
    files: ['Internship Completion Letter.pdf'],
    drop: ['date'],
    add: [
      P('Date', 'letter.effectiveDate', { key: 'internship_start', label: 'Internship start date', lineIds: ['p0-l8'] }),
      P('Date', 'letter.lastWorkingDay', { key: 'internship_end', label: 'Internship end date', lineIds: ['p0-l9'] }),
      M('his', 'person.hisHer', ['p0-l9'], { key: 'pronoun_his', label: 'his / her' }),
    ],
  },
  {
    docType: 'PROMOTION',
    files: ['Promotion Letter.pdf'],
    drop: ['department', 'date'],
    add: [
      M('Sr. Engineer', 'letter.previousDesignation', ['p0-l7'], { key: 'previous_designation', label: 'Previous designation' }),
      P('Department', 'person.department', { key: 'department', label: 'Department', lineIds: ['p0-l7', 'p0-l14', 'p0-l16'] }),
      P('Department', 'person.designation', { key: 'new_designation', label: 'New designation', lineIds: ['p0-l10'] }),
      P('Department', 'letter.reportingManager', { key: 'reporting_manager', label: 'Reports to', lineIds: ['p0-l17'] }),
      P('Date', 'letter.effectiveDate', { key: 'effective_date', label: 'Effective date', lineIds: ['p0-l10'] }),
      FIX(M(' – In charges – Milling / Turning', FIXED_SOURCE, ['p0-l10'], { key: 'x_sample_role' }), ''),
      FIX(M(' – In charges', FIXED_SOURCE, ['p0-l16'], { key: 'x_sample_role_2' }), ''),
      FIX(M('Manager – ', FIXED_SOURCE, ['p0-l17'], { key: 'x_sample_manager' }), ''),
    ],
  },
  {
    docType: 'COMPANY_RELIEVING',
    files: ['relieving letter.pdf'],
    add: [
      M('2056', 'person.code', ['p0-l7'], { key: 'employee_code', label: 'Employee code' }),
      M('Suki Software Solutions', 'company.name', ['p0-l7'], { key: 'company_in_text', label: 'Company name (body)' }),
      M('04.06.2024', 'person.joinDate', ['p0-l7'], { key: 'join_date', label: 'Date of joining' }),
      M('Jr. Executive – HR &', 'person.designation', ['p0-l7'], { key: 'designation_joined', label: 'Designation', suffix: '.' }),
      FIX(M('Admin. ', FIXED_SOURCE, ['p0-l8'], { key: 'x_sample_admin' }), ''),
      M('17.03.2026', 'letter.lastWorkingDay', ['p0-l9'], { key: 'last_working_day', label: 'Relieved on' }),
      M('Jr. Executive – HR & Admin', 'person.designation', ['p0-l10'], { key: 'designation_left', label: 'Designation at leaving' }),
      M('He', 'person.heShe', ['p0-l8'], { key: 'pronoun_he', label: 'He / She' }),
      M('his', 'person.hisHer', ['p0-l8', 'p0-l9', 'p0-l11'], { key: 'pronoun_his', label: 'his / her' }),
      M(' he ', 'person.heSheLower', ['p0-l10'], { key: 'pronoun_he_lower', label: 'he / she', prefix: ' ', suffix: ' ' }),
      M('him', 'person.himHer', ['p0-l11'], { key: 'pronoun_him', label: 'him / her' }),
    ],
  },
  {
    docType: 'SERVICE_LETTER',
    files: ['service certificate.pdf'],
    drop: ['date'],
    set: {
      reason: { source: 'letter.purpose', label: 'Reason for leaving' },
      conduct: { source: FIXED_SOURCE, fixed: 'Good', editable: true, label: 'Conduct' },
    },
    add: [
      P('Date', 'person.joinDate', { key: 'join_date', label: 'Date of joining', lineIds: ['p0-l18'] }),
      P('Date', 'letter.lastWorkingDay', { key: 'leaving_date', label: 'Date of leaving', lineIds: ['p0-l20'] }),
    ],
  },
  {
    docType: 'SHOW_CAUSE',
    files: ['show cause notice.pdf'],
    add: [
      M('1304', 'person.code', ['p0-l9'], { key: 'employee_code', label: 'Employee ID' }),
      M('CNC Operator', 'person.designation', ['p0-l10'], { key: 'designation', label: 'Designation' }),
      M('Production', 'person.department', ['p0-l11'], { key: 'department', label: 'Department' }),
      M('24th Dec 2025 to 6th Jan 2026', 'letter.absencePeriod', ['p0-l14'], { key: 'absence_period', label: 'Absence period' }),
      M('13th Jan 2026', 'letter.explanationDeadline', ['p0-l16'], { key: 'reply_by', label: 'Explanation due by' }),
    ],
  },
  {
    docType: 'WARNING_LETTER',
    files: ['Warning letter.pdf'],
    set: {
      month: { source: MANUAL_SOURCE, label: 'Month of absence' },
      date: { source: 'letter.absencePeriod', label: 'Absence dates' },
      no_of_days: { source: MANUAL_SOURCE, label: 'No. of days' },
    },
    // The design's footer says "Show Cause Notice".
    add: [FIX(M('Show Cause Notice', FIXED_SOURCE, ['p0-l32'], { key: 'x_footer' }), 'Warning Letter')],
  },
  {
    docType: 'INCREMENT_LETTER',
    files: ['salary increment.pdf'],
    drop: ['amount', 'amount_monthly', 'amount_yearly', 'total_amount_monthly', 'total_amount_yearly'],
    set: {
      address_line_3: { source: 'person.city', label: 'City' },
      contact_number: { source: 'person.phone', label: 'Contact number' },
      years: { source: 'person.completedYears', label: 'Completed years', suffix: ' years' },
      date: { source: 'letter.effectiveDate', label: 'Increase effective from' },
    },
    add: [
      P('Amount', 'salary.annualIncrease', { key: 'annual_increase', label: 'Increase per annum', prefix: 'Rs. ' }),
      ...([
        ['p0-l25', 'p0-l26', 'basic'],
        ['p0-l28', 'p0-l29', 'hra'],
        ['p0-l31', 'p0-l32', 'special'],
        ['p0-l34', 'p0-l35', 'conveyance'],
        ['p0-l37', 'p0-l38', 'other'],
        ['p0-l40', 'p0-l41', 'employerPf'],
        ['p0-l43', 'p0-l44', 'healthInsurance'],
        ['p0-l46', 'p0-l47', 'termInsurance'],
      ] as const).flatMap(([m, y, base]) => [
        P('Amount Monthly', `salary.${base}Monthly`, { key: `${base}_monthly`, label: `${base} — monthly`, lineIds: [m] }),
        P('Amount yearly', `salary.${base}Yearly`, { key: `${base}_yearly`, label: `${base} — yearly`, lineIds: [y] }),
      ]),
      P('Total Amount Monthly', 'salary.monthlyCtc', { key: 'ctc_monthly', label: 'CTC — monthly' }),
      P('Total Amount yearly', 'salary.annualCtc', { key: 'ctc_yearly', label: 'CTC — yearly' }),
      M('3,00,000', 'salary.healthInsuranceCover', ['p0-l42'], { key: 'health_cover', label: 'Health insurance cover' }),
      M('25,00,000', 'salary.termInsuranceCover', ['p0-l45'], { key: 'term_cover', label: 'Term insurance cover' }),
    ],
  },
  {
    docType: 'NO_DUE_FORM',
    files: ['No Due.pdf'],
  },
  {
    docType: 'FNF_STATEMENT',
    files: ['full & final settlement.pdf'],
    drop: ['fixed_gross', 'gross_earnings', 'earnings_table', 'deductions_table'],
    add: [
      P('fixedGross', 'fnf.earnTotalActual', { key: 'earn_total_actual', label: 'Total salary earnings (actual)', lineIds: ['p0-l69'] }),
      FIX(P('fixedGross', FIXED_SOURCE, { key: 'other_total_actual', lineIds: ['p0-l72'] }), ''),
      P('grossEarnings', 'fnf.earnTotalEarned', { key: 'earn_total_earned', label: 'Total salary earnings (earned)', lineIds: ['p0-l70'] }),
      P('grossEarnings', 'fnf.otherTotal', { key: 'other_total', label: 'Other earnings total', lineIds: ['p0-l73'] }),
    ],
    tables: [
      {
        source: 'fnf.earnings',
        rows: [['p0-l34', 'p0-l35', 'p0-l36'], ['p0-l40', 'p0-l41', 'p0-l42'], ['p0-l46', 'p0-l47', 'p0-l48']],
        aligns: ['left', 'left', 'left'],
        color: INK,
        fit: { group: 'fnf', top: 690.3, bottom: 624.3, cols: [36.7, 210, 304, 397.3], grow: { cut: 112, maxDelta: 88 } },
      },
      {
        source: 'fnf.deductions',
        rows: [['p0-l37', 'p0-l38', 'p0-l39'], ['p0-l43', 'p0-l44', 'p0-l45'], ['p0-l49', 'p0-l50', 'p0-l51']],
        aligns: ['left', 'left', 'left'],
        color: INK,
        fit: { group: 'fnf', top: 690.3, bottom: 624.3, cols: [397.3, 570.7, 664.7, 757.3], grow: { cut: 112, maxDelta: 88 } },
      },
    ],
  },
  {
    docType: 'PAYSLIP',
    files: ['payslip.pdf'],
    drop: ['earnings_table', 'deductions_table'],
    set: {
      father_name: { source: 'payslip.father' },
      cl_balance: { source: 'payslip.clBalance' },
      el_balance: { source: 'payslip.elBalance' },
    },
    add: [M('PAYSLIP FOR THE MONTH OF SEPTEMBER', 'payslip.title', ['p0-l4'], { key: 'title', label: 'Title', editable: false })],
    tables: [
      {
        source: 'payslip.earnings',
        rows: [['p0-l43', 'p0-l44', 'p0-l45'], ['p0-l48', 'p0-l49', 'p0-l50'], ['p0-l53', 'p0-l54', 'p0-l55'], ['p0-l58', 'p0-l59', 'p0-l60']],
        aligns: ['left', 'left', 'left'],
        color: INK,
        fit: { group: 'salary', top: 679.7, bottom: 577.7, cols: [36.7, 336, 448, 560], grow: { cut: 112, maxDelta: 300 } },
      },
      {
        source: 'payslip.deductions',
        rows: [['p0-l46', 'p0-l47'], ['p0-l51', 'p0-l52'], ['p0-l56', 'p0-l57'], ['p0-l61', 'p0-l62']],
        aligns: ['left', 'left'],
        color: INK,
        fit: { group: 'salary', top: 679.7, bottom: 577.7, cols: [560, 660, 757.3], grow: { cut: 112, maxDelta: 300 } },
      },
    ],
  },
  {
    docType: 'BANK_LETTER',
    files: ['salary credit request.pdf'],
    set: {
      name: { source: FIXED_SOURCE, fixed: 'The Branch Manager', editable: false, label: 'Addressee' },
      city: { source: FIXED_SOURCE, fixed: '', editable: false, hidden: true },
      year: { source: FIXED_SOURCE, fixed: '', editable: false, hidden: true },
      code: { source: FIXED_SOURCE, fixed: '', editable: false, hidden: true },
      employee_name: { source: FIXED_SOURCE, fixed: '', editable: false, hidden: true },
      account_no: { source: FIXED_SOURCE, fixed: '', editable: false, hidden: true },
      ifsc_no: { source: FIXED_SOURCE, fixed: '', editable: false, hidden: true },
      amount: { source: FIXED_SOURCE, fixed: '', editable: false, hidden: true },
    },
    add: [
      FIX(M(', ', FIXED_SOURCE, ['p0-l9'], { key: 'x_comma' }), ''),
      M('Total (3 employees)', 'bank.count', ['p0-l33'], { key: 'total_label', label: 'Total row label', editable: false }),
    ],
    tables: [
      {
        source: 'bank.employees',
        rows: [
          ['p0-l18', 'p0-l19', 'p0-l20', 'p0-l21', 'p0-l22'],
          ['p0-l23', 'p0-l24', 'p0-l25', 'p0-l26', 'p0-l27'],
          ['p0-l28', 'p0-l29', 'p0-l30', 'p0-l31', 'p0-l32'],
        ],
        aligns: ['left', 'left', 'left', 'left', 'right'],
        color: INK,
        fit: { group: 'bank', top: 594.7, bottom: 493, cols: [38.7, 108, 288, 476, 606, 756], grow: { cut: 112, maxDelta: 195 } },
      },
    ],
  },
  {
    docType: 'GATE_PASS',
    files: ['gate pass.pdf'],
    drop: ['date', 'time', 'employee_name', 'employee_code'],
    add: [
      P('date', 'pass.date', { key: 'visit_date', label: 'Date', lineIds: ['p0-l12'] }),
      P('date', 'pass.validFrom', { key: 'valid_from', label: 'Valid from', lineIds: ['p0-l14'] }),
      P('date', 'pass.validTo', { key: 'valid_to', label: 'Valid to', lineIds: ['p0-l16'] }),
      P('date', 'pass.checkIn', { key: 'check_in', label: 'Check-in', lineIds: ['p0-l51'] }),
      FIX(P('time', FIXED_SOURCE, { key: 'x_time_in_datetime', lineIds: ['p0-l14', 'p0-l16', 'p0-l51'] }), ''),
      FIX(M(', ', FIXED_SOURCE, ['p0-l14', 'p0-l16', 'p0-l51'], { key: 'x_comma' }), ''),
      P('time', 'pass.plannedIn', { key: 'planned_in', label: 'Planned in', lineIds: ['p0-l38'] }),
      P('time', 'pass.plannedOut', { key: 'planned_out', label: 'Planned out', lineIds: ['p0-l40'] }),
      P('employee name', 'pass.visitorName', { key: 'visitor_name', label: 'Visitor name', lineIds: ['p0-l19'] }),
      P('employee name', 'pass.host', { key: 'host', label: 'Person to meet', lineIds: ['p0-l34'] }),
      FIX(P('employee code', FIXED_SOURCE, { key: 'x_host_code' }), ''),
      M('—', 'pass.foodCategory', ['p0-l44'], { key: 'food_category', label: 'Food category' }),
      M('—', 'pass.foodType', ['p0-l46'], { key: 'food_type', label: 'Food type' }),
      M('—', 'pass.checkOut', ['p0-l53'], { key: 'check_out', label: 'Check-out' }),
      { key: 'qr', label: 'QR code', source: 'pass.qr', editable: false, area: { page: 0, x: 46, y: 243, w: 96, h: 96 } },
    ],
  },
  {
    docType: 'VISITOR_PASS',
    files: ['visitor pass.pdf'],
    drop: ['employee_name', 'name', 'date', 'time'],
    add: [
      P('employee name', 'pass.visitorName', { key: 'visitor_name', label: 'Visitor name' }),
      P('Name', 'pass.host', { key: 'host', label: 'To meet' }),
      P('Date', 'pass.validFrom', { key: 'valid_from', label: 'Valid from', lineIds: ['p0-l18'] }),
      P('Date', 'pass.validTo', { key: 'valid_to', label: 'Valid to', lineIds: ['p0-l20'] }),
      FIX(P('Time', FIXED_SOURCE, { key: 'x_time' }), ''),
      FIX(M(', ', FIXED_SOURCE, ['p0-l18', 'p0-l20'], { key: 'x_comma' }), ''),
      M('—', 'pass.foodCategory', ['p0-l26'], { key: 'food_category', label: 'Food category' }),
      M('—', 'pass.foodType', ['p0-l28'], { key: 'food_type', label: 'Food type' }),
      M('QR-GP-2026-0042-SAMPLE', 'pass.qrToken', ['p0-l31'], { key: 'qr_token', label: 'QR token' }),
      { key: 'qr', label: 'QR code', source: 'pass.qr', editable: false, area: { page: 0, x: 42, y: 553, w: 102, h: 102 } },
    ],
  },
];

// ── build + check ──────────────────────────────────────────────────────────

async function pdfFor(spec: Spec): Promise<Uint8Array> {
  const parts = spec.files.map((f) => new Uint8Array(readFileSync(path.join(dir!, f))));
  if (parts.length === 1) return parts[0];
  const out = await PDFDocument.create();
  for (const part of parts) {
    const src = await PDFDocument.load(part, { ignoreEncryption: true });
    for (const page of await out.copyPages(src, src.getPageIndices())) out.addPage(page);
  }
  return out.save();
}

const PH_RE = /\{\{\s*([^{}]+?)\s*\}\}/g;

/** Every placeholder occurrence must land on a field; every match text must exist on its lines. */
function check(spec: Spec, scan: TemplateScan, fields: TemplateField[]): string[] {
  const problems: string[] = [];
  const keys = new Set<string>();
  for (const f of fields) {
    if (keys.has(f.key)) problems.push(`duplicate field key ${f.key}`);
    keys.add(f.key);
    if (![FIXED_SOURCE, MANUAL_SOURCE, LOGO_SOURCE].includes(f.source) && !isKnownSource(f.source)) problems.push(`${f.key}: unknown source ${f.source}`);
  }
  const lineIds = new Set(scan.lines.map((l) => l.id));
  for (const f of fields) {
    for (const id of f.lineIds ?? []) if (!lineIds.has(id)) problems.push(`${f.key}: no line ${id}`);
    if (f.match) {
      const lines = scan.lines.filter((l) => !f.lineIds || f.lineIds.includes(l.id));
      if (!lines.some((l) => l.text.includes(f.match!))) problems.push(`${f.key}: sample text "${f.match}" not found`);
    }
    for (const row of f.table?.rows ?? []) for (const id of row) if (id && !lineIds.has(id)) problems.push(`${f.key}: table line ${id} missing`);
  }
  for (const line of scan.lines) {
    const seen = new Map<string, number>();
    for (const m of line.text.matchAll(PH_RE)) {
      const ph = placeholderKey(m[1]);
      const n = (seen.get(ph) ?? 0) + 1;
      seen.set(ph, n);
      const hit = fields.some((f) => (f.placeholder ?? f.key) === ph && (!f.lineIds || f.lineIds.includes(line.id)) && (!f.nth || f.nth === n));
      if (!hit) problems.push(`${line.id}: {{${m[1]}}} has no field`);
    }
  }
  return problems;
}

async function build(spec: Spec) {
  const bytes = await pdfFor(spec);
  const scan = await scanTemplate(bytes);
  let fields = (await detectTemplateFields(bytes, spec.docType)).fields;
  for (const key of spec.drop ?? []) {
    if (!fields.some((f) => f.key === key)) throw new Error(`${spec.docType}: nothing to drop for ${key}`);
    fields = fields.filter((f) => f.key !== key);
  }
  for (const [key, o] of Object.entries(spec.set ?? {})) {
    if (!fields.some((f) => f.key === key)) throw new Error(`${spec.docType}: no detected field ${key}`);
    fields = fields.map((f) => (f.key === key ? { ...f, ...o } : f));
  }
  fields.push(...(typeof spec.add === 'function' ? spec.add(scan) : spec.add ?? []));
  for (const t of spec.tables ?? []) {
    fields.push({ key: `${t.source.replace('.', '_')}_table`, label: `${t.source} (rows)`, source: t.source, editable: false, ...(t.color ? { color: t.color } : {}), table: { rows: t.rows, aligns: t.aligns, fit: t.fit } });
  }
  return { bytes, scan, fields, problems: check(spec, scan, fields) };
}

let failed = false;
const built: { spec: Spec; bytes: Uint8Array; fields: TemplateField[] }[] = [];
for (const spec of SPECS) {
  const b = await build(spec);
  const visible = b.fields.filter((f) => !f.hidden && f.source !== LOGO_SOURCE);
  const manual = visible.filter((f) => f.source === MANUAL_SOURCE).map((f) => f.label);
  console.log(`${b.problems.length ? '✗' : '✓'}${spec.docType.padEnd(22)} ${b.scan.pages.length}p  ${visible.length} fields${manual.length ? `  typed on the letter screen: ${manual.join(', ')}` : ''}`);
  for (const p of b.problems) console.log(`    ${p}`);
  if (b.problems.length) failed = true;
  built.push({ spec, bytes: b.bytes, fields: b.fields });
}
if (failed) {
  console.error('\nNot installed — fix the problems above.');
  process.exit(1);
}
if (!apply) {
  console.log('\nCheck only. Run again with --apply to install.');
  process.exit(0);
}

const company = await prisma.company.findUnique({ where: { id: companyId }, select: { name: true } });
if (!company) throw new Error(`No company ${companyId}`);
console.log(`\nInstalling for ${company.name} (#${companyId})…`);
for (const { spec, bytes, fields } of built) {
  const fileName = spec.files.length > 1 ? 'appointment order (4 pages).pdf' : spec.files[0];
  const filePath = await saveUploadedFile(Buffer.from(bytes), `document-templates/${companyId}`, fileName);
  // Another version is active (uploaded on the admin page, or switched back there): leave it.
  const active = await prisma.documentTemplateFile.findFirst({ where: { companyId, docType: spec.docType, isActive: true }, orderBy: { versionNo: 'desc' } });
  if (active && active.description !== PACK && !force) {
    console.log(`  ${spec.docType.padEnd(22)} skipped — v${active.versionNo} "${active.fileName}" is active (--force to replace it)`);
    continue;
  }
  // Re-running the pack updates its own active version instead of stacking new ones.
  const own = await prisma.documentTemplateFile.findFirst({ where: { companyId, docType: spec.docType, isActive: true, description: PACK }, orderBy: { versionNo: 'desc' } });
  if (own) {
    await prisma.documentTemplateFile.update({ where: { id: own.id }, data: { fileName, filePath, fileSizeBytes: bytes.length, fieldsJson: JSON.stringify({ v: 1, fields }) } });
    if (own.filePath !== filePath) await deleteStoredFile(own.filePath).catch(() => {});
    console.log(`  ${spec.docType.padEnd(22)} v${own.versionNo} updated  ${filePath}`);
    continue;
  }
  const last = await prisma.documentTemplateFile.findFirst({ where: { companyId, docType: spec.docType }, orderBy: { versionNo: 'desc' }, select: { versionNo: true } });
  const row = await prisma.$transaction(async (tx) => {
    await tx.documentTemplateFile.updateMany({ where: { companyId, docType: spec.docType, isActive: true }, data: { isActive: false } });
    return tx.documentTemplateFile.create({
      data: {
        companyId,
        docType: spec.docType,
        versionNo: (last?.versionNo ?? 0) + 1,
        fileName,
        filePath,
        fileSizeBytes: bytes.length,
        hasFormFields: false,
        effectiveFrom: new Date(Date.now() - 60_000),
        description: PACK,
        fieldsJson: JSON.stringify({ v: 1, fields }),
      },
    });
  });
  console.log(`  ${spec.docType.padEnd(22)} v${row.versionNo}  ${filePath}`);
}
await prisma.$disconnect();
