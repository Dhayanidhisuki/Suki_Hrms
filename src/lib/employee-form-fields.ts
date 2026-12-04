/**
 * Shared field definitions for the 4 Phase-1 Employee tabs — used by both
 * the Add Employee page and the profile's Basic/Personal/Contact/Job Profile
 * tabs, so Add and Edit never drift out of sync (spec: "Add and Edit must
 * share reusable form components").
 */

import type { FieldDef } from '@/components/ui';
import { STATE_OPTIONS } from './indiaRegions';

export type OptionList = {
  id: number;
  name: string;
  gradeId?: number | null;
  departmentId?: number | null;
  /** Shift masters carry their timing; shown in the Shift dropdown label. */
  startTime?: string | null;
  endTime?: string | null;
  /** Rotation plans carry their weekly sequence; shown in the plan label. */
  slots?: { sequenceOrder: number; shiftMaster?: { name: string } | null }[];
}[];

/** "Morning (06:00–14:00)" — so the Shift dropdown says when each shift runs. */
function shiftOptions(list: OptionList) {
  return list.map((s) => ({
    label: s.startTime && s.endTime ? `${s.name.trim()} (${s.startTime}–${s.endTime})` : s.name.trim(),
    value: s.id,
  }));
}

/** "3 week: Morning → Afternoon → Night" — so the plan dropdown shows the weekly order. */
function rotationPlanOptions(list: OptionList) {
  return list.map((p) => {
    const order = [...(p.slots ?? [])]
      .sort((a, b) => a.sequenceOrder - b.sequenceOrder)
      .map((s) => s.shiftMaster?.name?.trim())
      .filter(Boolean);
    return { label: order.length ? `${p.name.trim()}: ${order.join(' → ')}` : p.name.trim(), value: p.id };
  });
}

/**
 * Levels belong to a Grade (Level.gradeId). Given the grade currently chosen
 * on the employee form, keep only that grade's levels — plus any legacy
 * level that predates the link (gradeId null) so old data stays selectable.
 * No grade chosen → every level.
 */
export function levelsForGrade(levels: OptionList, gradeId: string | number | boolean | undefined): OptionList {
  const id = gradeId === undefined || gradeId === '' ? undefined : Number(gradeId);
  if (!id) return levels;
  return levels.filter((l) => l.gradeId == null || l.gradeId === id);
}

/**
 * Sub-departments belong to a Department (SubDepartment.departmentId). Given
 * the department chosen on the form, keep only that department's
 * sub-departments. No department chosen → every sub-department.
 */
export function subDepartmentsForDepartment(subDepartments: OptionList, departmentId: string | number | boolean | undefined): OptionList {
  const id = departmentId === undefined || departmentId === '' ? undefined : Number(departmentId);
  if (!id) return subDepartments;
  return subDepartments.filter((s) => s.departmentId == null || s.departmentId === id);
}

/**
 * Subcategory options from the Sub Category master (independent of
 * Category). The value is the name — JobInfo.subCategory stores text — and
 * the employee's current value stays selectable even when it is no longer
 * (or never was) in the master, since older records hold free-typed text.
 */
export function subCategoryOptions(
  subCategories: OptionList,
  current: string | number | boolean | undefined
): { label: string; value: string }[] {
  const names = new Map<string, string>();
  for (const s of subCategories) names.set(s.name.toLowerCase(), s.name);
  const options = [...names.values()].sort((a, b) => a.localeCompare(b)).map((name) => ({ label: name, value: name }));
  const cur = typeof current === 'string' ? current.trim() : '';
  if (cur && !names.has(cur.toLowerCase())) options.push({ label: cur + ' (not in master)', value: cur });
  return options;
}

export function toOptions(list: OptionList) {
  return list.map((o) => ({ label: o.name, value: o.id }));
}

/** Active cost centres only: what an employee may be given. */
export async function fetchCostCentres(): Promise<OptionList> {
  const list = await fetchAllMaster('cost-centres');
  return list.filter((c) => (c as { isActive?: boolean }).isActive !== false);
}

/** The cost centre a department's new joiners get — its first one by code, as for a candidate moved to Employee. */
export function departmentCostCentreId(costCentres: OptionList, departmentId: unknown): number | undefined {
  const id = Number(departmentId);
  if (!id) return undefined;
  return costCentres.find((c) => c.departmentId === id)?.id;
}

const codedOptions = (list: OptionList) =>
  list.map((o) => {
    const code = (o as { code?: string }).code;
    return { label: code ? `${o.name} (${code})` : o.name, value: o.id };
  });

