/**
 * Renders every built-in document layout with sample data and writes the
 * PDFs into sample-templates/ — the set designers/admins use to review each
 * company's document formats. Doubles as a smoke test: every generator must
 * produce a valid PDF.
 *
 *   npx vitest run src/lib/document-template-samples.test.ts
 *
 * Only generators whose output is a PDF are covered; the CSV/XLSX reports
 * (incentive register, bank statement, employee dossier) and uploaded files
 * (JD samples) have no PDF layout to sample.
 */

import { describe, expect, it } from 'vitest';
import { mkdir, writeFile } from 'fs/promises';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import { generatePayslipPdf, type PayslipData } from '@/lib/payroll/payslip-pdf';
import { renderFnfStatementPdf } from '@/lib/fnf-statement';
import type { KunFnfStatement } from '@/lib/fnf/kun-statement';
import { generateNoDueFormPdf } from '@/lib/fnf/no-due-pdf';
import { generateLetterPdf, LETTER_TYPES, SPECS, type LetterFields } from '@/lib/letters/generate-letter';
import { generateVisitorPassPdf, generateGatePassPdf } from '@/lib/visitor-pdf';
import { generateBankLetterPdf } from '@/lib/payroll/bank-letter-pdf';

const OUT_DIR = path.join(process.cwd(), 'sample-templates');
const isPdf = (b: Uint8Array) => b.length > 5 && new TextDecoder().decode(b.subarray(0, 5)) === '%PDF-';

// companyId -1: no DocumentTemplateFile row can exist for a company that
// doesn't exist, so every render uses the built-in layout unconditionally.
const NO_COMPANY = -1;

const PAYSLIP: PayslipData = {
  companyId: NO_COMPANY,
  companyName: 'Suki Software Solutions',
  companyAddress: 'No. 42, Anna Nagar, Chennai — 600 040',
  companyPhone: '+91 44 2626 0000',
  companyEmail: 'hr@sukierp.com',
  employeeId: 1,
  employeeCode: 'E001',
  employeeName: 'Anand Kumar R',
  designation: 'Software Engineer',
  department: 'Development',
  month: 9,
  year: 2026,
  totalWorkingDays: 30,
  payableDays: 29,
  lopDays: 1,
  uanNumber: '100200300400',
  esiNumber: '5112345678',
  pfNumber: 'TN/MAS/0001/0001234',
  fatherName: 'Ravi Kumar',
  dateOfJoining: '2023-06-12',
  bankAccountNo: '50100223344556',
  bankName: 'HDFC Bank',
  earnings: [
    { name: 'Basic', actual: 22500, amount: 21750 },
    { name: 'HRA', actual: 13500, amount: 13050 },
    { name: 'Conveyance Allowance', actual: 4500, amount: 4350 },
    { name: 'Special Allowance', actual: 4500, amount: 4350 },
  ],
  deductions: [
    { name: 'PF', amount: 2700 },
    { name: 'Professional Tax', amount: 208 },
    { name: 'LOM (Loss of Minutes)', amount: 150 },
  ],
  grossEarnings: 40500,
  fixedGross: 45000,
  totalDeductions: 3058,
  netSalary: 37442,
  leaveBalances: [
    { label: 'CL', days: 6 },
    { label: 'EL', days: 12 },
  ],
};

const FNF: KunFnfStatement = {
  companyName: 'Suki Software Solutions',
  companyAddress: 'No. 42, Anna Nagar, Chennai — 600 040',
  logoSrc: '',
  title: 'FULL AND FINAL SETTLEMENT STATEMENT',
  employeeName: 'Anand Kumar R',
  employeeCode: 'E001',
  designation: 'Software Engineer',
  department: 'Development',
  fnfDate: '30-09-2026',
  resignationDate: '01-09-2026',
  joinDate: '12-06-2023',
  leavingDate: '30-09-2026',
  salaryMonth: 'Sep-2026',
  totalDays: 30,
  paidDays: 29,
  earnings: [
    { label: 'Basic Salary', actual: 22500, earned: 21750 },
    { label: 'HRA', actual: 13500, earned: 13050 },
    { label: 'Medical Allowances', actual: 4500, earned: 4350 },
  ],
  earningTotalActual: 40500,
  earningTotalEarned: 39150,
  deductions: [
    { label: 'Provident Fund', actual: 2700, earned: 2700 },
    { label: 'Professional Tax', actual: 208, earned: 208 },
    { label: 'Notice Period Recovery', actual: 0, earned: 8000, remark: 'short notice' },
  ],
  deductionTotalActual: 2908,
  deductionTotalEarned: 10908,
  netSalaryActual: 37592,
  netSalaryEarned: 28242,
  salaryStatus: 'PROCESSED',
  leaveDays: 9,
  leaveAmount: 12150,
  gratuityPeriod: '3 Year(s) 3 Month(s)',
  gratuityAmount: 0,
  gratuityRemark: 'below 5 yrs',
  incentiveActual: 5000,
  incentiveEarned: 5000,
  incentiveRemark: '',
  bonusPeriod: 'FY 2025-26',
  bonusAmount: 3600,
  otherTotal: 20750,
  netPayable: 48992,
  netStatus: 'PAYABLE',
  amountInWords: 'Rupees Forty Eight Thousand Nine Hundred and Ninety Two only',
};

