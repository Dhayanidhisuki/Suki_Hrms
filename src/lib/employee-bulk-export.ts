/**
 * Employee Master Excel export — the bulk-upload template, filled in.
 *
 * Same sheets, same order and the same column headers as the Bulk Upload
 * template (the column lists are imported from employee-bulk-import.ts, not
 * copied), so an export can be edited and uploaded straight back. Values are
 * written the way the import parses them: names for masters, YYYY-MM-DD
 * dates, Yes/No booleans, the manager's Device ID for reporting managers.
 *
 * Every sheet also gets two trailing read-only columns — Reference Code and
 * Employee Name — so rows on the repeatable sheets are readable, and an
 * employee without a Device ID is still identifiable. The import keys rows by
 * header name, so these extra columns are ignored on re-upload.
 */

import * as XLSX from 'xlsx';
import {
  DEVICE_ID_COL,
  BASIC_COLUMNS,
  JOB_PROFILE_COLUMNS,
  PERSONAL_COLUMNS,
  EDUCATION_COLUMNS,
  EXPERIENCE_COLUMNS,
  PASSPORT_COLUMNS,
  DEPENDENTS_COLUMNS,
  EMERGENCY_CONTACTS_COLUMNS,
  BENEFITS_COLUMNS,
  ASSETS_COLUMNS,
  SKILLS_COLUMNS,
  KYC_COLUMNS,
} from '@/lib/employee-bulk-import';

type Cell = string | number | null | undefined;
type Row<C extends readonly string[]> = Partial<Record<C[number], Cell>>;
type Decimalish = { toString(): string } | null | undefined;

const EXTRA_COLUMNS = ['Reference Code', 'Employee Name'] as const;

// ── value formatters (inverse of the import's str/num/bool/toIsoDate) ───────

const date = (d: Date | null | undefined): string => (d ? d.toISOString().slice(0, 10) : '');
const yesNo = (b: boolean | null | undefined): string => (b ? 'Yes' : 'No');
const dec = (d: Decimalish): number | '' => (d === null || d === undefined ? '' : Number(d.toString()));

interface ManagerRef {
  employeeCode: string;
  oldEmployeeCode: string | null;
}
/** The import resolves managers by Device ID first, then Reference Code. */
const managerCode = (m: ManagerRef | null): string => (m ? m.oldEmployeeCode || m.employeeCode : '');

// ── the shape the export route loads ────────────────────────────────────────