export async function fetchAllMaster(path: string): Promise<OptionList> {
  const res = await fetch(`/api/masters/${path}?limit=500`);
  if (!res.ok) return [];
  const json = await res.json();
  return json.data ?? [];
}

export interface EmployeeRef {
  id: number;
  firstName: string;
  lastName: string;
  employeeCode: string;
  oldEmployeeCode: string | null;
}

/**
 * Reporting-manager options carry the Emp ID in the label, so typing it finds
 * the person.
 */
export async function fetchEmployeeRefs(excludeId?: number, activeOnly = false): Promise<EmployeeRef[]> {
  const res = await fetch('/api/employees?limit=500');
  if (!res.ok) return [];
  const json = await res.json();
  // A deactivated, terminated or resigned employee cannot be a reporting manager: `activeOnly` leaves them out.
  const isActive = (e: { isActive?: boolean; status?: string }) => e.isActive !== false && !['terminated', 'resigned'].includes(e.status ?? '');
  const list: EmployeeRef[] = (json.data ?? [])
    .filter((e: { isActive?: boolean; status?: string }) => !activeOnly || isActive(e))
    .map((e: EmployeeRef) => ({
      id: e.id,
      firstName: e.firstName,
      lastName: e.lastName,
      employeeCode: e.employeeCode,
      oldEmployeeCode: e.oldEmployeeCode,
    }));
  return excludeId ? list.filter((e) => e.id !== excludeId) : list;
}

export function toReportingManagerOptions(list: EmployeeRef[]) {
  return list.map((e) => ({
    label: `${e.firstName} ${e.lastName}${e.oldEmployeeCode ? ` — ${e.oldEmployeeCode}` : ''}`,
    value: e.id,
  }));
}

export interface BasicFieldOptions {
  companies: OptionList;
  units: OptionList;
  departments: OptionList;
  subDepartments: OptionList;
  designations: OptionList;
  employeeTypes: OptionList;
  categories: OptionList;
  subCategories: OptionList;
  grades: OptionList;
  levels: OptionList;
  shiftMasters: OptionList;
  shiftRotationPlans: OptionList;
  reportingManagers: EmployeeRef[];
  /** Add Employee only. Left out on the profile, where a cost centre changes through a dated job change. */
  costCentres?: OptionList;
}

/**
 * @param values Current form values, when the caller can supply them — used
 *   to narrow the Level list to the selected Grade. Omit for the unfiltered
 *   list (e.g. when the form is built once before any value exists).
 */
