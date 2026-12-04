/**
 * Segment-wise Excel import for Employees — one sheet per Employee-page tab
 * (Basic, Job Profile, Personal & Contact, Education, Experience, Passport,
 * Dependents, Emergency Contacts, Benefits, Assets, Skills, KYC &
 * Statutory), joined by a "Device ID (Biometric)" column present on every
 * sheet. See docs/EMPLOYEE_EXCEL_IMPORT_PLAN_2026-09-18.md for the agreed
 * design. Activity is system-generated and out of scope. CTC and Salary are
 * not part of bulk upload — both continue to be entered afterward via the
 * Employee page's own CTC and Salary Details tabs.
 *
 * Mandatory sheets: Basic, Job Profile, KYC & Statutory. An employee missing
 * a row on any of these is rejected as a whole (validateBatch). Everyone
 * else still imports.
 *
 * Repeatable sheets (Education, Experience, Dependents, Emergency Contacts,
 * Benefits, Assets, Skills) take zero or more rows per employee. A bad row
 * on one of these never blocks the employee — it's skipped and reported on
 * its own, the rest of that employee still imports.
 *
 * The Device ID (Biometric) is the sole identifier used to join a person's
 * rows across sheets, for both new and existing employees — HR always has
 * it on hand at upload time, unlike the real employeeCode, which for a new
 * joiner doesn't exist until the system generates it on creation. An
 * uploaded Device ID matching an existing employee's stored biometric code
 * (oldEmployeeCode) *updates* that employee; otherwise a new one is
 * created. Two Basic rows sharing one Device ID are rejected as duplicates
 * (see the "Duplicate Biometric Code" check in parseImportWorkbook) — the
 * same Device ID appearing on a person's other sheets is normal and not a
 * duplicate.
 */

import * as XLSX from 'xlsx';
import { departmentCostCentreId, type OptionList, type EmployeeRef } from '@/lib/employee-form-fields';

export interface BulkImportMasters {
  companies: OptionList;
  units: OptionList;
  departments: OptionList;
  subDepartments: OptionList;
  designations: OptionList;
  employeeTypes: OptionList;
  categories: OptionList;
  grades: OptionList;
  levels: OptionList;
  assetMasters: OptionList;
  benefitRates: OptionList; // { id, code, name }
  costCentres: OptionList; // active ones: { id, code, name, departmentId }
  reportingManagers: EmployeeRef[];
}

export const DEVICE_ID_COL = 'Device ID (Biometric)';

// ── shared cell helpers ─────────────────────────────────────────────────────

function str(v: unknown): string {
  if (v === undefined || v === null) return '';
  return String(v).trim();
}