export interface ExportEmployee {
  employeeCode: string;
  oldEmployeeCode: string | null;
  title: string | null;
  firstName: string;
  lastName: string;
  fatherName: string | null;
  company: { name: string } | null;
  reportingManager: ManagerRef | null;
  secondReportingManager: ManagerRef | null;
  jobInfos: Array<{
    unit: { name: string } | null;
    department: { name: string };
    subDepartment: { name: string } | null;
    designation: { name: string };
    employeeType: { name: string };
    category: { name: string } | null;
    subCategory: string | null;
    grade: { name: string } | null;
    level: { name: string } | null;
    joinDate: Date;
    probationPeriodMonths: number | null;
    confirmationDate: Date | null;
    shiftAssignmentType: string | null;
    additionalRole: string | null;
    wageType: string | null;
    paymentMode: string | null;
    officialEmail: string | null;
    petrolAllowance: boolean;
    pfApplicable: boolean;
    esiApplicable: boolean;
    professionalTaxApplicable: boolean;
    bonusApplicable: boolean;
    ltaEligible: boolean;
    pfRestrictionAmount: Decimalish;
    overtimeAllowed: boolean;
    overtimeFactor: Decimalish;
    overtimeRatePerHour: Decimalish;
    lossOfMinutesDeductionApplicable: boolean;
    allowedLossOfMinutes: number | null;
    numberOfLeavesAllowed: Decimalish;
    permissionRequestAllowed: boolean;
    permissionHours: Decimalish;
  }>;
  personalDetails: {
    dateOfBirth: Date | null;
    gender: string | null;
    bloodGroup: string | null;
    maritalStatus: string | null;
    marriageDate: Date | null;
    numberOfChildren: number | null;
    nationality: string | null;
    religion: string | null;
    category: string | null;
    physicallyChallenged: boolean;
    physicallyChallengedCategory: string | null;
    internationalWorker: boolean;
    heightCm: Decimalish;
    weightKg: Decimalish;
    shirtSize: string | null;
    pantSize: string | null;
  } | null;
  contactDetails: {
    permanentAddressLine1: string | null;
    permanentAddressLine2: string | null;
    permanentCity: string | null;
    permanentState: string | null;
    permanentPincode: string | null;
    permanentMobile: string | null;
    sameAsPermanent: boolean;
    presentAddressLine1: string | null;
    presentAddressLine2: string | null;
    presentCity: string | null;
    presentState: string | null;
    presentPincode: string | null;
    presentMobile: string | null;
  } | null;
  passport: {
    passportNumber: string | null;
    placeOfIssue: string | null;
    countryOfIssue: string | null;
    issueDate: Date | null;
    expiryDate: Date | null;
    verificationStatus: string | null;
  } | null;
  educations: Array<{ qualification: string; institution: string | null; university: string | null; yearOfPassing: number | null; percentage: Decimalish }>;
  experiences: Array<{ companyName: string; designation: string; fromDate: Date; toDate: Date | null; reasonForLeaving: string | null; lastDrawnSalary: Decimalish }>;
  dependents: Array<{ name: string; relationship: string; dateOfBirth: Date | null; isDependent: boolean }>;
  emergencyContacts: Array<{
    contactName: string; relationship: string; address: string | null; homePhone: string | null; mobile: string | null;
    alternatePhone: string | null; email: string | null; isPrimary: boolean; remarks: string | null;
  }>;
  employeeBenefits: Array<{ benefitRate: { code: string } }>;
  assetAllocations: Array<{
    assetMaster: { name: string }; serialNumber: string | null; model: string | null; assetValue: Decimalish;
    allocatedDate: Date; expectedReturnDate: Date | null; notes: string | null;
  }>;
  skills: Array<{
    skillCategory: string | null; skillName: string; proficiencyLevel: string | null; levelPercentage: Decimalish; certified: boolean;
    certificateNumber: string | null; certifiedDate: Date | null; expiryDate: Date | null; evaluatedBy: string | null; remarks: string | null;
  }>;
  kyc: { pfNumber: string | null; uanNumber: string | null; esiNumber: string | null } | null;
  bankDetail: {
    bankName: string | null; branchName: string | null; accountNumber: string | null; ifscCode: string | null; accountType: string | null;
  } | null;
  /** Already decrypted (or masked) by the route, which owns the permission decision. */
  panNumber: string | null;
  aadhaarNumber: string | null;
}

// ── sheet assembly ──────────────────────────────────────────────────────────

class SheetBuilder<C extends readonly string[]> {
  private rows: Cell[][] = [];
  constructor(private columns: C) {}

  add(e: ExportEmployee, row: Row<C>) {
    const values = this.columns.map((c) => (row as Record<string, Cell>)[c] ?? '');
    values[0] = e.oldEmployeeCode ?? ''; // Device ID (Biometric) is always column 0
    this.rows.push([...values, e.employeeCode, `${e.firstName} ${e.lastName}`.trim()]);
  }