export function buildBasicFields(
  opts: BasicFieldOptions,
  values?: Record<string, string | number | boolean | undefined>
): FieldDef[] {
  const levelOptions = toOptions(levelsForGrade(opts.levels, values?.gradeId));
  const gradeChosen = values?.gradeId !== undefined && values?.gradeId !== '';
  const subCategoryOpts = subCategoryOptions(opts.subCategories, values?.subCategory);
  return [
    {
      name: 'title',
      label: 'Title',
      type: 'select',
      options: [
        { label: 'Mr', value: 'Mr' },
        { label: 'Mrs', value: 'Mrs' },
        { label: 'Ms', value: 'Ms' },
        { label: 'Dr', value: 'Dr' },
      ],
    },
    { name: 'firstName', label: 'First Name', type: 'text', required: true },
    { name: 'middleName', label: 'Middle Name', type: 'text' },
    { name: 'lastName', label: 'Last Name', type: 'text' },
    { name: 'fatherName', label: "Father's Name", type: 'text' },
    { name: 'officeEmail', label: 'Office Email ID', type: 'email', helpText: 'Used for salary processed / payslip notifications. Falls back to personal email if empty.' },
    { name: 'issuedMobileNumber', label: 'Official Mobile No', type: 'text', maxLength: 20, helpText: 'Company-issued mobile number, if any.' },
    {
      name: 'oldEmployeeCode',
      label: 'Emp ID (Biometric)',
      type: 'text',
      helpText: 'The company’s own ID, the same as on the biometric device. Filled automatically when Masters > Employee ID numbers it; type another to change it.',
    },
    { name: 'companyId', label: 'Company', type: 'select', required: true, options: toOptions(opts.companies) },
    { name: 'unitId', label: 'Unit / Branch / Site', type: 'select', options: toOptions(opts.units) },
    { name: 'departmentId', label: 'Department', type: 'select', required: true, options: toOptions(opts.departments) },
    {
      name: 'subDepartmentId',
      label: 'Sub Department',
      type: 'select',
      options: toOptions(subDepartmentsForDepartment(opts.subDepartments, values?.departmentId)),
      helpText: values?.departmentId ? undefined : 'Choose a Department to see only its sub-departments.',
    },
    ...(opts.costCentres
      ? [{
          name: 'costCentreId',
          label: 'Cost Centre',
          type: 'select' as const,
          options: codedOptions(opts.costCentres),
          helpText: 'Where the salary is booked. Filled from the department when it has one; change it if needed.',
        }]
      : []),
    { name: 'designationId', label: 'Designation', type: 'select', required: true, options: toOptions(opts.designations) },
    { name: 'employeeTypeId', label: 'Employee Type', type: 'select', required: true, options: toOptions(opts.employeeTypes) },
    { name: 'categoryId', label: 'Category', type: 'select', options: toOptions(opts.categories) },
    {
      name: 'subCategory',
      label: 'Subcategory',
      type: 'select',
      options: subCategoryOpts,
      helpText: 'Maintained on Masters > Employee Categories > Sub Categories.',
    },
    { name: 'gradeId', label: 'Grade', type: 'select', options: toOptions(opts.grades) },
    {
      name: 'levelId',
      label: 'Level',
      type: 'select',
      options: levelOptions,
      helpText: gradeChosen ? 'Levels under the selected Grade.' : 'Choose a Grade to narrow the levels to that grade.',
    },
    { name: 'additionalRole', label: 'Additional Role', type: 'text' },
    {
      name: 'reportingManagerId',
      label: 'Reporting Manager',
      type: 'select',
      options: toReportingManagerOptions(opts.reportingManagers),
    },
    {
      name: 'secondReportingManagerId',
      label: 'Second Reporting Manager',
      type: 'select',
      options: toReportingManagerOptions(opts.reportingManagers),
      helpText: 'Skip-level / second manager (optional).',
    },
    {
      name: 'status',
      label: 'Employee Status',
      type: 'select',
      options: [
        { label: 'Active', value: 'active' },
        { label: 'On Leave', value: 'on-leave' },
        { label: 'Terminated', value: 'terminated' },
        { label: 'Resigned', value: 'resigned' },
      ],
    },
    { name: 'joinDate', label: 'Date of Joining', type: 'date', required: true },
    {
      name: 'probationPeriodMonths',
      label: 'Probation Period (months)',
      type: 'select',
      options: [
        { label: '3', value: 3 },
        { label: '6', value: 6 },
        { label: '9', value: 9 },
        { label: '12', value: 12 },
      ],
    },
    {
      name: 'probationEndDate',
      label: 'Probation End Date',
      type: 'date',
      disabled: true,
      helpText: 'Calculated automatically from Date of Joining + Probation Period',
    },
    {
      name: 'confirmationDate',
      label: 'Confirmation Date',
      type: 'date',
      disabled: true,
      helpText: 'Set automatically when confirmation is approved — see Employees > Lifecycle > Confirmation',
    },
    // One choice, then one picker: a fixed shift shows only "Shift"; a weekly
    // rotation shows only "Rotation Plan". The hidden one keeps its value in
    // the form, and the API already ignores the plan for a fixed shift.
    {
      name: 'shiftAssignmentType',
      label: 'Shift Type',
      type: 'select',
      defaultValue: 'GENERAL',
      options: [
        { label: 'Fixed shift (same shift every day)', value: 'GENERAL' },
        { label: 'Weekly rotation (shift changes every week)', value: 'ROTATIONAL' },
      ],
    },
    ...(values?.shiftAssignmentType === 'ROTATIONAL'
      ? [
          {
            name: 'shiftRotationPlanId',
            label: 'Rotation Plan',
            type: 'select' as const,
            options: rotationPlanOptions(opts.shiftRotationPlans),
            helpText: 'Each week the employee moves to the next shift in this order. Plans are set up in Masters › Shift Rotation Plans.',
          },
        ]
      : [
          {
            name: 'shiftMasterId',
            label: 'Shift',
            type: 'select' as const,
            options: shiftOptions(opts.shiftMasters),
            helpText: 'The shift this employee works every day.',
          },
        ]),
  ];
}

