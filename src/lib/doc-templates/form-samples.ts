/**
 * Sample data for every form, so a company can preview its form settings
 * (Document Templates → a form → Preview) and the sample set can be rendered
 * (document-template-samples.test.ts). The values are made up; the company's
 * name, address and branding come from the company the preview is for.
 */

import type { CtcBreakupFields, CtcBreakupRow } from '@/lib/payroll/ctc-breakup-pdf';
import type { PayslipData } from '@/lib/payroll/payslip-pdf';
import type { KunFnfStatement } from '@/lib/fnf/kun-statement';
import type { NoDueFormFields } from '@/lib/fnf/no-due-pdf';
import type { BankLetterFields } from '@/lib/payroll/bank-letter-pdf';
import type { PerformanceIncentiveRow } from '@/lib/performanceIncentiveReport';

export type SampleCompany = { companyId: number; companyName: string; companyAddress: string; companyPhone?: string | null; companyEmail?: string | null };

export const SAMPLE_COMPANY: SampleCompany = {
  companyId: -1,
  companyName: 'Suki Software Solutions',
  companyAddress: 'No. 42, Anna Nagar, Chennai — 600 040',
  companyPhone: '+91 44 2626 0000',
  companyEmail: 'hr@sukierp.com',
};

export function samplePayslip(c: SampleCompany = SAMPLE_COMPANY): PayslipData {
  return {
    companyId: c.companyId,
    companyName: c.companyName,
    companyAddress: c.companyAddress,
    companyPhone: c.companyPhone ?? undefined,
    companyEmail: c.companyEmail ?? undefined,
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
  } as PayslipData;
}

export function sampleFnf(c: SampleCompany = SAMPLE_COMPANY): KunFnfStatement {
  return {
    companyId: c.companyId,
    companyName: c.companyName,
    companyAddress: c.companyAddress,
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
      { label: 'ESI', actual: 0, earned: 0 },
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
  } as KunFnfStatement;
}

export function sampleNoDue(c: SampleCompany = SAMPLE_COMPANY): NoDueFormFields {
  return {
    companyId: c.companyId > 0 ? c.companyId : undefined,
    companyName: c.companyName,
    companyAddress: c.companyAddress,
    companyPhone: c.companyPhone,
    companyEmail: c.companyEmail,
    referenceNo: 'ND/2026/0007',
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
  };
}

export function sampleBankLetter(c: SampleCompany = SAMPLE_COMPANY): BankLetterFields {
  return {
    companyId: c.companyId > 0 ? c.companyId : undefined,
    companyName: c.companyName,
    companyAddress: c.companyAddress,
    bankName: 'HDFC Bank',
    bankBranch: 'Anna Nagar Branch, Chennai',
    date: '30 September 2026',
    month: 'September 2026',
    totalAmount: 'Rs. 82,736.00',
    employees: [
      { code: 'E001', name: 'Anand Kumar R', accountNo: '50100223344556', ifsc: 'HDFC0001234', net: '37,442.00' },
      { code: 'E026', name: 'Azhaguvel K', accountNo: '50100223344557', ifsc: 'HDFC0001234', net: '32,903.00' },
      { code: 'E070', name: 'Abinesh J', accountNo: '50100223344558', ifsc: 'HDFC0001234', net: '12,391.00' },
    ],
  };
}