  build(): XLSX.WorkSheet {
    const header = [...this.columns, ...EXTRA_COLUMNS];
    const sheet = XLSX.utils.aoa_to_sheet([header, ...this.rows]);
    sheet['!cols'] = header.map((h) => ({ wch: Math.min(Math.max(String(h).length, 12), 40) }));
    sheet['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: this.rows.length, c: header.length - 1 } }) };
    return sheet;
  }
}

export interface ExportMeta {
  generatedAt: Date;
  filters: string[];
  kycFull: boolean;
}

export function buildEmployeeExportWorkbook(employees: ExportEmployee[], meta: ExportMeta): XLSX.WorkBook {
  const basic = new SheetBuilder(BASIC_COLUMNS);
  const jobProfile = new SheetBuilder(JOB_PROFILE_COLUMNS);
  const personal = new SheetBuilder(PERSONAL_COLUMNS);
  const education = new SheetBuilder(EDUCATION_COLUMNS);
  const experience = new SheetBuilder(EXPERIENCE_COLUMNS);
  const passport = new SheetBuilder(PASSPORT_COLUMNS);
  const dependents = new SheetBuilder(DEPENDENTS_COLUMNS);
  const emergency = new SheetBuilder(EMERGENCY_CONTACTS_COLUMNS);
  const benefits = new SheetBuilder(BENEFITS_COLUMNS);
  const assets = new SheetBuilder(ASSETS_COLUMNS);
  const skills = new SheetBuilder(SKILLS_COLUMNS);
  const kyc = new SheetBuilder(KYC_COLUMNS);

  for (const e of employees) {
    const job = e.jobInfos[0];

    basic.add(e, {
      Title: e.title,
      'First Name': e.firstName,
      'Last Name': e.lastName,
      "Father's Name": e.fatherName,
      Company: e.company?.name,
      'Unit / Branch': job?.unit?.name,
      Department: job?.department.name,
      'Sub Department': job?.subDepartment?.name,
      Designation: job?.designation.name,
      'Employee Type': job?.employeeType.name,
      Category: job?.category?.name,
      Subcategory: job?.subCategory,
      Grade: job?.grade?.name,
      Level: job?.level?.name,
      'Join Date (YYYY-MM-DD)': date(job?.joinDate),
      'Probation Period (Months)': job?.probationPeriodMonths,
      'Confirmation Date (YYYY-MM-DD, leave blank if still on probation)': date(job?.confirmationDate),
      'Reporting Manager Employee Code': managerCode(e.reportingManager),
      'Second Reporting Manager Employee Code': managerCode(e.secondReportingManager),
      'Shift Assignment Type (GENERAL/ROTATIONAL)': job?.shiftAssignmentType,
      'Additional Role': job?.additionalRole,
    });

    if (job) {
      jobProfile.add(e, {
        'Wage Type': job.wageType,
        'Payment Mode': job.paymentMode,
        'Official Email': job.officialEmail,
        'Petrol Allowance (Yes/No)': yesNo(job.petrolAllowance),
        'PF Applicable (Yes/No)': yesNo(job.pfApplicable),
        'ESI Applicable (Yes/No)': yesNo(job.esiApplicable),
        'Professional Tax Applicable (Yes/No)': yesNo(job.professionalTaxApplicable),
        'Bonus Applicable (Yes/No)': yesNo(job.bonusApplicable),
        'LTA Eligible (Yes/No)': yesNo(job.ltaEligible),
        'PF Restriction Amount': dec(job.pfRestrictionAmount),
        'Overtime Allowed (Yes/No)': yesNo(job.overtimeAllowed),
        'Overtime Factor': dec(job.overtimeFactor),
        'Overtime Rate Per Hour': dec(job.overtimeRatePerHour),
        'Loss of Minutes Deduction Applicable (Yes/No)': yesNo(job.lossOfMinutesDeductionApplicable),
        'Allowed Loss of Minutes': job.allowedLossOfMinutes,
        'Number of Leaves Allowed': dec(job.numberOfLeavesAllowed),
        'Permission Request Allowed (Yes/No)': yesNo(job.permissionRequestAllowed),
        'Permission Hours': dec(job.permissionHours),
      });
    }

    const p = e.personalDetails;
    const c = e.contactDetails;
    if (p || c) {
      personal.add(e, {
        'Date of Birth (YYYY-MM-DD)': date(p?.dateOfBirth),
        Gender: p?.gender,
        'Blood Group': p?.bloodGroup,
        'Marital Status': p?.maritalStatus,
        'Marriage Date (YYYY-MM-DD)': date(p?.marriageDate),
        'Number of Children': p?.numberOfChildren,
        Nationality: p?.nationality,
        Religion: p?.religion,
        'Personal Category': p?.category,
        'Physically Challenged (Yes/No)': yesNo(p?.physicallyChallenged),
        'Physically Challenged Category': p?.physicallyChallengedCategory,
        'International Worker (Yes/No)': yesNo(p?.internationalWorker),
        'Height (cm)': dec(p?.heightCm),
        'Weight (kg)': dec(p?.weightKg),
        'Shirt Size': p?.shirtSize,
        'Pant Size': p?.pantSize,
        'Permanent Address Line 1': c?.permanentAddressLine1,
        'Permanent Address Line 2': c?.permanentAddressLine2,
        'Permanent City': c?.permanentCity,
        'Permanent State': c?.permanentState,
        'Permanent Pincode': c?.permanentPincode,
        'Permanent Mobile': c?.permanentMobile,
        'Same As Permanent (Yes/No)': yesNo(c?.sameAsPermanent),
        'Present Address Line 1': c?.presentAddressLine1,
        'Present Address Line 2': c?.presentAddressLine2,
        'Present City': c?.presentCity,
        'Present State': c?.presentState,
        'Present Pincode': c?.presentPincode,
        'Present Mobile': c?.presentMobile,
      });
    }

    for (const ed of e.educations) {
      education.add(e, {
        Qualification: ed.qualification,
        Institution: ed.institution,
        University: ed.university,
        'Year of Passing': ed.yearOfPassing,
        Percentage: dec(ed.percentage),
      });
    }

    for (const x of e.experiences) {
      experience.add(e, {
        'Company Name': x.companyName,
        'Previous Designation': x.designation,
        'From Date (YYYY-MM-DD)': date(x.fromDate),
        'To Date (YYYY-MM-DD)': date(x.toDate),
        'Reason for Leaving': x.reasonForLeaving,
        'Last Drawn Salary': dec(x.lastDrawnSalary),
      });
    }

    if (e.passport) {
      passport.add(e, {
        'Passport Number': e.passport.passportNumber,
        'Place of Issue': e.passport.placeOfIssue,
        'Country of Issue': e.passport.countryOfIssue,
        'Issue Date (YYYY-MM-DD)': date(e.passport.issueDate),
        'Expiry Date (YYYY-MM-DD)': date(e.passport.expiryDate),
        'Verification Status': e.passport.verificationStatus,
      });
    }

    for (const d of e.dependents) {
      dependents.add(e, {
        'Dependent Name': d.name,
        Relationship: d.relationship,
        'Date of Birth (YYYY-MM-DD)': date(d.dateOfBirth),
        'Is Dependent (Yes/No)': yesNo(d.isDependent),
      });
    }

    for (const ec of e.emergencyContacts) {
      emergency.add(e, {
        'Contact Name': ec.contactName,
        Relationship: ec.relationship,
        Address: ec.address,
        'Home Phone': ec.homePhone,
        Mobile: ec.mobile,
        'Alternate Phone': ec.alternatePhone,
        Email: ec.email,
        'Is Primary (Yes/No)': yesNo(ec.isPrimary),
        Remarks: ec.remarks,
      });
    }

    for (const b of e.employeeBenefits) {
      benefits.add(e, { 'Benefit Rate Code (see Reference Lists)': b.benefitRate.code });
    }

    for (const a of e.assetAllocations) {
      assets.add(e, {
        'Asset Type (see Reference Lists)': a.assetMaster.name,
        'Serial Number': a.serialNumber,
        Model: a.model,
        'Asset Value': dec(a.assetValue),
        'Issue Date (YYYY-MM-DD)': date(a.allocatedDate),
        'Expected Return Date (YYYY-MM-DD)': date(a.expectedReturnDate),
        Notes: a.notes,
      });
    }

    for (const s of e.skills) {
      skills.add(e, {
        'Skill Category': s.skillCategory,
        'Skill / Machine / Operation': s.skillName,
        'Proficiency Level': s.proficiencyLevel,
        'Level %': dec(s.levelPercentage),
        'Certified (Yes/No)': yesNo(s.certified),
        'Certificate Number': s.certificateNumber,
        'Certified Date (YYYY-MM-DD)': date(s.certifiedDate),
        'Expiry Date (YYYY-MM-DD)': date(s.expiryDate),
        'Evaluated By': s.evaluatedBy,
        Remarks: s.remarks,
      });
    }

    if (e.kyc || e.bankDetail || e.panNumber || e.aadhaarNumber) {
      kyc.add(e, {
        'PAN Number': e.panNumber,
        'Aadhaar Number': e.aadhaarNumber,
        'Bank Name': e.bankDetail?.bankName,
        'Branch Name': e.bankDetail?.branchName,
        'Bank Account Number': e.bankDetail?.accountNumber,
        'IFSC Code': e.bankDetail?.ifscCode,
        'Account Type (savings/current)': e.bankDetail?.accountType,
        'UAN Number': e.kyc?.uanNumber,
        'ESI Number': e.kyc?.esiNumber,
        'PF Number': e.kyc?.pfNumber,
      });
    }
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildInfoSheet(employees.length, meta), 'Export Info');
  XLSX.utils.book_append_sheet(wb, basic.build(), 'Basic');
  XLSX.utils.book_append_sheet(wb, jobProfile.build(), 'Job Profile');
  XLSX.utils.book_append_sheet(wb, personal.build(), 'Personal & Contact');
  XLSX.utils.book_append_sheet(wb, education.build(), 'Education');
  XLSX.utils.book_append_sheet(wb, experience.build(), 'Experience');
  XLSX.utils.book_append_sheet(wb, passport.build(), 'Passport');
  XLSX.utils.book_append_sheet(wb, dependents.build(), 'Dependents');
  XLSX.utils.book_append_sheet(wb, emergency.build(), 'Emergency Contacts');
  XLSX.utils.book_append_sheet(wb, benefits.build(), 'Benefits');
  XLSX.utils.book_append_sheet(wb, assets.build(), 'Assets');
  XLSX.utils.book_append_sheet(wb, skills.build(), 'Skills');
  XLSX.utils.book_append_sheet(wb, kyc.build(), 'KYC & Statutory');
  return wb;
}

function buildInfoSheet(count: number, meta: ExportMeta): XLSX.WorkSheet {
  const rows: Cell[][] = [
    ['Employee Master — Export'],
    [],
    ['Generated', meta.generatedAt.toISOString().replace('T', ' ').slice(0, 16) + ' UTC'],
    ['Employees', count],
    ['Filters', meta.filters.length ? meta.filters.join('; ') : 'None — all employees you can see'],
    ['PAN / Aadhaar', meta.kycFull ? 'Full numbers — handle this file as confidential' : 'Masked (needs the employee.kyc.reveal permission for full numbers)'],
    [],
    ['How to use this file'],
    ['', 'Sheets and column headers match the Bulk Upload template exactly — edit and upload it back on the Bulk Upload Employees page.'],
    ['', `Rows are matched across sheets by "${DEVICE_ID_COL}". Employees without one are exported with it blank.`],
    ['', 'Reference Code and Employee Name (last two columns of every sheet) are for reading only and are ignored on upload.'],
    ['', 'Assets lists only currently allocated assets; Benefits lists only active benefits.'],
    ...(meta.kycFull ? [] : [['', 'Masked PAN / Aadhaar will fail validation on re-upload — clear those two columns before uploading.']]),
  ];
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet['!cols'] = [{ wch: 16 }, { wch: 110 }];
  return sheet;
}