export function buildPersonalFields(): FieldDef[] {
  return [
    {
      name: 'gender',
      label: 'Gender',
      type: 'select',
      options: [
        { label: 'Male', value: 'male' },
        { label: 'Female', value: 'female' },
        { label: 'Other', value: 'other' },
      ],
    },
    { name: 'dateOfBirth', label: 'Date of Birth', type: 'date' },
    {
      name: 'maritalStatus',
      label: 'Marital Status',
      type: 'select',
      options: [
        { label: 'Single', value: 'single' },
        { label: 'Married', value: 'married' },
      ],
    },
    { name: 'marriageDate', label: 'Marriage Date', type: 'date' },
    { name: 'numberOfChildren', label: 'Number of Children', type: 'number', min: 0 },
    { name: 'personalEmail', label: 'Personal Email', type: 'email' },
    { name: 'nationality', label: 'Nationality', type: 'text' },
    { name: 'bloodGroup', label: 'Blood Group', type: 'text' },
    { name: 'religion', label: 'Religion', type: 'text' },
    { name: 'heightCm', label: 'Height (cm)', type: 'number' },
    { name: 'weightKg', label: 'Weight (kg)', type: 'number' },
    { name: 'shirtSize', label: 'Shirt Size', type: 'text' },
    { name: 'pantSize', label: 'Pant Size', type: 'text' },
    { name: 'shoeSize', label: 'Shoe Size', type: 'text' },
    { name: 'mobileDeductionApplicable', label: 'Mobile Deduction Applicable', type: 'checkbox' },
    { name: 'canteenAllowanceApplicable', label: 'Canteen Allowance Applicable', type: 'checkbox' },
    { name: 'loanInstalmentMonth', label: 'Loan Instalment Month', type: 'text' },
    { name: 'physicallyChallenged', label: 'Physically Challenged', type: 'checkbox' },
    { name: 'physicallyChallengedCategory', label: 'Physically Challenged Category', type: 'text' },
    { name: 'internationalWorker', label: 'International Worker', type: 'checkbox' },
    { name: 'ndaDocument', label: 'NDA Document', type: 'checkbox' },
    { name: 'fitnessCertificate', label: 'Fitness Certificate', type: 'checkbox' },
  ];
}

// From Organization.rpt — STATE / STATE_CD (32 rows), now kept with the
// district list in src/lib/indiaRegions.ts so every address form shares it.

/**
 * `sameAsPermanent` disables + visually locks the present-address fields,
 * since syncPresentAddressIfSame keeps them mirrored automatically while
 * it's checked — editing them directly would just be overwritten.
 */
export function buildContactFields(sameAsPermanent = false): FieldDef[] {
  return [
    { name: 'permanentAddressLine1', label: 'Permanent Address Line 1', type: 'text' },
    { name: 'permanentAddressLine2', label: 'Permanent Address Line 2', type: 'text' },
    { name: 'permanentCity', label: 'Permanent City', type: 'text' },
    { name: 'permanentState', label: 'Permanent State', type: 'select', options: STATE_OPTIONS },
    { name: 'permanentPincode', label: 'Permanent PIN Code', type: 'text' },
    { name: 'permanentMobile', label: 'Mobile No', type: 'text', maxLength: 10 },
    { name: 'sameAsPermanent', label: 'Present Same as Permanent', type: 'checkbox' },
    { name: 'presentAddressLine1', label: 'Present Address Line 1', type: 'text', disabled: sameAsPermanent },
    { name: 'presentAddressLine2', label: 'Present Address Line 2', type: 'text', disabled: sameAsPermanent },
    { name: 'presentCity', label: 'Present City', type: 'text', disabled: sameAsPermanent },
    { name: 'presentState', label: 'Present State', type: 'select', options: STATE_OPTIONS, disabled: sameAsPermanent },
    { name: 'presentPincode', label: 'Present PIN Code', type: 'text', disabled: sameAsPermanent },
    { name: 'presentMobile', label: 'Mobile No', type: 'text', maxLength: 10, disabled: sameAsPermanent },
  ];
}

const PRESENT_TO_PERMANENT_MAP: Record<string, string> = {
  presentAddressLine1: 'permanentAddressLine1',
  presentAddressLine2: 'permanentAddressLine2',
  presentCity: 'permanentCity',
  presentState: 'permanentState',
  presentPincode: 'permanentPincode',
  presentMobile: 'permanentMobile',
};

/**
 * Applies one field change to a Contact Details `values` object, and — when
 * `sameAsPermanent` is (or becomes) true — mirrors every present-address
 * field from its permanent-address counterpart in the same update, so the
 * UI reflects the copy immediately rather than only on save.
 */
export function applyContactFieldChange(
  values: Record<string, string | number | boolean | undefined>,
  name: string,
  value: string | number | boolean
): Record<string, string | number | boolean | undefined> {
  const next = { ...values, [name]: value };
  const isNowSame = name === 'sameAsPermanent' ? Boolean(value) : Boolean(next.sameAsPermanent);
  const permanentFieldChanged = name.startsWith('permanent');

  if (isNowSame && (name === 'sameAsPermanent' || permanentFieldChanged)) {
    for (const [presentKey, permanentKey] of Object.entries(PRESENT_TO_PERMANENT_MAP)) {
      next[presentKey] = next[permanentKey];
    }
  }

  return next;
}