function num(v: unknown): number | undefined {
  const s = str(v);
  if (!s) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

function bool(v: unknown): boolean {
  const s = str(v).toLowerCase();
  return s === 'yes' || s === 'true' || s === '1';
}

/** Excel may hand back a JS Date (if the cell was date-formatted) or a plain string. */
export function toIsoDate(v: unknown): string | null {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = str(v);
  if (!s) return null;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return s.slice(0, 10);
  // Day-first text dates (21/01/2012, 21-01-2012, 21.01.2012) — how Indian HR
  // teams type them. Must be handled before `new Date(s)`, which reads these
  // month-first: it rejects any day above 12 and silently swaps the rest
  // (05/02/2012 would be stored as 2 May).
  const dmy = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    // Rejects impossible dates (31/02/2012) rather than rolling them over.
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
    return `${dmy[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return null;
}

function byName(list: OptionList, name: string): number | undefined {
  const target = name.trim().toLowerCase();
  return list.find((o) => o.name.trim().toLowerCase() === target)?.id;
}

function byCode(list: OptionList, code: string): number | undefined {
  const target = code.trim().toLowerCase();
  return list.find((o) => 'code' in o && String((o as unknown as { code: string }).code).trim().toLowerCase() === target)?.id;
}

// ─── Basic (identity + current JobInfo classification) sheet ───────────────

export const BASIC_COLUMNS = [
  DEVICE_ID_COL,
  'Title',
  'First Name',
  'Last Name',
  "Father's Name",
  'Company',
  'Unit / Branch',
  'Department',
  'Sub Department',
  'Designation',
  'Employee Type',
  'Category',
  'Subcategory',
  'Grade',
  'Level',
  'Cost Centre',
  'Join Date (YYYY-MM-DD)',
  'Probation Period (Months)',
  'Confirmation Date (YYYY-MM-DD, leave blank if still on probation)',
  'Reporting Manager Employee Code',
  'Second Reporting Manager Employee Code',
  'Shift Assignment Type (GENERAL/ROTATIONAL)',
  'Additional Role',
] as const;
type BasicColumn = (typeof BASIC_COLUMNS)[number];

const BASIC_EXAMPLE_ROW = [
  '105', 'Mr', 'Ravi', 'Kumar', 'Suresh Kumar', 'KUN Aerospace Private Limited', 'Main Unit',
  'Production', '', 'Machine Operator', 'Permanent', 'Workmen', '', '', '', '',
  '2025-01-15', '6', '', '', '', 'GENERAL', '',
];

// ─── Job Profile sheet ───────────────────────────────────────────────────────

export const JOB_PROFILE_COLUMNS = [
  DEVICE_ID_COL,
  'Wage Type',
  'Payment Mode',
  'Official Email',
  'Petrol Allowance (Yes/No)',
  'PF Applicable (Yes/No)',
  'ESI Applicable (Yes/No)',
  'Professional Tax Applicable (Yes/No)',
  'Bonus Applicable (Yes/No)',
  'Insurance Applicable (Yes/No)',
  'Insurance Slab',
  'LTA Eligible (Yes/No)',
  'PF Restriction Amount',
  'Overtime Allowed (Yes/No)',
  'Overtime Factor',
  'Overtime Rate Per Hour',
  'Loss of Minutes Deduction Applicable (Yes/No)',
  'Allowed Loss of Minutes',
  'Number of Leaves Allowed',
  'Permission Request Allowed (Yes/No)',
  'Permission Hours',
] as const;
type JobProfileColumn = (typeof JOB_PROFILE_COLUMNS)[number];

const JOB_PROFILE_EXAMPLE_ROW = ['NEW-001', 'Monthly', 'Bank Transfer', '', 'No', 'Yes', 'No', 'No', 'No', 'No', '', 'No', '', 'No', '', '', 'No', '', '', 'No', ''];

// ─── Personal & Contact sheet ────────────────────────────────────────────────

export const PERSONAL_COLUMNS = [
  DEVICE_ID_COL,
  'Date of Birth (YYYY-MM-DD)',
  'Gender',
  'Blood Group',
  'Marital Status',
  'Marriage Date (YYYY-MM-DD)',
  'Number of Children',
  'Nationality',
  'Religion',
  'Personal Category',
  'Physically Challenged (Yes/No)',
  'Physically Challenged Category',
  'International Worker (Yes/No)',
  'Height (cm)',
  'Weight (kg)',
  'Shirt Size',
  'Pant Size',
  'Permanent Address Line 1',
  'Permanent Address Line 2',
  'Permanent City',
  'Permanent State',
  'Permanent Pincode',
  'Permanent Mobile',
  'Same As Permanent (Yes/No)',
  'Present Address Line 1',
  'Present Address Line 2',
  'Present City',
  'Present State',
  'Present Pincode',
  'Present Mobile',
] as const;
type PersonalColumn = (typeof PERSONAL_COLUMNS)[number];

const PERSONAL_EXAMPLE_ROW = [
  'NEW-001', '1995-06-20', 'Male', 'O+', 'Single', '', '', 'Indian', '', '', 'No', '', 'No', '', '', '', '',
  '12 Main Street', '', 'Chennai', 'Tamil Nadu', '600001', '9840000000', 'Yes', '', '', '', '', '', '',
];

// ─── Education sheet (repeatable) ───────────────────────────────────────────

export const EDUCATION_COLUMNS = [DEVICE_ID_COL, 'Qualification', 'Institution', 'University', 'Year of Passing', 'Percentage'] as const;
type EducationColumn = (typeof EDUCATION_COLUMNS)[number];
const EDUCATION_EXAMPLE_ROW = ['105', 'B.Tech', 'ABC Engineering College', 'Anna University', '2016', '72'];

// ─── Experience sheet (repeatable) ──────────────────────────────────────────

export const EXPERIENCE_COLUMNS = [
  DEVICE_ID_COL, 'Company Name', 'Previous Designation', 'From Date (YYYY-MM-DD)', 'To Date (YYYY-MM-DD)', 'Reason for Leaving', 'Last Drawn Salary',
] as const;
type ExperienceColumn = (typeof EXPERIENCE_COLUMNS)[number];
const EXPERIENCE_EXAMPLE_ROW = ['105', 'Previous Co Pvt Ltd', 'Operator', '2020-01-01', '2024-12-31', 'Better opportunity', '18000'];

// ─── Passport sheet ──────────────────────────────────────────────────────────

export const PASSPORT_COLUMNS = [
  DEVICE_ID_COL, 'Passport Number', 'Place of Issue', 'Country of Issue', 'Issue Date (YYYY-MM-DD)', 'Expiry Date (YYYY-MM-DD)', 'Verification Status',
] as const;
type PassportColumn = (typeof PASSPORT_COLUMNS)[number];
const PASSPORT_EXAMPLE_ROW = ['105', '', '', '', '', '', ''];

// ─── Dependents sheet (repeatable) ──────────────────────────────────────────

export const DEPENDENTS_COLUMNS = [DEVICE_ID_COL, 'Dependent Name', 'Relationship', 'Date of Birth (YYYY-MM-DD)', 'Is Dependent (Yes/No)'] as const;
type DependentColumn = (typeof DEPENDENTS_COLUMNS)[number];
const DEPENDENTS_EXAMPLE_ROW = ['105', 'Priya Kumar', 'Spouse', '1997-03-10', 'Yes'];

// ─── Emergency Contacts sheet (repeatable) ──────────────────────────────────

export const EMERGENCY_CONTACTS_COLUMNS = [
  DEVICE_ID_COL, 'Contact Name', 'Relationship', 'Address', 'Home Phone', 'Mobile', 'Alternate Phone', 'Email', 'Is Primary (Yes/No)', 'Remarks',
] as const;
type EmergencyContactColumn = (typeof EMERGENCY_CONTACTS_COLUMNS)[number];
const EMERGENCY_CONTACTS_EXAMPLE_ROW = ['105', 'Suresh Kumar', 'Father', '', '', '9840000001', '', '', 'Yes', ''];

// ─── Benefits sheet (repeatable — one row per benefit rate assigned) ───────

export const BENEFITS_COLUMNS = [DEVICE_ID_COL, 'Benefit Rate Code (see Reference Lists)'] as const;
type BenefitsColumn = (typeof BENEFITS_COLUMNS)[number];
const BENEFITS_EXAMPLE_ROW = ['105', ''];

// ─── Assets sheet (repeatable) ──────────────────────────────────────────────

export const ASSETS_COLUMNS = [
  DEVICE_ID_COL, 'Asset Type (see Reference Lists)', 'Serial Number', 'Model', 'Asset Value', 'Issue Date (YYYY-MM-DD)', 'Expected Return Date (YYYY-MM-DD)', 'Notes',
] as const;
type AssetColumn = (typeof ASSETS_COLUMNS)[number];
const ASSETS_EXAMPLE_ROW = ['105', '', '', '', '', '', '', ''];

// ─── Skills sheet (repeatable) ──────────────────────────────────────────────

export const SKILLS_COLUMNS = [
  DEVICE_ID_COL, 'Skill Category', 'Skill / Machine / Operation', 'Proficiency Level', 'Level %', 'Certified (Yes/No)', 'Certificate Number',
  'Certified Date (YYYY-MM-DD)', 'Expiry Date (YYYY-MM-DD)', 'Evaluated By', 'Remarks',
] as const;
type SkillColumn = (typeof SKILLS_COLUMNS)[number];
const SKILLS_EXAMPLE_ROW = ['105', '', '', '', '', 'No', '', '', '', '', ''];

// ─── KYC & Statutory sheet ──────────────────────────────────────────────────

export const KYC_COLUMNS = [
  DEVICE_ID_COL,
  'PAN Number',
  'Aadhaar Number',
  'Bank Name',
  'Branch Name',
  'Bank Account Number',
  'IFSC Code',
  'Account Type (savings/current)',
  'UAN Number',
  'ESI Number',
  'PF Number',
] as const;
type KycColumn = (typeof KYC_COLUMNS)[number];

// PAN and Aadhaar are optional on upload — HR or the employee fills them in
// later from the profile. When present they are still format-checked below.
const KYC_REQUIRED: KycColumn[] = [DEVICE_ID_COL, 'Bank Account Number', 'IFSC Code'];

const KYC_EXAMPLE_ROW = ['NEW-001', 'ABCDE1234F', '123456789012', 'State Bank of India', 'Main Branch', '00000012345678', 'SBIN0001234', 'savings', '', '', ''];

export const MANDATORY_SHEETS = ['Basic', 'Job Profile', 'KYC & Statutory'] as const;

// ─── Template workbook ──────────────────────────────────────────────────────

function refSheetColumn<T>(label: string, list: T[], toLabel: (x: T) => string) {
  return [label, ...list.map(toLabel)];
}

function sheetFrom(header: readonly string[], example: readonly (string | number)[]) {
  const s = XLSX.utils.aoa_to_sheet([[...header], [...example]]);
  s['!cols'] = header.map(() => ({ wch: 22 }));
  return s;
}

/**
 * "Read Me First" — the in-workbook manual. It ships as the first sheet so
 * it travels with the file however it's opened, forwarded or re-saved, and
 * doesn't depend on HR still being on the Bulk Upload page when they fill
 * it in. Mirrors the on-page instructions panel; keep the two in sync.
 */
export const READ_ME_STEPS: (string | number)[][] = [
  ['STEP', 'WHAT TO DO'],
  [1, 'Start with the Basic sheet — every other sheet is matched to it by the Device ID (Biometric) column.'],
  [2, 'Use the same Device ID (Biometric) on every sheet you fill in for that person — it works for both a brand-new joiner and someone already in the system.'],
  [3, 'A Device ID matching an existing employee updates that employee; a Device ID that does not match anyone creates a new employee (their real Employee Code is generated by the system).'],
  [4, 'Basic, Job Profile and KYC & Statutory are mandatory. Every employee needs one row on each of these three sheets, or they will not be imported.'],
  [5, 'Personal & Contact, Education, Experience, Passport, Dependents, Emergency Contacts, Benefits, Assets and Skills are optional — leave a sheet blank for someone if it does not apply.'],
  [6, 'Education, Experience, Dependents, Emergency Contacts, Benefits, Assets and Skills can each have more than one row per employee — add as many rows as needed, repeating the same Device ID on each.'],
  [7, 'For Company / Department / Designation / Employee Type / Category / Grade / Level / Cost Centre / Asset Type, type the name exactly as it appears on the Reference Lists sheet — copy-paste from there is safest.'],
  [8, 'Dates go in YYYY-MM-DD (e.g. 2025-01-15). Yes/No columns take the word "Yes" or "No".'],
  [9, 'Save the file, then upload it on the Bulk Upload Employees page. Nothing is saved to the system yet — you get a report first, sheet by sheet, per employee.'],
  [10, 'Employees marked "Blocked" have not been imported. Click Download Error File — it is this same template with only the blocked/failed people, showing exactly what to fix. Fix those cells and upload it again.'],
  [11, 'Employees marked "Ready" or already "Imported" are unaffected by a re-upload of the error file — only the people still needing fixes are in it.'],
  [12, 'Two Basic rows sharing the same Device ID are rejected as a duplicate — every person needs their own, distinct Device ID.'],
  [13, 'CTC and Salary are not part of this upload — enter those afterward from each employee\'s own profile page (CTC tab, Salary Details tab).'],
  [14, ''],
  ['', 'Sheet-by-sheet reference:'],
  ['SHEET', 'MANDATORY?', 'ROWS PER EMPLOYEE', 'WHAT IT COVERS'],
  ['Basic', 'Yes', 'One', 'Name, company, department, designation, join date, reporting manager, probation/confirmation'],
  ['Job Profile', 'Yes', 'One', 'Wage type, payment mode, PF/ESI/bonus/LTA flags, overtime rules, leave allowance'],
  ['Personal & Contact', 'No', 'One', 'Date of birth, gender, marital status, permanent and present address'],
  ['Education', 'No', 'Many', 'Qualifications — one row per qualification'],
  ['Experience', 'No', 'Many', 'Previous employment — one row per past employer'],
  ['Passport', 'No', 'One', 'Passport number and validity, if applicable'],
  ['Dependents', 'No', 'Many', 'Family members marked as dependents — one row per person'],
  ['Emergency Contacts', 'No', 'Many', 'Who to contact in an emergency — one row per contact'],
  ['Benefits', 'No', 'Many', 'Benefit rates assigned to this employee — one row per benefit, by its code'],
  ['Assets', 'No', 'Many', 'Company assets issued to this employee — one row per asset'],
  ['Skills', 'No', 'Many', 'Skill / machine / operation proficiency — one row per skill'],
  ['KYC & Statutory', 'Yes', 'One', 'Bank account and IFSC (required for payroll); PAN and Aadhaar can be added later'],
];

function buildReadMeSheet(): XLSX.WorkSheet {
  const sheet = XLSX.utils.aoa_to_sheet(READ_ME_STEPS);
  sheet['!cols'] = [{ wch: 22 }, { wch: 20 }, { wch: 18 }, { wch: 70 }];
  return sheet;
}

/**
 * The data sheets in workbook order, with their example rows. Shared by the
 * plain SheetJS template below and the styled one built server-side
 * (employee-bulk-template-xlsx.ts), so the two can't drift apart.
 */
export const TEMPLATE_SHEETS: { name: string; columns: readonly string[]; example: readonly (string | number)[] }[] = [
  { name: 'Basic', columns: BASIC_COLUMNS, example: BASIC_EXAMPLE_ROW },
  { name: 'Job Profile', columns: JOB_PROFILE_COLUMNS, example: JOB_PROFILE_EXAMPLE_ROW },
  { name: 'Personal & Contact', columns: PERSONAL_COLUMNS, example: PERSONAL_EXAMPLE_ROW },
  { name: 'Education', columns: EDUCATION_COLUMNS, example: EDUCATION_EXAMPLE_ROW },
  { name: 'Experience', columns: EXPERIENCE_COLUMNS, example: EXPERIENCE_EXAMPLE_ROW },
  { name: 'Passport', columns: PASSPORT_COLUMNS, example: PASSPORT_EXAMPLE_ROW },
  { name: 'Dependents', columns: DEPENDENTS_COLUMNS, example: DEPENDENTS_EXAMPLE_ROW },
  { name: 'Emergency Contacts', columns: EMERGENCY_CONTACTS_COLUMNS, example: EMERGENCY_CONTACTS_EXAMPLE_ROW },
  { name: 'Benefits', columns: BENEFITS_COLUMNS, example: BENEFITS_EXAMPLE_ROW },
  { name: 'Assets', columns: ASSETS_COLUMNS, example: ASSETS_EXAMPLE_ROW },
  { name: 'Skills', columns: SKILLS_COLUMNS, example: SKILLS_EXAMPLE_ROW },
  { name: 'KYC & Statutory', columns: KYC_COLUMNS, example: KYC_EXAMPLE_ROW },
];

export const REFERENCE_SHEET = 'Reference Lists';

/** The Reference Lists sheet as columns — each a header followed by the company's current values. */
export function templateReferenceColumns(masters: BulkImportMasters): string[][] {
  return [
    refSheetColumn('Company', masters.companies, (o) => o.name),
    refSheetColumn('Unit / Branch', masters.units, (o) => o.name),
    refSheetColumn('Department', masters.departments, (o) => o.name),
    refSheetColumn('Sub Department', masters.subDepartments, (o) => o.name),
    refSheetColumn('Designation', masters.designations, (o) => o.name),
    refSheetColumn('Employee Type', masters.employeeTypes, (o) => o.name),
    refSheetColumn('Category', masters.categories, (o) => o.name),
    refSheetColumn('Grade', masters.grades, (o) => o.name),
    refSheetColumn('Level', masters.levels, (o) => o.name),
    refSheetColumn('Cost Centre', masters.costCentres, (o) => o.name),
    refSheetColumn('Asset Type', masters.assetMasters, (o) => o.name),
    refSheetColumn('Benefit Rate Code', masters.benefitRates, (o: OptionList[number]) => `${(o as unknown as { code: string }).code} — ${o.name}`),
    refSheetColumn(
      'Reporting Manager (Employee Code)',
      masters.reportingManagers,
      (e: EmployeeRef) => e.oldEmployeeCode ? `${e.oldEmployeeCode} — ${e.firstName} ${e.lastName}` : `${e.firstName} ${e.lastName}`
    ),
  ];
}

/** Plain (unstyled) template, built in the browser — the fallback when the styled one can't be fetched. */
export function buildTemplateWorkbook(masters: BulkImportMasters): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  XLSX.utils.book_append_sheet(wb, buildReadMeSheet(), 'Read Me First');
  for (const s of TEMPLATE_SHEETS) XLSX.utils.book_append_sheet(wb, sheetFrom(s.columns, s.example), s.name);

  const columns = templateReferenceColumns(masters);
  const maxRows = Math.max(...columns.map((c) => c.length));
  const refRows: string[][] = [];
  for (let r = 0; r < maxRows; r++) {
    refRows.push(columns.map((c) => c[r] ?? ''));
  }
  const refSheet = XLSX.utils.aoa_to_sheet(refRows);
  refSheet['!cols'] = columns.map(() => ({ wch: 26 }));
  XLSX.utils.book_append_sheet(wb, refSheet, REFERENCE_SHEET);

  return wb;
}

// ─── Payload shapes each section API accepts ────────────────────────────────

export interface BasicPayload {
  companyId: number;
  title?: string;
  firstName: string;
  middleName?: string;
  lastName: string;
  fatherName?: string;
  oldEmployeeCode?: string;
  status: 'active';
  reportingManagerId?: number;
  secondReportingManagerId?: number;
  departmentId: number;
  subDepartmentId?: number;
  designationId: number;
  employeeTypeId: number;
  categoryId?: number;
  subCategory?: string;
  gradeId?: number;
  levelId?: number;
  unitId?: number;
  /** Typed in the sheet. */
  costCentreId?: number;
  /** The department's, for a new employee whose cell is blank. */
  defaultCostCentreId?: number;
  additionalRole?: string;
  joinDate: string;
  probationPeriodMonths?: number;
  shiftAssignmentType?: string;
}

export interface JobProfilePayload {
  wageType?: string;
  paymentMode?: string;
  officialEmail?: string;
  petrolAllowance: boolean;
  pfApplicable: boolean;
  esiApplicable: boolean;
  professionalTaxApplicable: boolean;
  bonusApplicable: boolean;
  /** Undefined (blank cell / older sheet) = keep the employee's current value. */
  insuranceApplicable?: boolean;
  /** Undefined (blank cell) = keep the employee's current slab. */
  insuranceAmount?: number;
  ltaEligible: boolean;
  pfRestrictionAmount?: number;
  overtimeAllowed: boolean;
  overtimeFactor?: number;
  overtimeRatePerHour?: number;
  lossOfMinutesDeductionApplicable: boolean;
  allowedLossOfMinutes?: number;
  numberOfLeavesAllowed?: number;
  permissionRequestAllowed: boolean;
  permissionHours?: number;
}

export interface PersonalPayload {
  personal: {
    dateOfBirth?: string;
    gender?: string;
    bloodGroup?: string;
    maritalStatus?: string;
    marriageDate?: string;
    numberOfChildren?: number;
    nationality?: string;
    religion?: string;
    category?: string;
    physicallyChallenged: boolean;
    physicallyChallengedCategory?: string;
    internationalWorker: boolean;
    heightCm?: number;
    weightKg?: number;
    shirtSize?: string;
    pantSize?: string;
  };
  contact: {
    permanentAddressLine1?: string;
    permanentAddressLine2?: string;
    permanentCity?: string;
    permanentState?: string;
    permanentPincode?: string;
    permanentMobile?: string;
    sameAsPermanent: boolean;
    presentAddressLine1?: string;
    presentAddressLine2?: string;
    presentCity?: string;
    presentState?: string;
    presentPincode?: string;
    presentMobile?: string;
  };
}

export interface EducationPayload {
  qualification: string;
  institution?: string;
  university?: string;
  yearOfPassing?: number;
  percentage?: number;
}

export interface ExperiencePayload {
  companyName: string;
  designation: string;
  fromDate: string;
  toDate?: string;
  reasonForLeaving?: string;
  lastDrawnSalary?: number;
}

export interface PassportPayload {
  passportNumber?: string;
  placeOfIssue?: string;
  countryOfIssue?: string;
  issueDate?: string;
  expiryDate?: string;
  verificationStatus?: string;
}

export interface DependentPayload {
  name: string;
  relationship: string;
  dateOfBirth?: string;
  isDependent: boolean;
}

export interface EmergencyContactPayload {
  contactName: string;
  relationship: string;
  address?: string;
  homePhone?: string;
  mobile?: string;
  alternatePhone?: string;
  email?: string;
  isPrimary: boolean;
  remarks?: string;
}

export interface BenefitRow {
  benefitRateId: number;
}

export interface AssetPayload {
  assetMasterId: number;
  serialNumber?: string;
  model?: string;
  assetValue?: number;
  allocatedDate: string;
  expectedReturnDate?: string;
  notes?: string;
}

export interface SkillPayload {
  skillCategory?: string;
  skillName: string;
  proficiencyLevel?: string;
  levelPercentage?: number;
  certified: boolean;
  certificateNumber?: string;
  certifiedDate?: string;
  expiryDate?: string;
  evaluatedBy?: string;
  remarks?: string;
}

export interface KycPayload {
  panNumber: string;
  aadhaarNumber: string;
  bankName?: string;
  branchName?: string;
  accountNumber: string;
  ifscCode: string;
  accountType?: string;
  uanNumber?: string;
  esiNumber?: string;
  pfNumber?: string;
}

// ─── Per-employee grouped result ────────────────────────────────────────────

export interface SheetOutcome<T> {
  present: boolean;
  payload?: T;
  errors: string[];
}

export interface RepeatableOutcome<T> {
  row: number; // source row number in that sheet, for error reporting
  payload?: T;
  errors: string[];
}

export interface EmployeeImportRow {
  code: string; // the Device ID (Biometric) that joins the sheets, as typed by HR
  displayName: string;
  isNewEmployee: boolean; // Device ID not found among existing employees

  // mandatory, single row
  basic: SheetOutcome<BasicPayload>;
  jobProfile: SheetOutcome<JobProfilePayload>;
  kyc: SheetOutcome<KycPayload>;

  // optional, single row
  personal: SheetOutcome<PersonalPayload>;
  passport: SheetOutcome<PassportPayload>;

  // optional, repeatable
  education: RepeatableOutcome<EducationPayload>[];
  experience: RepeatableOutcome<ExperiencePayload>[];
  dependents: RepeatableOutcome<DependentPayload>[];
  emergencyContacts: RepeatableOutcome<EmergencyContactPayload>[];
  benefits: RepeatableOutcome<BenefitRow>[];
  assets: RepeatableOutcome<AssetPayload>[];
  skills: RepeatableOutcome<SkillPayload>[];

  /** Mandatory-sheet-presence + field errors on the mandatory sheets, computed by validateBatch(). */
  blocked: boolean;
  blockReasons: string[];
  /** Non-blocking: bad rows on optional/repeatable sheets, reported but skipped rather than blocking the employee. */
  warnings: string[];
}

function sheetRows(wb: XLSX.WorkBook, name: string): Record<string, unknown>[] | null {
  const sheet = wb.Sheets[name];
  if (!sheet) return null;
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
}

// ─── single-row section parsers ─────────────────────────────────────────────

function parseBasicRow(row: Record<string, unknown>, masters: BulkImportMasters): { payload?: BasicPayload; errors: string[] } {
  const get = (c: BasicColumn) => str(row[c]);
  const errors: string[] = [];

  const firstName = get('First Name');
  const lastName = get('Last Name');
  if (!firstName) errors.push('First Name is required');

  const companyId = byName(masters.companies, get('Company'));
  if (!get('Company')) errors.push('Company is required');
  else if (!companyId) errors.push(`Company "${get('Company')}" not found`);

  const departmentId = byName(masters.departments, get('Department'));
  if (!get('Department')) errors.push('Department is required');
  else if (!departmentId) errors.push(`Department "${get('Department')}" not found`);

  const designationId = byName(masters.designations, get('Designation'));
  if (!get('Designation')) errors.push('Designation is required');
  else if (!designationId) errors.push(`Designation "${get('Designation')}" not found`);

  const employeeTypeId = byName(masters.employeeTypes, get('Employee Type'));
  if (!get('Employee Type')) errors.push('Employee Type is required');
  else if (!employeeTypeId) errors.push(`Employee Type "${get('Employee Type')}" not found`);

  const joinDate = toIsoDate(row['Join Date (YYYY-MM-DD)']);
  if (!joinDate) errors.push('Join Date is required (YYYY-MM-DD)');

  // "Confirmation Date" filled is only a signal here — the real
  // confirmationDate field can only be set by the Confirmation approval
  // workflow (POST /confirmation/approve, which itself requires a manager
  // recommendation first — not something an import can fabricate). Filled
  // means "hire this person straight into Confirmed", achieved by sending
  // no probation period so the create chain skips PROBATION on its own;
  // blank means "start on probation" and uses the given period as normal.
  const probationRaw = get('Probation Period (Months)');
  const alreadyConfirmed = Boolean(str(row['Confirmation Date (YYYY-MM-DD, leave blank if still on probation)']));
  if (!alreadyConfirmed && probationRaw && joinDate) {
    const months = Number(probationRaw);
    if (Number.isFinite(months) && months > 0) {
      const end = new Date(joinDate);
      end.setMonth(end.getMonth() + months);
      if (end.getTime() < Date.now()) {
        errors.push('Probation period has already lapsed — fill Confirmation Date to hire as already confirmed, or leave Probation Period blank');
      }
    }
  }

  const subDepartmentName = get('Sub Department');
  const unitName = get('Unit / Branch');
  const categoryName = get('Category');
  const gradeName = get('Grade');
  const levelName = get('Level');
  const mgrCode = get('Reporting Manager Employee Code');
  const secondMgrCode = get('Second Reporting Manager Employee Code');

  if (subDepartmentName && !byName(masters.subDepartments, subDepartmentName)) errors.push(`Sub Department "${subDepartmentName}" not found`);
  if (unitName && !byName(masters.units, unitName)) errors.push(`Unit / Branch "${unitName}" not found`);
  if (categoryName && !byName(masters.categories, categoryName)) errors.push(`Category "${categoryName}" not found`);
  if (gradeName && !byName(masters.grades, gradeName)) errors.push(`Grade "${gradeName}" not found`);
  if (levelName && !byName(masters.levels, levelName)) errors.push(`Level "${levelName}" not found`);

  // By name or code. Blank: a new employee takes the department's, an existing one is left as is.
  const costCentreText = get('Cost Centre');
  const costCentreId = costCentreText
    ? (byName(masters.costCentres, costCentreText) ?? byCode(masters.costCentres, costCentreText))
    : undefined;
  if (costCentreText && !costCentreId) errors.push(`Cost Centre "${costCentreText}" not found or inactive`);

  let reportingManagerId: number | undefined;
  if (mgrCode) {
    reportingManagerId = masters.reportingManagers.find((e) => e.oldEmployeeCode === mgrCode || e.employeeCode === mgrCode)?.id;
    if (!reportingManagerId) errors.push(`Reporting Manager "${mgrCode}" not found (must already be an existing employee)`);
  }

  let secondReportingManagerId: number | undefined;
  if (secondMgrCode) {
    secondReportingManagerId = masters.reportingManagers.find((e) => e.oldEmployeeCode === secondMgrCode || e.employeeCode === secondMgrCode)?.id;
    if (!secondReportingManagerId) errors.push(`Second Reporting Manager "${secondMgrCode}" not found (must already be an existing employee)`);
  }

  if (errors.length > 0 || !companyId || !departmentId || !designationId || !employeeTypeId || !joinDate) {
    return { errors };
  }

  const payload: BasicPayload = {
    companyId,
    departmentId,
    designationId,
    employeeTypeId,
    firstName,
    lastName,
    joinDate,
    status: 'active',
    title: get('Title') || undefined,
    fatherName: get("Father's Name") || undefined,
    middleName: undefined,
    oldEmployeeCode: get(DEVICE_ID_COL) || undefined,
    subDepartmentId: subDepartmentName ? byName(masters.subDepartments, subDepartmentName) : undefined,
    unitId: unitName ? byName(masters.units, unitName) : undefined,
    categoryId: categoryName ? byName(masters.categories, categoryName) : undefined,
    subCategory: get('Subcategory') || undefined,
    gradeId: gradeName ? byName(masters.grades, gradeName) : undefined,
    levelId: levelName ? byName(masters.levels, levelName) : undefined,
    costCentreId,
    defaultCostCentreId: costCentreText ? undefined : departmentCostCentreId(masters.costCentres, departmentId),
    additionalRole: get('Additional Role') || undefined,
    // alreadyConfirmed → no probation period sent, so the create chain lands
    // straight on CONFIRMED (see creationChain in lib/employee/lifecycle.ts).
    probationPeriodMonths: alreadyConfirmed ? undefined : probationRaw ? Number(probationRaw) : undefined,
    shiftAssignmentType: get('Shift Assignment Type (GENERAL/ROTATIONAL)') || undefined,
    reportingManagerId,
    secondReportingManagerId,
  };

  return { payload, errors: [] };
}

function parseJobProfileRow(row: Record<string, unknown>): { payload?: JobProfilePayload; errors: string[] } {
  const g = (c: JobProfileColumn) => row[c];
  return {
    payload: {
      wageType: str(g('Wage Type')) || undefined,
      paymentMode: str(g('Payment Mode')) || undefined,
      officialEmail: str(g('Official Email')) || undefined,
      petrolAllowance: bool(g('Petrol Allowance (Yes/No)')),
      pfApplicable: str(g('PF Applicable (Yes/No)')) ? bool(g('PF Applicable (Yes/No)')) : true,
      esiApplicable: bool(g('ESI Applicable (Yes/No)')),
      professionalTaxApplicable: bool(g('Professional Tax Applicable (Yes/No)')),
      bonusApplicable: bool(g('Bonus Applicable (Yes/No)')),
      insuranceApplicable: str(g('Insurance Applicable (Yes/No)')) ? bool(g('Insurance Applicable (Yes/No)')) : undefined,
      insuranceAmount: num(g('Insurance Slab')),
      ltaEligible: bool(g('LTA Eligible (Yes/No)')),
      pfRestrictionAmount: num(g('PF Restriction Amount')),
      overtimeAllowed: bool(g('Overtime Allowed (Yes/No)')),
      overtimeFactor: num(g('Overtime Factor')),
      overtimeRatePerHour: num(g('Overtime Rate Per Hour')),
      lossOfMinutesDeductionApplicable: bool(g('Loss of Minutes Deduction Applicable (Yes/No)')),
      allowedLossOfMinutes: num(g('Allowed Loss of Minutes')),
      numberOfLeavesAllowed: num(g('Number of Leaves Allowed')),
      permissionRequestAllowed: bool(g('Permission Request Allowed (Yes/No)')),
      permissionHours: num(g('Permission Hours')),
    },
    errors: [],
  };
}

function parsePersonalRow(row: Record<string, unknown>): { payload?: PersonalPayload; errors: string[] } {
  const g = (c: PersonalColumn) => row[c];
  return {
    payload: {
      personal: {
        dateOfBirth: toIsoDate(g('Date of Birth (YYYY-MM-DD)')) ?? undefined,
        gender: str(g('Gender')) || undefined,
        bloodGroup: str(g('Blood Group')) || undefined,
        maritalStatus: str(g('Marital Status')) || undefined,
        marriageDate: toIsoDate(g('Marriage Date (YYYY-MM-DD)')) ?? undefined,
        numberOfChildren: num(g('Number of Children')),
        nationality: str(g('Nationality')) || undefined,
        religion: str(g('Religion')) || undefined,
        category: str(g('Personal Category')) || undefined,
        physicallyChallenged: bool(g('Physically Challenged (Yes/No)')),
        physicallyChallengedCategory: str(g('Physically Challenged Category')) || undefined,
        internationalWorker: bool(g('International Worker (Yes/No)')),
        heightCm: num(g('Height (cm)')),
        weightKg: num(g('Weight (kg)')),
        shirtSize: str(g('Shirt Size')) || undefined,
        pantSize: str(g('Pant Size')) || undefined,
      },
      contact: {
        permanentAddressLine1: str(g('Permanent Address Line 1')) || undefined,
        permanentAddressLine2: str(g('Permanent Address Line 2')) || undefined,
        permanentCity: str(g('Permanent City')) || undefined,
        permanentState: str(g('Permanent State')) || undefined,
        permanentPincode: str(g('Permanent Pincode')) || undefined,
        permanentMobile: str(g('Permanent Mobile')) || undefined,
        sameAsPermanent: bool(g('Same As Permanent (Yes/No)')),
        presentAddressLine1: str(g('Present Address Line 1')) || undefined,
        presentAddressLine2: str(g('Present Address Line 2')) || undefined,
        presentCity: str(g('Present City')) || undefined,
        presentState: str(g('Present State')) || undefined,
        presentPincode: str(g('Present Pincode')) || undefined,
        presentMobile: str(g('Present Mobile')) || undefined,
      },
    },
    errors: [],
  };
}

function parsePassportRow(row: Record<string, unknown>): { payload?: PassportPayload; errors: string[] } {
  const g = (c: PassportColumn) => row[c];
  const issueDate = toIsoDate(g('Issue Date (YYYY-MM-DD)')) ?? undefined;
  const expiryDate = toIsoDate(g('Expiry Date (YYYY-MM-DD)')) ?? undefined;
  const errors: string[] = [];
  if (issueDate && expiryDate && expiryDate <= issueDate) errors.push('Expiry Date must be later than Issue Date');
  if (errors.length > 0) return { errors };
  return {
    payload: {
      passportNumber: str(g('Passport Number')) || undefined,
      placeOfIssue: str(g('Place of Issue')) || undefined,
      countryOfIssue: str(g('Country of Issue')) || undefined,
      issueDate,
      expiryDate,
      verificationStatus: str(g('Verification Status')) || undefined,
    },
    errors: [],
  };
}

const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const AADHAAR_RE = /^\d{12}$/;
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;

function parseKycRow(row: Record<string, unknown>): { payload?: KycPayload; errors: string[] } {
  const errors: string[] = [];
  for (const col of KYC_REQUIRED) {
    if (!str(row[col])) errors.push(`${col} is required`);
  }
  const pan = str(row['PAN Number']).toUpperCase();
  const aadhaar = str(row['Aadhaar Number']).replace(/\s/g, '');
  const ifsc = str(row['IFSC Code']).toUpperCase();
  if (pan && !PAN_RE.test(pan)) errors.push('PAN Number format is invalid (e.g. ABCDE1234F)');
  if (aadhaar && !AADHAAR_RE.test(aadhaar)) errors.push('Aadhaar Number must be 12 digits');
  if (ifsc && !IFSC_RE.test(ifsc)) errors.push('IFSC Code format is invalid');

  if (errors.length > 0) return { errors };

  return {
    payload: {
      panNumber: pan,
      aadhaarNumber: aadhaar,
      bankName: str(row['Bank Name']) || undefined,
      branchName: str(row['Branch Name']) || undefined,
      accountNumber: str(row['Bank Account Number']),
      ifscCode: ifsc,
      accountType: str(row['Account Type (savings/current)']) || undefined,
      uanNumber: str(row['UAN Number']) || undefined,
      esiNumber: str(row['ESI Number']) || undefined,
      pfNumber: str(row['PF Number']) || undefined,
    },
    errors: [],
  };
}

// ─── repeatable-row section parsers ─────────────────────────────────────────

function parseEducationRow(row: Record<string, unknown>): { payload?: EducationPayload; errors: string[] } {
  const g = (c: EducationColumn) => row[c];
  const qualification = str(g('Qualification'));
  if (!qualification) return { errors: ['Qualification is required'] };
  return {
    payload: {
      qualification,
      institution: str(g('Institution')) || undefined,
      university: str(g('University')) || undefined,
      yearOfPassing: num(g('Year of Passing')),
      percentage: num(g('Percentage')),
    },
    errors: [],
  };
}

function parseExperienceRow(row: Record<string, unknown>): { payload?: ExperiencePayload; errors: string[] } {
  const g = (c: ExperienceColumn) => row[c];
  const errors: string[] = [];
  const companyName = str(g('Company Name'));
  const designation = str(g('Previous Designation'));
  const fromDate = toIsoDate(g('From Date (YYYY-MM-DD)'));
  const toDate = toIsoDate(g('To Date (YYYY-MM-DD)')) ?? undefined;
  if (!companyName) errors.push('Company Name is required');
  if (!designation) errors.push('Previous Designation is required');
  if (!fromDate) errors.push('From Date is required');
  if (fromDate && toDate && toDate < fromDate) errors.push('To Date cannot be earlier than From Date');
  if (errors.length > 0 || !fromDate) return { errors };
  return {
    payload: {
      companyName,
      designation,
      fromDate,
      toDate,
      reasonForLeaving: str(g('Reason for Leaving')) || undefined,
      lastDrawnSalary: num(g('Last Drawn Salary')),
    },
    errors: [],
  };
}

function parseDependentRow(row: Record<string, unknown>): { payload?: DependentPayload; errors: string[] } {
  const g = (c: DependentColumn) => row[c];
  const name = str(g('Dependent Name'));
  const relationship = str(g('Relationship'));
  const errors: string[] = [];
  if (!name) errors.push('Dependent Name is required');
  if (!relationship) errors.push('Relationship is required');
  if (errors.length > 0) return { errors };
  return {
    payload: {
      name,
      relationship,
      dateOfBirth: toIsoDate(g('Date of Birth (YYYY-MM-DD)')) ?? undefined,
      isDependent: str(g('Is Dependent (Yes/No)')) ? bool(g('Is Dependent (Yes/No)')) : true,
    },
    errors: [],
  };
}

function parseEmergencyContactRow(row: Record<string, unknown>): { payload?: EmergencyContactPayload; errors: string[] } {
  const g = (c: EmergencyContactColumn) => row[c];
  const contactName = str(g('Contact Name'));
  const relationship = str(g('Relationship'));
  const errors: string[] = [];
  if (!contactName) errors.push('Contact Name is required');
  if (!relationship) errors.push('Relationship is required');
  if (errors.length > 0) return { errors };
  return {
    payload: {
      contactName,
      relationship,
      address: str(g('Address')) || undefined,
      homePhone: str(g('Home Phone')) || undefined,
      mobile: str(g('Mobile')) || undefined,
      alternatePhone: str(g('Alternate Phone')) || undefined,
      email: str(g('Email')) || undefined,
      isPrimary: bool(g('Is Primary (Yes/No)')),
      remarks: str(g('Remarks')) || undefined,
    },
    errors: [],
  };
}

function parseBenefitRow(row: Record<string, unknown>, masters: BulkImportMasters): { payload?: BenefitRow; errors: string[] } {
  const g = (c: BenefitsColumn) => row[c];
  const code = str(g('Benefit Rate Code (see Reference Lists)'));
  if (!code) return { errors: ['Benefit Rate Code is required'] };
  const benefitRateId = byCode(masters.benefitRates, code);
  if (!benefitRateId) return { errors: [`Benefit Rate Code "${code}" not found`] };
  return { payload: { benefitRateId }, errors: [] };
}

function parseAssetRow(row: Record<string, unknown>, masters: BulkImportMasters): { payload?: AssetPayload; errors: string[] } {
  const g = (c: AssetColumn) => row[c];
  const typeName = str(g('Asset Type (see Reference Lists)'));
  const errors: string[] = [];
  if (!typeName) errors.push('Asset Type is required');
  const assetMasterId = typeName ? byName(masters.assetMasters, typeName) : undefined;
  if (typeName && !assetMasterId) errors.push(`Asset Type "${typeName}" not found`);
  const allocatedDate = toIsoDate(g('Issue Date (YYYY-MM-DD)')) ?? new Date().toISOString().slice(0, 10);
  if (errors.length > 0 || !assetMasterId) return { errors };
  return {
    payload: {
      assetMasterId,
      serialNumber: str(g('Serial Number')) || undefined,
      model: str(g('Model')) || undefined,
      assetValue: num(g('Asset Value')),
      allocatedDate,
      expectedReturnDate: toIsoDate(g('Expected Return Date (YYYY-MM-DD)')) ?? undefined,
      notes: str(g('Notes')) || undefined,
    },
    errors: [],
  };
}

function parseSkillRow(row: Record<string, unknown>): { payload?: SkillPayload; errors: string[] } {
  const g = (c: SkillColumn) => row[c];
  const skillName = str(g('Skill / Machine / Operation'));
  if (!skillName) return { errors: ['Skill / Machine / Operation is required'] };
  return {
    payload: {
      skillCategory: str(g('Skill Category')) || undefined,
      skillName,
      proficiencyLevel: str(g('Proficiency Level')) || undefined,
      levelPercentage: num(g('Level %')),
      certified: bool(g('Certified (Yes/No)')),
      certificateNumber: str(g('Certificate Number')) || undefined,
      certifiedDate: toIsoDate(g('Certified Date (YYYY-MM-DD)')) ?? undefined,
      expiryDate: toIsoDate(g('Expiry Date (YYYY-MM-DD)')) ?? undefined,
      evaluatedBy: str(g('Evaluated By')) || undefined,
      remarks: str(g('Remarks')) || undefined,
    },
    errors: [],
  };
}

/**
 * Reads all sheets and groups rows by the Device ID (Biometric) column.
 * Rows whose Device ID cell is blank are skipped (reported separately, not
 * silently dropped) — a blank Device ID can't be joined to anything.
 */
export function parseImportWorkbook(
  file: ArrayBuffer,
  masters: BulkImportMasters,
  existingCodes: Set<string>
): { rows: EmployeeImportRow[]; sheetsFound: string[]; blankCodeRows: { sheet: string; row: number }[] } {
  const wb = XLSX.read(file, { type: 'array', cellDates: true });
  const sheetsFound = wb.SheetNames;
  const byCodeMap = new Map<string, EmployeeImportRow>();
  const blankCodeRows: { sheet: string; row: number }[] = [];

  const ensure = (code: string): EmployeeImportRow => {
    let r = byCodeMap.get(code);
    if (!r) {
      r = {
        code,
        displayName: code,
        isNewEmployee: !existingCodes.has(code.toUpperCase()),
        basic: { present: false, errors: [] },
        jobProfile: { present: false, errors: [] },
        kyc: { present: false, errors: [] },
        personal: { present: false, errors: [] },
        passport: { present: false, errors: [] },
        education: [],
        experience: [],
        dependents: [],
        emergencyContacts: [],
        benefits: [],
        assets: [],
        skills: [],
        blocked: false,
        blockReasons: [],
        warnings: [],
      };
      byCodeMap.set(code, r);
    }
    return r;
  };

  // Emp ID rule, same as Add Employee: a NEW employee on the Basic sheet whose Device ID is blank gets
  // the next Emp ID automatically (highest E-number so far + 1, counting existing employees and every
  // Device ID in this file). Other sheets identify a person by Device ID, so a blank there still can't be joined.
  let nextEmpNo = 0;
  const noteCode = (c: string) => {
    const m = /^E(\d+)$/i.exec(c.trim());
    if (m) nextEmpNo = Math.max(nextEmpNo, Number(m[1]));
  };
  existingCodes.forEach(noteCode);
  for (const name of wb.SheetNames) {
    for (const r of sheetRows(wb, name) ?? []) noteCode(str(r[DEVICE_ID_COL]));
  }
  const autoCode = () => 'E' + String(++nextEmpNo).padStart(3, '0');

  function forEachRow(
    sheetName: string,
    fn: (code: string, row: Record<string, unknown>, rowNum: number, auto: boolean) => void,
    opts: { autoAssign?: boolean } = {}
  ) {
    const rows = sheetRows(wb, sheetName);
    if (!rows) return;
    rows.forEach((row, i) => {
      const rowNum = i + 2;
      let code = str(row[DEVICE_ID_COL]);
      let auto = false;
      // Only a row that actually has data (a first name) gets an ID — never a stray blank line.
      if (!code && opts.autoAssign && str(row['First Name'])) {
        code = autoCode();
        auto = true;
      }
      if (!code) {
        blankCodeRows.push({ sheet: sheetName, row: rowNum });
        return;
      }
      fn(code, row, rowNum, auto);
    });
  }

  // Tracks how many Basic rows each Device ID has seen so far, purely to
  // detect a duplicate — two different people can't legitimately share one
  // Device ID. A Device ID repeating across OTHER sheets (Job Profile, KYC,
  // ...) for the same person is normal and untouched by this.
  const basicRowsSeen = new Map<string, number>();
  forEachRow('Basic', (code, row, rowNum, auto) => {
    const entry = ensure(code);
    if (auto) entry.warnings.push(`Emp ID ${code} was assigned automatically (the Device ID column was blank). Other sheets can only be linked by Device ID.`);
    const { payload, errors } = parseBasicRow(row, masters);
    const seenCount = (basicRowsSeen.get(code) ?? 0) + 1;
    basicRowsSeen.set(code, seenCount);
    const allErrors = seenCount > 1
      ? [...errors, `Duplicate Biometric Code "${code}" — appears on more than one Basic sheet row (row ${rowNum})`]
      : errors;
    entry.basic = { present: true, payload, errors: allErrors };
    if (payload) entry.displayName = `${payload.firstName} ${payload.lastName}`.trim();
  }, { autoAssign: true });
  forEachRow('Job Profile', (code, row) => {
    const { payload, errors } = parseJobProfileRow(row);
    ensure(code).jobProfile = { present: true, payload, errors };
  });
  forEachRow('Personal & Contact', (code, row) => {
    const { payload, errors } = parsePersonalRow(row);
    ensure(code).personal = { present: true, payload, errors };
  });
  forEachRow('Passport', (code, row) => {
    const { payload, errors } = parsePassportRow(row);
    ensure(code).passport = { present: true, payload, errors };
  });
  forEachRow('KYC & Statutory', (code, row) => {
    const { payload, errors } = parseKycRow(row);
    ensure(code).kyc = { present: true, payload, errors };
  });
  forEachRow('Education', (code, row, rowNum) => {
    const { payload, errors } = parseEducationRow(row);
    ensure(code).education.push({ row: rowNum, payload, errors });
  });
  forEachRow('Experience', (code, row, rowNum) => {
    const { payload, errors } = parseExperienceRow(row);
    ensure(code).experience.push({ row: rowNum, payload, errors });
  });
  forEachRow('Dependents', (code, row, rowNum) => {
    const { payload, errors } = parseDependentRow(row);
    ensure(code).dependents.push({ row: rowNum, payload, errors });
  });
  forEachRow('Emergency Contacts', (code, row, rowNum) => {
    const { payload, errors } = parseEmergencyContactRow(row);
    ensure(code).emergencyContacts.push({ row: rowNum, payload, errors });
  });
  forEachRow('Benefits', (code, row, rowNum) => {
    const { payload, errors } = parseBenefitRow(row, masters);
    ensure(code).benefits.push({ row: rowNum, payload, errors });
  });
  forEachRow('Assets', (code, row, rowNum) => {
    const { payload, errors } = parseAssetRow(row, masters);
    ensure(code).assets.push({ row: rowNum, payload, errors });
  });
  forEachRow('Skills', (code, row, rowNum) => {
    const { payload, errors } = parseSkillRow(row);
    ensure(code).skills.push({ row: rowNum, payload, errors });
  });

  return { rows: Array.from(byCodeMap.values()), sheetsFound, blankCodeRows };
}

/**
 * Mandatory-sheet-presence + field-level validation on the five mandatory
 * sheets, mutating `blocked` / `blockReasons` on each row in place.
 * Repeatable-sheet row errors never block — they're collected into
 * `warnings` instead, and the write step simply skips those individual rows.
 */
export function validateBatch(rows: EmployeeImportRow[]): void {
  for (const r of rows) {
    const reasons: string[] = [];

    if (!r.basic.present) reasons.push('Missing on Basic sheet (mandatory)');
    else if (r.basic.errors.length) reasons.push(...r.basic.errors.map((e) => `Basic: ${e}`));

    if (!r.jobProfile.present) reasons.push('Missing on Job Profile sheet (mandatory)');
    else if (r.jobProfile.errors.length) reasons.push(...r.jobProfile.errors.map((e) => `Job Profile: ${e}`));

    if (!r.kyc.present) reasons.push('Missing on KYC & Statutory sheet (mandatory)');
    else if (r.kyc.errors.length) reasons.push(...r.kyc.errors.map((e) => `KYC: ${e}`));

    r.blockReasons = reasons;
    r.blocked = reasons.length > 0;

    const warnings: string[] = [];
    if (r.personal.errors.length) warnings.push(...r.personal.errors.map((e) => `Personal & Contact: ${e}`));
    if (r.passport.errors.length) warnings.push(...r.passport.errors.map((e) => `Passport: ${e}`));
    const repeatables: [string, RepeatableOutcome<unknown>[]][] = [
      ['Education', r.education], ['Experience', r.experience], ['Dependents', r.dependents],
      ['Emergency Contacts', r.emergencyContacts], ['Benefits', r.benefits], ['Assets', r.assets], ['Skills', r.skills],
    ];
    for (const [name, list] of repeatables) {
      for (const item of list) {
        if (item.errors.length) warnings.push(`${name} row ${item.row}: ${item.errors.join('; ')} — this row will be skipped`);
      }
    }
    r.warnings = warnings;
  }
}

/** Builds a workbook containing only the given rows' sheets, with Status/Error columns appended. */
export function buildErrorWorkbook(rows: EmployeeImportRow[], masters: BulkImportMasters): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  function addSingleSheet(name: string, columns: readonly string[], pick: (r: EmployeeImportRow) => { present: boolean; errors: string[] }) {
    const header = [...columns, 'Status', 'Error'];
    const body: (string | number)[][] = [];
    for (const r of rows) {
      const outcome = pick(r);
      const status = !outcome.present ? 'MISSING' : outcome.errors.length ? 'ERROR' : 'OK';
      const errorText = !outcome.present ? 'No row on this sheet for this Device ID' : outcome.errors.join('; ');
      const cells = columns.map((c) => (c === DEVICE_ID_COL ? r.code : ''));
      body.push([...cells, status, errorText]);
    }
    const sheet = XLSX.utils.aoa_to_sheet([header, ...body]);
    sheet['!cols'] = header.map(() => ({ wch: 22 }));
    XLSX.utils.book_append_sheet(wb, sheet, name);
  }

  addSingleSheet('Basic', BASIC_COLUMNS, (r) => r.basic);
  addSingleSheet('Job Profile', JOB_PROFILE_COLUMNS, (r) => r.jobProfile);
  addSingleSheet('KYC & Statutory', KYC_COLUMNS, (r) => r.kyc);

  const summary: (string | number)[][] = [
    ['Device ID (Biometric)', 'Name', 'Status', 'Blocking Reasons', 'Warnings (repeatable rows skipped)'],
    ...rows.map((r) => [r.code, r.displayName, r.blocked ? 'BLOCKED' : 'OK', r.blockReasons.join('; '), r.warnings.join('; ')]),
  ];
  const summarySheet = XLSX.utils.aoa_to_sheet(summary);
  summarySheet['!cols'] = [{ wch: 20 }, { wch: 24 }, { wch: 12 }, { wch: 60 }, { wch: 60 }];
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Summary');

  return wb;
}