const LETTER_FIELDS: LetterFields = {
  companyName: 'Suki Software Solutions',
  companyAddress: 'No. 42, Anna Nagar, Chennai — 600 040',
  companyPhone: '+91 44 2626 0000',
  companyEmail: 'hr@sukierp.com',
  personName: 'Anand Kumar R',
  employeeCode: 'E001',
  designation: 'Software Engineer',
  department: 'Development',
  joinDate: new Date('2023-06-12'),
  effectiveDate: new Date('2026-09-30'),
  lastWorkingDay: new Date('2026-09-30'),
  ctcText: 'Rs. 5,40,000 per annum',
  previousCtcText: 'Rs. 4,80,000 per annum',
  incrementPercentText: '12.5%',
  purpose: 'higher education',
  misconduct: 'reporting late to work on repeated occasions despite verbal warnings',
  absencePeriod: '14-09-2026 to 20-09-2026',
  explanationDeadline: new Date('2026-10-05'),
  previousDesignation: 'Programmer Analyst',
  previousDepartment: 'Support',
  transferLocation: 'Chennai — Head Office',
  internshipPeriod: '01-04-2026 to 30-09-2026',
};

const PASS = {
  id: 1,
  companyId: 1,
  passType: 'VISITOR',
  status: 'CHECKED_IN',
  gatePassNo: 'GP-2026-0042',
  visitorName: 'Suresh Venkat',
  mobilePrefix: '+91',
  mobileNo: '9840012345',
  visitorTypeValue: 'Vendor',
  purposeValue: 'Business Meeting',
  partyName: 'ABC Suppliers',
  email: 'suresh@abcsuppliers.com',
  address: '12, Mount Road, Chennai',
  noOfPersons: 2,
  plannedInTime: '10:00',
  plannedOutTime: '12:00',
  foodRequired: false,
  foodCategory: null,
  foodType: null,
  gadgets: 'Laptop, Mobile',
  visitDate: new Date('2026-09-30'),
  validFrom: new Date('2026-09-30T10:00:00'),
  validTo: new Date('2026-09-30T18:00:00'),
  checkInTime: new Date('2026-09-30T10:05:00'),
  checkOutTime: null,
  qrToken: 'QR-GP-2026-0042-SAMPLE',
  company: { name: 'Suki Software Solutions' },
  personToMeet: { firstName: 'Anand Kumar', lastName: 'R', employeeCode: 'E001', oldEmployeeCode: 'E001' },
  // Remaining VisitorGatePass columns the renderer doesn't read:
  employeeId: 1,
  personToMeetId: 1,
  visitorTypeId: null,
  purposeId: null,
  createdByUserId: null,
  approvedByUserId: null,
  createdAt: new Date(),
  updatedAt: new Date(),
} as never;

const samples: Array<{ file: string; render: () => Promise<Uint8Array> }> = [
  { file: '01-Payslip.pdf', render: () => generatePayslipPdf(PAYSLIP) },
  { file: '02-Full-Final-Statement.pdf', render: () => renderFnfStatementPdf(FNF) },
  {
    file: '03-No-Due-Clearance-Form.pdf',
    render: () =>
      generateNoDueFormPdf({
        companyName: 'Suki Software Solutions',
        companyAddress: 'No. 42, Anna Nagar, Chennai — 600 040',
        companyPhone: '+91 44 2626 0000',
        companyEmail: 'hr@sukierp.com',
        referenceNo: 'KAPLHR/ND/2026/0007',
        date: '30 September 2026',
        employeeName: 'Anand Kumar R',
        employeeCode: 'E001',
        designation: 'Software Engineer',
        department: 'Development',
        joinDate: '12-06-2023',
        lastWorkingDay: '30-09-2026',
        reason: 'Resignation',
        clearances: [
          { department: 'Manager / HOD', items: 'Handover of work, files, pending tasks', status: 'CLEARED', remark: 'K. Rajan' },
          { department: 'IT Department', items: 'Laptop, ID card, email account, access cards', status: 'CLEARED', remark: 'IT Admin' },
          { department: 'Finance / Accounts', items: 'Advance, loans, expense claims', status: 'PENDING', remark: '' },
          { department: 'HR Department', items: 'Exit interview, documents, uniform', status: 'CLEARED', remark: 'HR Executive' },
        ],
      }),
  },
  ...LETTER_TYPES.map((t, i) => ({
    file: `10-${String(i + 1).padStart(2, '0')}-${t.toLowerCase().replace(/_/g, '-')}.pdf`,
    render: () => generateLetterPdf(SPECS[t].title, `${SPECS[t].prefix}/2026/0001`, LETTER_FIELDS, t),
  })),
  { file: '20-Visitor-Pass.pdf', render: () => generateVisitorPassPdf(PASS) },
  { file: '21-Gate-Pass.pdf', render: () => generateGatePassPdf(PASS) },
  {
    file: '22-Bank-Salary-Letter.pdf',
    render: () =>
      generateBankLetterPdf({
        companyName: 'Suki Software Solutions',
        companyAddress: 'No. 42, Anna Nagar, Chennai — 600 040',
        bankName: 'HDFC Bank',
        bankBranch: 'Anna Nagar Branch, Chennai',
        date: '30 September 2026',
        month: 'September 2026',
        totalAmount: 'Rs. 12,45,380.00',
        employees: [
          { code: 'E001', name: 'Anand Kumar R', accountNo: '50100223344556', ifsc: 'HDFC0001234', net: '37,442.00' },
          { code: 'E026', name: 'Azhaguvel K', accountNo: '50100223344557', ifsc: 'HDFC0001234', net: '32,903.00' },
          { code: 'E070', name: 'Abinesh J', accountNo: '50100223344558', ifsc: 'HDFC0001234', net: '12,391.00' },
        ],
      }),
  },
];

describe('built-in document template samples', () => {
  for (const s of samples) {
    it(`renders ${s.file}`, async () => {
      const pdf = await s.render();
      expect(isPdf(pdf)).toBe(true);
      const doc = await PDFDocument.load(pdf);
      expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
      await mkdir(OUT_DIR, { recursive: true });
      await writeFile(path.join(OUT_DIR, s.file), pdf);
    });
  }
});