/**
 * Probation End Date = Date of Joining + Probation Period (months). Shared
 * by the client (live display) and the server (authoritative recompute on
 * every save — the client's displayed value is never trusted directly).
 */
export function calculateProbationEndDate(
  joinDate: Date | string | undefined | null,
  probationPeriodMonths: number | undefined | null
): Date | null {
  if (!joinDate || !probationPeriodMonths) return null;
  const d = new Date(joinDate);
  if (Number.isNaN(d.getTime())) return null;
  d.setMonth(d.getMonth() + probationPeriodMonths);
  return d;
}

/**
 * Applies one field change to a Basic Details `values` object and — when
 * Date of Joining or Probation Period changes — recomputes the displayed
 * (read-only) Probation End Date immediately. Also runs every change
 * through applyContactFieldChange, which is a no-op outside Contact
 * Details, so both tabs' pages can share one handler.
 */
export function applyEmployeeFieldChange(
  values: Record<string, string | number | boolean | undefined>,
  name: string,
  value: string | number | boolean
): Record<string, string | number | boolean | undefined> {
  const next = applyContactFieldChange(values, name, value);

  // Sub-department belongs to Department — changing the department invalidates it.
  if (name === 'departmentId' && String(value) !== String(values.departmentId ?? '')) {
    next.subDepartmentId = undefined;
  }

  // Level belongs to Grade — changing the grade invalidates the chosen level.
  if (name === 'gradeId' && String(value) !== String(values.gradeId ?? '')) {
    next.levelId = undefined;
  }

  if (name === 'joinDate' || name === 'probationPeriodMonths') {
    const joinDate = (name === 'joinDate' ? value : next.joinDate) as string | undefined;
    const months = (name === 'probationPeriodMonths' ? value : next.probationPeriodMonths) as
      | number
      | undefined;
    const computed = calculateProbationEndDate(joinDate, months);
    next.probationEndDate = computed ? computed.toISOString().slice(0, 10) : undefined;
  }

  return next;
}

/**
 * `insuranceSlabs`: the insurance deduction's slabs (Masters > Salary
 * Components, e.g. [1000, 600]). `values`: the form's live values — the Slab
 * picker shows only while Insurance Applicable is ticked.
 */
export function buildJobProfileFields(insuranceSlabs: number[] = [], values: Record<string, unknown> = {}): FieldDef[] {
  const current = values.insuranceAmount != null && values.insuranceAmount !== '' ? Number(values.insuranceAmount) : null;
  const slabOptions = [...insuranceSlabs, ...(current != null && current > 0 && !insuranceSlabs.includes(current) ? [current] : [])].map((n) => ({
    label: `₹${n.toLocaleString('en-IN')} / month`,
    value: String(n),
  }));
  const slabField: FieldDef[] =
    values.insuranceApplicable === true && slabOptions.length > 0
      ? [{ name: 'insuranceAmount', label: 'Insurance Slab', type: 'select', required: true, options: slabOptions, helpText: 'Deducted every month in payroll.' }]
      : [];
  return [
    {
      name: 'wageType',
      label: 'Wage Type',
      type: 'select',
      options: [
        { label: 'Monthly', value: 'monthly' },
        { label: 'Daily', value: 'daily' },
        { label: 'Hourly', value: 'hourly' },
      ],
    },
    {
      name: 'paymentMode',
      label: 'Payment Mode',
      type: 'select',
      options: [
        { label: 'Bank', value: 'bank' },
        { label: 'Cash', value: 'cash' },
        { label: 'Cheque', value: 'cheque' },
      ],
    },
    { name: 'petrolAllowance', label: 'Petrol Allowance', type: 'checkbox' },
    { name: 'pfApplicable', label: 'PF Applicable', type: 'checkbox' },
    { name: 'esiApplicable', label: 'ESI Applicable', type: 'checkbox' },
    { name: 'professionalTaxApplicable', label: 'Professional Tax Applicable', type: 'checkbox' },
    { name: 'bonusApplicable', label: 'Bonus Applicable', type: 'checkbox' },
    {
      name: 'insuranceApplicable',
      label: 'Insurance Applicable',
      type: 'checkbox',
      helpText: 'Ticked: pick the slab; payroll deducts it every month. Unticked: no insurance deduction.',
    },
    ...slabField,
    { name: 'ltaEligible', label: 'LTA/UTA Eligible', type: 'checkbox' },
    {
      name: 'pfRestrictionAmount',
      label: 'PF Restriction Amount',
      type: 'number',
      helpText: 'Caps this employee\'s PF wage below the statutory ceiling (e.g. restrict to 15000 even if gross is higher). Leave blank to use only the statutory ceiling.',
    },
    { name: 'overtimeAllowed', label: 'Overtime Allowed', type: 'checkbox' },
    { name: 'overtimeFactor', label: 'Overtime Factor', type: 'number', step: '0.1' },
    { name: 'overtimeRatePerHour', label: 'Overtime Rate / Hour', type: 'number' },
    { name: 'lossOfMinutesDeductionApplicable', label: 'Loss of Minutes Deduction Applicable', type: 'checkbox' },
    { name: 'allowedLossOfMinutes', label: 'Allowed Loss of Minutes', type: 'number' },
    { name: 'numberOfLeavesAllowed', label: 'Number of Leaves Allowed', type: 'number' },
    { name: 'permissionRequestAllowed', label: 'Permission Request Allowed', type: 'checkbox' },
    { name: 'permissionHours', label: 'Permission Hours', type: 'number' },
    { name: 'companyContact1', label: 'Company Contact 1', type: 'text' },
    { name: 'companyContact2', label: 'Company Contact 2', type: 'text' },
    { name: 'ipAddress1', label: 'IP Address 1', type: 'text' },
    { name: 'ipAddress2', label: 'IP Address 2', type: 'text' },
  ];
}