/** A sample CTC break-up for the settings preview (figures follow the Salary Details tab). */
export function sampleCtcBreakup(c: SampleCompany = SAMPLE_COMPANY): CtcBreakupFields {
  const row = (block: CtcBreakupRow['block'], kind: CtcBreakupRow['kind'], label: string, monthly: string, yearly: string): CtcBreakupRow => ({ block, kind, label, monthly, yearly });
  return {
    companyId: c.companyId > 0 ? c.companyId : undefined,
    companyName: c.companyName,
    companyAddress: c.companyAddress,
    companyPhone: c.companyPhone,
    companyEmail: c.companyEmail,
    date: '29 Nov 2026',
    employee: { name: 'Anand Kumar R', code: 'E001', designation: 'Senior Software Engineer', department: 'Product Engineering', joinDate: '01 Apr 2024' },
    effectiveFrom: '01 Dec 2026',
    financialYear: '2026-2027',
    rows: [
      row('EARNINGS', 'section', 'EARNINGS', '', ''),
      row('EARNINGS', 'line', 'Basic Salary', '16,000.00', '1,92,000.00'),
      row('EARNINGS', 'line', 'HRA', '6,400.00', '76,800.00'),
      row('EARNINGS', 'line', 'Conveyance Allowance', '1,600.00', '19,200.00'),
      row('EARNINGS', 'line', 'Special Allowance', '8,000.00', '96,000.00'),
      row('EARNINGS', 'subtotal', 'Gross Salary', '32,000.00', '3,84,000.00'),
      row('DEDUCTIONS', 'section', 'DEDUCTIONS', '', ''),
      row('DEDUCTIONS', 'line', 'PF (Employee)', '1,800.00', '21,600.00'),
      row('DEDUCTIONS', 'line', 'Professional Tax', '208.00', '2,496.00'),
      row('DEDUCTIONS', 'subtotal', 'Total Deductions', '2,008.00', '24,096.00'),
      row('DEDUCTIONS', 'subtotal', 'Net Pay', '29,992.00', '3,59,904.00'),
      row('EMPLOYER CONTRIBUTION', 'section', 'EMPLOYER CONTRIBUTION', '', ''),
      row('EMPLOYER CONTRIBUTION', 'line', 'PF (Employer)', '1,800.00', '21,600.00'),
      row('EMPLOYER CONTRIBUTION', 'line', 'Variable Pay', '3,333.33', '40,000.00'),
      row('TOTAL', 'total', 'Total CTC', '37,133.33', '4,45,600.00'),
    ],
  };
}

export function samplePass(c: SampleCompany = SAMPLE_COMPANY) {
  return {
    id: 1,
    companyId: c.companyId,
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
    visitDate: new Date('2026-09-30T00:00:00Z'),
    validFrom: new Date('2026-09-30T04:30:00Z'),
    validTo: new Date('2026-09-30T12:30:00Z'),
    checkInTime: new Date('2026-09-30T04:35:00Z'),
    checkOutTime: null,
    qrToken: 'QR-GP-2026-0042-SAMPLE',
    company: { name: c.companyName },
    personToMeet: { firstName: 'Anand Kumar', lastName: 'R', employeeCode: 'E001', oldEmployeeCode: 'E001' },
    employeeId: 1,
    personToMeetId: 1,
    visitorTypeId: null,
    purposeId: null,
    createdByUserId: null,
    approvedByUserId: null,
    createdAt: new Date('2026-09-29T00:00:00Z'),
    updatedAt: new Date('2026-09-29T00:00:00Z'),
  } as never;
}

export function sampleIncentiveRows(): PerformanceIncentiveRow[] {
  const row = (i: number, code: string, name: string, net: number): PerformanceIncentiveRow => ({
    employeeId: i, employeeCode: code, employeeName: name, monthYearLabel: 'Sep-26', department: 'Development', designation: 'Software Engineer',
    dateOfJoining: '12-06-2023', category: 'Staff', year: 2026, month: 9, ctcAmount: 5000, daysInMonth: 30, lopDays: 1, presentDays: 29,
    pmsIncEarning: 4833.33, percent: 100, pmsIncent: 4833.33, esiEligible: false, esiEmployeeDeduction: 0, esiEmployerContribution: 0,
    finalAmount: net, bankAccountNo: '50100223344556', bankIfsc: 'HDFC0001234', bankName: 'HDFC Bank', remarks: '',
  });
  return [row(1, 'E001', 'Anand Kumar R', 4833.33), row(2, 'E026', 'Azhaguvel K', 5000), row(3, 'E070', 'Abinesh J', 4166.67)];
}

/** A sample training certificate (Document Templates → Training Certificate preview). */
export function sampleTrainingCertificate(c: SampleCompany = SAMPLE_COMPANY) {
  const issued = new Date(Date.UTC(2026, 8, 30));
  return {
    companyId: c.companyId,
    companyName: c.companyName,
    certificateNumber: 'CERT0007',
    employeeName: 'Anand Kumar R',
    employeeCode: 'E001',
    title: 'Fire Safety and Evacuation',
    mode: 'CLASSROOM' as const,
    completedOn: issued,
    hours: 8,
    issueDate: issued,
    expiryDate: new Date(Date.UTC(2027, 8, 30)),
  };
}