// ─── Phase 2 tabs — repeatable-record field defs ─────────────────────────────

export function buildEducationFields(): FieldDef[] {
  return [
    { name: 'qualification', label: 'Qualification', type: 'text', required: true, placeholder: 'e.g. B.Tech' },
    { name: 'institution', label: 'Institution Name', type: 'text' },
    { name: 'university', label: 'University', type: 'text' },
    { name: 'yearOfPassing', label: 'Year of Passing', type: 'number', min: 1900, max: 2100 },
    { name: 'percentage', label: 'Percentage / Grade', type: 'number', min: 0, max: 100 },
  ];
}

export function buildExperienceFields(): FieldDef[] {
  return [
    { name: 'companyName', label: 'Company Name', type: 'text', required: true },
    { name: 'designation', label: 'Previous Designation', type: 'text', required: true },
    { name: 'fromDate', label: 'From Date', type: 'date', required: true },
    { name: 'toDate', label: 'To Date', type: 'date' },
    { name: 'lastDrawnSalary', label: 'Last Drawn Salary', type: 'number' },
    { name: 'reasonForLeaving', label: 'Reason for Leaving', type: 'textarea' },
  ];
}

export function buildDependentFields(): FieldDef[] {
  return [
    { name: 'name', label: 'Dependent Name', type: 'text', required: true },
    {
      name: 'relationship',
      label: 'Relationship',
      type: 'select',
      required: true,
      options: [
        { label: 'Spouse', value: 'spouse' },
        { label: 'Son', value: 'son' },
        { label: 'Daughter', value: 'daughter' },
        { label: 'Father', value: 'father' },
        { label: 'Mother', value: 'mother' },
        { label: 'Other', value: 'other' },
      ],
    },
    { name: 'dateOfBirth', label: 'Date of Birth', type: 'date' },
    { name: 'isDependent', label: 'Is Dependent', type: 'checkbox', defaultValue: true },
  ];
}

export function buildEmergencyContactFields(): FieldDef[] {
  return [
    { name: 'contactName', label: 'Contact Name', type: 'text', required: true },
    { name: 'relationship', label: 'Relationship', type: 'text', required: true },
    { name: 'mobile', label: 'Mobile Number', type: 'text', maxLength: 10 },
    { name: 'homePhone', label: 'Home Phone Number', type: 'text' },
    { name: 'alternatePhone', label: 'Alternate Phone Number', type: 'text' },
    { name: 'email', label: 'Email', type: 'email' },
    { name: 'address', label: 'Address', type: 'textarea' },
    { name: 'isPrimary', label: 'Primary Contact', type: 'checkbox' },
    { name: 'remarks', label: 'Remarks', type: 'textarea' },
  ];
}

export function buildSkillFields(): FieldDef[] {
  return [
    { name: 'skillCategory', label: 'Skill Category', type: 'text' },
    { name: 'skillName', label: 'Skill / Machine / Operation', type: 'text', required: true },
    {
      name: 'proficiencyLevel',
      label: 'Proficiency Level',
      type: 'select',
      options: [
        { label: 'Beginner', value: 'beginner' },
        { label: 'Intermediate', value: 'intermediate' },
        { label: 'Advanced', value: 'advanced' },
        { label: 'Expert', value: 'expert' },
      ],
    },
    { name: 'levelPercentage', label: 'Level Percentage', type: 'number', min: 0, max: 100 },
    { name: 'certified', label: 'Certified', type: 'checkbox' },
    { name: 'certificateNumber', label: 'Certificate Number', type: 'text' },
    { name: 'certifiedDate', label: 'Certified Date', type: 'date' },
    { name: 'expiryDate', label: 'Expiry Date', type: 'date' },
    { name: 'evaluatedBy', label: 'Evaluated By', type: 'text' },
    { name: 'remarks', label: 'Remarks', type: 'textarea' },
  ];
}

export function buildPassportFields(): FieldDef[] {
  return [
    { name: 'passportNumber', label: 'Passport Number', type: 'text' },
    { name: 'placeOfIssue', label: 'Place of Issue', type: 'text' },
    { name: 'countryOfIssue', label: 'Country of Issue', type: 'text' },
    { name: 'issueDate', label: 'Issue Date', type: 'date' },
    { name: 'expiryDate', label: 'Expiry Date', type: 'date' },
    {
      name: 'verificationStatus',
      label: 'Verification Status',
      type: 'select',
      options: [
        { label: 'Pending', value: 'pending' },
        { label: 'Verified', value: 'verified' },
        { label: 'Rejected', value: 'rejected' },
      ],
    },
  ];
}

export function buildKycFields(): FieldDef[] {
  return [
    { name: 'pfNumber', label: 'PF Number', type: 'text', maxLength: 30 },
    { name: 'uanNumber', label: 'UAN Number', type: 'text', maxLength: 20 },
    { name: 'esiNumber', label: 'ESI Number', type: 'text', maxLength: 20 },
    { name: 'panNumberMasked', label: 'PAN Number (on file)', type: 'text', disabled: true },
    { name: 'panNumber', label: 'New PAN Number', type: 'text', placeholder: 'Leave blank to keep the value on file', maxLength: 10 },
    { name: 'aadhaarNumberMasked', label: 'Aadhaar Number (on file)', type: 'text', disabled: true },
    { name: 'aadhaarNumber', label: 'New Aadhaar Number', type: 'text', placeholder: 'Leave blank to keep the value on file', maxLength: 12 },
    { name: 'drivingLicenceNumber', label: 'Driving Licence Number', type: 'text', maxLength: 30 },
    { name: 'drivingLicenceExpiry', label: 'Driving Licence Expiry', type: 'date' },
    { name: 'electionCardNumber', label: 'Election Card Number', type: 'text', maxLength: 30 },
    { name: 'rationCardNumber', label: 'Ration Card Number', type: 'text', maxLength: 30 },
    {
      name: 'verificationStatus',
      label: 'Verification Status',
      type: 'select',
      options: [
        { label: 'Pending', value: 'pending' },
        { label: 'Verified', value: 'verified' },
        { label: 'Rejected', value: 'rejected' },
      ],
    },
    { name: 'bankName', label: 'Bank Name', type: 'text', maxLength: 100 },
    { name: 'branchName', label: 'Branch Name', type: 'text', maxLength: 100 },
    { name: 'accountNumber', label: 'Account Number', type: 'text', maxLength: 30 },
    { name: 'ifscCode', label: 'IFSC Code', type: 'text', maxLength: 20 },
    {
      name: 'accountType',
      label: 'Account Type',
      type: 'select',
      options: [
        { label: 'Savings', value: 'savings' },
        { label: 'Current', value: 'current' },
        { label: 'Salary', value: 'salary' },
      ],
    },
  ];
}

export function buildCtcFields(): FieldDef[] {
  return [
    { name: 'effectiveFrom', label: 'Effective From', type: 'date', required: true },
    { name: 'basic', label: 'Basic', type: 'number', min: 0, required: true },
    { name: 'hra', label: 'HRA', type: 'number', min: 0 },
    { name: 'specialAllowance', label: 'Special Allowance', type: 'number', min: 0 },
    { name: 'conveyanceAllowance', label: 'Conveyance Allowance', type: 'number', min: 0 },
    { name: 'washAllowance', label: 'Wash Allowance', type: 'number', min: 0 },
    { name: 'canteen', label: 'Canteen', type: 'number', min: 0 },
    { name: 'dislocationAllowance', label: 'Dislocation Allowance', type: 'number', min: 0 },
    { name: 'otherAllowance', label: 'Other Allowance', type: 'number', min: 0 },
    { name: 'shiftAllowance', label: 'Shift Allowance', type: 'number', min: 0 },
    { name: 'attendanceBonus', label: 'Attendance Bonus', type: 'number', min: 0 },
    { name: 'bonus', label: 'Bonus', type: 'number', min: 0 },
    { name: 'lta', label: 'LTA', type: 'number', min: 0 },
    { name: 'medicalClaim', label: 'Medical Claim', type: 'number', min: 0 },
    { name: 'employeePf', label: 'Employee PF', type: 'number', min: 0 },
    { name: 'employeeEsi', label: 'Employee ESI', type: 'number', min: 0 },
    { name: 'employerPf', label: 'Employer PF', type: 'number', min: 0 },
    { name: 'employerEsi', label: 'Employer ESI', type: 'number', min: 0 },
    { name: 'gratuity', label: 'Gratuity', type: 'number', min: 0 },
    { name: 'otherBenefits', label: 'Other Benefits', type: 'number', min: 0 },
    { name: 'nonMonetaryBenefits', label: 'Non-Monetary Benefits', type: 'number', min: 0 },
    { name: 'monthlyCtc', label: 'Monthly CTC', type: 'number', min: 0, required: true },
    { name: 'annualCtc', label: 'Annual CTC', type: 'number', min: 0, required: true },
  ];
}

export function buildAssetFields(assetMasters: OptionList): FieldDef[] {
  return [
    { name: 'assetMasterId', label: 'Asset Type', type: 'select', required: true, options: toOptions(assetMasters) },
    { name: 'serialNumber', label: 'Serial Number', type: 'text', maxLength: 50 },
    { name: 'make', label: 'Make', type: 'text', maxLength: 50, placeholder: 'e.g. Dell' },
    { name: 'model', label: 'Model', type: 'text', maxLength: 100, placeholder: 'e.g. Latitude 5440' },
    { name: 'ram', label: 'RAM', type: 'text', maxLength: 30, placeholder: 'e.g. 8 GB' },
    { name: 'rom', label: 'ROM', type: 'text', maxLength: 30, placeholder: 'e.g. 256 GB SSD' },
    { name: 'os', label: 'OS', type: 'text', maxLength: 50, placeholder: 'e.g. Windows 11' },
    { name: 'ipAddress', label: 'IP Address', type: 'text', maxLength: 45, placeholder: 'e.g. 192.168.1.25' },
    { name: 'assetValue', label: 'Asset Value', type: 'number', min: 0 },
    { name: 'allocatedDate', label: 'Issue Date', type: 'date', required: true },
    { name: 'expectedReturnDate', label: 'Expected Return Date', type: 'date' },
    { name: 'returnedDate', label: 'Actual Return Date', type: 'date' },
    { name: 'notes', label: 'Comments', type: 'textarea' },
  ];
}

/**
 * Employee profile → Projects tab. The project select is the only field that
 * differs from the master-side form (which picks the employee instead); the
 * four detail fields are shared via ASSIGNMENT_DETAIL_FIELDS.
 */
export function buildProjectAssignmentFields(
  projects: Array<{ id: number; name: string; code?: string; isActive?: boolean }>,
  detailFields: FieldDef[]
): FieldDef[] {
  return [
    {
      name: 'projectId',
      label: 'Project',
      type: 'select',
      required: true,
      typeToSearch: true,
      span: 'full',
      options: projects
        .filter((p) => p.isActive !== false)
        .map((p) => ({ label: p.code ? `${p.code} — ${p.name}` : p.name, value: p.id })),
    },
    ...detailFields,
  ];
}

export function buildExitFields(): FieldDef[] {
  return [
    {
      name: 'exitReason',
      label: 'Exit Reason',
      type: 'select',
      required: true,
      options: [
        { label: 'Resignation', value: 'resignation' },
        { label: 'Termination', value: 'termination' },
        { label: 'Retirement', value: 'retirement' },
        { label: 'Redundancy', value: 'redundancy' },
        { label: 'Contract Completion', value: 'contract-completion' },
        { label: 'Other', value: 'other' },
      ],
    },
    { name: 'exitComments', label: 'Comments', type: 'textarea', helpText: 'Additional comments or details about the exit' },
    { name: 'noDueFormAttachment', label: 'No Due Form', type: 'file', helpText: 'Upload the No Due Form document' },
    { name: 'exitInterviewAttachment', label: 'Exit Interview Document', type: 'file', helpText: 'Upload the Exit Interview form' },
    { name: 'finalSettlementAmount', label: 'Final Settlement Amount', type: 'number', min: 0 },
    { name: 'exitDate', label: 'Exit Date', type: 'date', required: true },
  ];
}
