/**
 * Zod validation schemas for Master Setup tables.
 * Shared validation core — used by API routes and client-side forms.
 */

import { z } from 'zod';
import { startDateAllowed } from '../salaryCycle';
import { columnMappingProblem } from '../payroll/bankFileFormat';
import { LOM_COUNT_METHODS } from '../lomCounts';

// ─── Pattern A: Simple master (code + name + description) ────────────────────

const simpleMasterSchema = z.object({
  code: z.string().min(1).max(20),
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional().nullable(),
  isActive: z.boolean().default(true),
});

/**
 * An optional numeric field fed by a plain HTML number input, which sends
 * '' rather than omitting the key when left blank — z.coerce would turn
 * that into NaN, so '' is normalized to null first (an explicit clear),
 * distinct from the key being absent from the payload entirely (which
 * stays undefined via .optional() and leaves it out of parsed.data).
 *
 * Normalizing to undefined here (as this used to) was a bug: every one of
 * these fields is edited through a full-form PUT (SingleConfigPage/
 * FormModal always sends every field), so a cleared field always arrives as
 * '', never omitted. Collapsing that to undefined made the value vanish
 * from parsed.data, and Prisma's update/create silently skip undefined
 * keys — so clearing a field like LOM Config's "Daily LOM Cap" back to
 * blank ("blank = no cap") looked like it saved but left the old value in
 * the database untouched.
 */
function optionalNumber<T extends z.ZodTypeAny>(inner: T) {
  return z.preprocess((v) => (v === '' ? null : v), inner.nullable().optional());
}

// Sanctioned headcount — Department, Sub-Department, Designation (KUN BRD
// review, 2026-09-10). "Current" headcount is derived, never written here.
const sanctionedHeadcountField = optionalNumber(z.coerce.number().int().min(0));

export const departmentSchema = simpleMasterSchema.extend({
  sanctionedHeadcount: sanctionedHeadcountField,
});
export const designationSchema = simpleMasterSchema
  .extend({
    budget: optionalNumber(z.coerce.number().min(0)),
    experienceYears: optionalNumber(z.coerce.number().min(0).max(60)),
    qualification: z.string().max(200).nullable().optional(),
    sanctionedHeadcount: sanctionedHeadcountField,
    // Reporting Structure (KUN BRD review, 2026-09-10).
    reportsToId: optionalNumber(z.coerce.number().int().positive()),
  })
  .extend({ code: z.string().max(20).optional() });

// Site Master (KUN BRD review, 2026-09-10) — company-scoped physical
// location; Unit is the legal/org entity, kept separate.
export const siteSchema = z.object({
  code: z.string().max(20).optional(),
  name: z.string().min(1).max(100),
  address: z.string().max(500).optional().nullable(),
  city: z.string().max(100).optional().nullable(),
  state: z.string().max(100).optional().nullable(),
  pinCode: z.string().max(10).optional().nullable(),
  companyId: z.number().int().positive(),
  // Geofence for mobile check-in/check-out — all optional, a site without
  // them simply isn't geofenced.
  latitude: optionalNumber(z.coerce.number().min(-90).max(90)),
  longitude: optionalNumber(z.coerce.number().min(-180).max(180)),
  radiusMeters: optionalNumber(z.coerce.number().int().positive()),
  isActive: z.boolean().default(true),
});
// Code is server-generated for these two (ET001.../CAT001...) — the admin
// never types it, so it's optional on the wire and ignored if sent.
export const employeeTypeSchema = simpleMasterSchema.extend({ code: z.string().max(20).optional() });
export const categorySchema = simpleMasterSchema.extend({ code: z.string().max(20).optional() });
// Sub Category — independent simple master (migration 20261017120000). Code is server-generated (SUB001…).
export const subCategorySchema = simpleMasterSchema.extend({ code: z.string().max(20).optional() });
// Grade is defined under a Designation (migration 000022), or, as a band,
// under several at once via GradeDesignationMapping (migration
// 20261105100000) — designationIds carries that list; designationId stays
// for a legacy single-designation grade and is ignored once designationIds
// is sent, which must then name at least one designation.
// Code is server-generated (GRD001…) like employee-types/categories.
export const gradeSchema = simpleMasterSchema.extend({
  code: z.string().max(20).optional(),
  designationId: z.coerce.number().int().positive().optional().nullable(),
  designationIds: z.array(z.coerce.number().int().positive()).min(1, 'Select at least one designation').optional(),
});
// Level is defined under a Grade (migration 000023).
// Code is server-generated (LVL001…).
export const levelSchema = simpleMasterSchema.extend({
  code: z.string().max(20).optional(),
  gradeId: z.coerce.number().int().positive(),
});
// KUN BRD review (2026-09-10): sanctionable min/max amount.
export const loanTypeSchema = simpleMasterSchema.extend({
  // Code is server-generated (LN001…) like employee-types/categories.
  code: z.string().max(20).optional(),
  minAmount: optionalNumber(z.coerce.number().min(0)),
  maxAmount: optionalNumber(z.coerce.number().min(0)),
  maxPercentOfNetSalary: optionalNumber(z.coerce.number().gt(0).max(100)),
}).refine((v) => v.minAmount == null || v.maxAmount == null || v.minAmount <= v.maxAmount, {
  message: 'Minimum Slab cannot exceed Maximum Slab',
  path: ['minAmount'],
});
// Asset type details (src/lib/assetMaster.ts). A blank field arrives as ''
// and is stored as NULL; an absent key leaves the stored value alone.
const assetText = (max: number) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().trim().max(max).nullish());

export const assetMasterSchema = simpleMasterSchema.extend({
  deviceType: assetText(50),
  make: assetText(50),
  model: assetText(100),
  ram: assetText(30),
  rom: assetText(30),
  os: assetText(50),
  defaultValue: optionalNumber(z.coerce.number().min(0).max(9999999999.99)),
});

// LeaveMaster adds defaultAnnualDays (how many days of this leave type an
// employee gets per year) plus the accrual/carry-forward rules the annual
// leave-credit job reads (src/lib/leaveAccrual.ts) on top of the simple-
// master shape.
export const leaveMasterSchema = simpleMasterSchema
  .extend({
    // Auto-generated server-side (LT-001, LT-002, ...) on create — see
    // POST /api/masters/leave-masters. Still required/editable on update,
    // since existing rows (SL, CL, EL, COMPOFF) predate the LT- scheme.
    code: z.string().min(1).max(20).optional(),
    defaultAnnualDays: z.coerce.number().min(0).max(365).default(0),
    // MANUAL = credited only by its own earning event (e.g. Compensatory
    // Off, granted when OT worked on a weekly-off/holiday is approved as
    // Comp-Off instead of paid OT) — excluded from the annual credit run.
    // NONE = unpaid leave (e.g. Loss of Pay): no allotted balance, never
    // credited, the employee can apply any time. Paid types use the other three.
    accrualType: z.enum(['FIXED_ANNUAL', 'EARNED_PER_DAYS_WORKED', 'MANUAL', 'NONE']).default('FIXED_ANNUAL'),
    // Paid leave has an allotted balance that applications are checked against;
    // unpaid leave has none. Left out of a request = unchanged on update, paid on create.
    isPaid: z.boolean().optional(),
    // Pay unused days in salary when they lapse (monthly / quarterly leave with
    // no carry forward) — see src/lib/lapsedLeavePay.ts. The cap is on days
    // paid per year; null = no cap.
    isEncashable: z.boolean().optional(),
    // Employee may ask for cash for unused days (src/lib/leaveEncashRequests.ts).
    encashOnRequest: z.boolean().optional(),
    maxEncashableDaysPerYear: z.coerce.number().min(0).nullable().optional(),
    daysWorkedPerAccrualUnit: z.coerce.number().int().positive().nullable().optional(),
    // How often a FIXED_ANNUAL type is credited. defaultAnnualDays always holds
    // the YEARLY total (monthly × 12, quarterly × 4 — the form converts), so
    // everything reading it keeps seeing a per-year figure. null/absent = yearly.
    accrualBasis: z.enum(['ANNUAL', 'QUARTERLY', 'MONTHLY']).nullable().optional(),
    carryForwardAllowed: z.boolean().default(false),
    carryForwardMaxDays: z.coerce.number().min(0).nullable().optional(),

    // ── Leave Policy page (src/lib/leave/policy.ts). All optional: a caller
    // that leaves a field out (the old Leave Master form) does not change it.
    policyEffectiveFrom: z.coerce.date().nullable().optional(),
    annualCeilingDays: z.coerce.number().min(0).nullable().optional(),
    midPeriodJoinRule: z.enum(['PRORATA_DAYS', 'FULL_PERIOD', 'NO_CREDIT_FIRST_PERIOD']).nullable().optional(),
    cutOffDay: z.coerce.number().int().min(1).max(31).nullable().optional(),
    roundingRule: z.enum(['NEAREST_HALF', 'UP_HALF', 'DOWN_HALF', 'NONE']).nullable().optional(),
    minServiceDays: z.coerce.number().int().min(0).max(3650).nullable().optional(),
    probationEligible: z.boolean().optional(),
    probationMaxDays: z.coerce.number().min(0).nullable().optional(),
    applicableGender: z.enum(['ALL', 'MALE', 'FEMALE']).nullable().optional(),
    applicableEmployeeTypes: z.string().max(300).nullable().optional(),
    applicableCategoryIds: z.string().max(300).nullable().optional(),
    applicableUnitIds: z.string().max(300).nullable().optional(),
    halfDayAllowed: z.boolean().optional(),
    minDaysPerApplication: z.coerce.number().min(0).nullable().optional(),
    maxDaysPerApplication: z.coerce.number().min(0).nullable().optional(),
    maxDaysPerMonth: z.coerce.number().min(0).nullable().optional(),
    noticeDays: z.coerce.number().int().min(0).max(365).nullable().optional(),
    noticeAction: z.enum(['WARN', 'BLOCK']).nullable().optional(),
    backDatedAllowed: z.boolean().optional(),
    backDatedLimitDays: z.coerce.number().int().min(0).max(365).nullable().optional(),
    documentRequiredBeyondDays: z.coerce.number().min(0).nullable().optional(),
    countSandwichedNonWorking: z.boolean().optional(),
    sandwichPaid: z.boolean().optional(),
    negativeMode: z.enum(['BLOCK', 'LIMIT', 'LOP']).nullable().optional(),
    negativeLimitDays: z.coerce.number().min(0).nullable().optional(),
    maxBalanceDays: z.coerce.number().min(0).nullable().optional(),
    yearEndPay: z.boolean().optional(),
    yearEndPayMaxDays: z.coerce.number().min(0).nullable().optional(),
    payAtExit: z.boolean().optional(),
    maxEncashableDaysAtExit: z.coerce.number().min(0).nullable().optional(),
  })
  .refine((v) => v.accrualType !== 'EARNED_PER_DAYS_WORKED' || !!v.daysWorkedPerAccrualUnit, {
    message: 'daysWorkedPerAccrualUnit is required when accrualType is EARNED_PER_DAYS_WORKED',
    path: ['daysWorkedPerAccrualUnit'],
  });

// ─── Pattern B: SubDepartment (code + name + description + departmentId FK) ──

// Code is now entered manually per department (e.g. "IT-SUPP").
export const subDepartmentSchema = z.object({
  code: z.string().min(1).max(20),
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional().nullable(),
  departmentId: z.number().int().positive(),
  sanctionedHeadcount: sanctionedHeadcountField,
  isActive: z.boolean().default(true),
});

// Unit doubles as Branch/Site/Plant/Work Location, scoped to a Company.
// Code is server-generated per company ("<CompanyCode>-001", "-002"...) —
// the admin never types it (migration 000033).
export const unitSchema = z.object({
  code: z.string().max(20).optional(),
  name: z.string().min(1).max(100),
  address: z.string().max(500).optional().nullable(),
  description: z.string().max(500).optional().nullable(),
  gstNumber: z.string().max(20).optional().nullable(),
  companyId: z.number().int().positive(),
  isActive: z.boolean().default(true),
});

// Holiday calendar — scoped to a Company like Unit, but date+name instead
// of code+name (no natural short code for a calendar date).
export const HOLIDAY_TYPES = ['COMPANY', 'FESTIVAL', 'GOVERNMENT', 'OTHER'] as const;
export const holidayMasterSchema = z.object({
  date: z.coerce.date(),
  name: z.string().min(1).max(100),
  holidayType: z.enum(HOLIDAY_TYPES).default('OTHER'),
  description: z.string().max(500).optional().nullable(),
  companyId: z.number().int().positive(),
  isActive: z.boolean().default(true),
});

// Per-Employee-Type monthly rate for a benefit salary component (Canteen
// Deduction / Petrol Allowance) — see BenefitRateByEmployeeType in schema.prisma.
export const rateComponentSchema = z.object({
  salaryComponentId: z.coerce.number().int().positive(),
  calculationType: z.enum(['percentage', 'inr']),
  value: z.coerce.number().nonnegative(),
});

export const benefitRateSchema = z.object({
  companyId: z.number().int().positive(),
  code: z.string().min(1).max(20),
  name: z.string().min(1).max(100),
  // Optional: a component with no employee type applies to every type; who
  // actually gets it is decided by enrolment on the employee record.
  employeeTypeId: z.preprocess((v) => (v === '' ? null : v), z.coerce.number().int().positive().nullish()),
  salaryComponentId: z.number().int().positive().optional().nullable(),
  // MONTHLY = flat amount; PER_UNIT = costPerUnit × monthlyUnits (amount is
  // recomputed server-side); PETROL_KM = km-based via PetrolAllowanceEntry,
  // rate chosen by the entry's vehicleType from bike/carRatePerKm.
  calcMode: z.enum(['MONTHLY', 'PER_UNIT', 'PETROL_KM']).default('MONTHLY'),
  costPerUnit: z.preprocess((v) => (v === '' ? null : v), z.coerce.number().min(0).nullish()),
  unitLabel: z.preprocess((v) => (v === '' ? null : v), z.string().max(30).nullish()),
  monthlyUnits: z.preprocess((v) => (v === '' ? null : v), z.coerce.number().min(0).nullish()),
  bikeRatePerKm: z.preprocess((v) => (v === '' ? null : v), z.coerce.number().min(0).nullish()),
  carRatePerKm: z.preprocess((v) => (v === '' ? null : v), z.coerce.number().min(0).nullish()),
  amount: z.coerce.number().min(0).default(0),
  isActive: z.boolean().default(true),
});

// ESS petrol-expense submission — the rate is resolved server-side from the
// petrol benefit's per-vehicle rates; the client never sends an amount.
export const petrolExpenseSubmitSchema = z.object({
  travelDate: z.coerce.date(),
  vehicleType: z.enum(['BIKE', 'CAR']),
  km: z.coerce.number().positive('Kilometres must be greater than 0'),
});

/**
 * Multi-day petrol claim (ESS > My Benefits). `days` arrives as the JSON
 * field of a multipart form (the optional bill rides alongside), so the
 * route parses that string first and hands the array here.
 */
export const petrolClaimSubmitSchema = z.object({
  vehicleType: z.enum(['BIKE', 'CAR']),
  days: z
    .array(
      z.object({
        travelDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Travel date must be YYYY-MM-DD'),
        km: z.coerce.number().positive('Kilometres must be greater than 0').max(2000, 'Kilometres per day looks too large'),
      })
    )
    .min(1, 'Pick at least one travel day')
    .max(31, 'A claim can hold at most 31 days')
    .refine((days) => new Set(days.map((d) => d.travelDate)).size === days.length, 'Each travel day may appear only once'),
  remarks: z.string().max(500).optional().nullable(),
});

// ─── Pattern C: ShiftMaster (code + name + times + grace) ────────────────────

export const shiftMasterSchema = z.object({
  code: z.string().max(20).optional(),
  name: z.string().min(1).max(100),
  startTime: z.string().min(1).max(8),
  endTime: z.string().min(1).max(8),
  graceMinutes: z.number().int().min(0).default(0),
  punchToleranceMinutes: z.preprocess((v) => (v === '' ? 180 : v), z.coerce.number().int().min(1).max(720)).default(180),
  // KUN BRD review (2026-09-10): night/snacks/meals allowances.
  nightAllowed: z.boolean().default(false),
  bufferMinutes: z.preprocess((v) => (v === '' ? 0 : v), z.coerce.number().int().min(0)).default(0),
  snacksAllowed: z.boolean().default(false),
  mealsAllowed: z.boolean().default(false),
  snacksMealsDurationMinutes: optionalNumber(z.coerce.number().int().min(0)),
  // Phase 2A.6 (2026-09-11): configurable break time and allowance amounts.
  breakMinutes: z.preprocess((v) => (v === '' ? 0 : v), z.coerce.number().int().min(0)).default(0),
  nightAllowanceAmount: optionalNumber(z.coerce.number().min(0)),
  nightAllowanceFromHour: optionalNumber(z.coerce.number().int().min(0).max(23)),
  snacksAllowanceAmount: optionalNumber(z.coerce.number().min(0)),
  foodAllowanceAmount: optionalNumber(z.coerce.number().min(0)),
  mealsAllowanceAmount: optionalNumber(z.coerce.number().min(0)),
  description: z.string().max(500).optional().nullable(),
  isActive: z.boolean().default(true),
});

// ─── Pattern C: OTPlan (code + name + OT rate fields) ────────────────────────

export const otPlanSchema = z.object({
  // Server-generated (OTP001…) — ignored if the client sends one.
  code: z.string().max(20).optional(),
  name: z.string().min(1).max(100),
  otRateMultiplier: z.coerce.number().positive().max(10),
  otCalculationBasis: z.enum(['GROSS', 'BASIC', 'BASIC_DA', 'BASIC_DA_HRA', 'FIXED']).default('GROSS'),
  applicableAfterMinutes: z.number().int().min(0).default(0),
  // Payable OT is floored to the last completed wall-clock mark of this
  // size (e.g. 60 → the top of the hour), not N minutes from shift-end —
  // see OTPlan.roundingSlabMinutes in schema.prisma. NULL = no rounding.
  roundingSlabMinutes: optionalNumber(z.coerce.number().int().positive()),
  // Whole or decimal hours (2 or 2.5); NULL = no cap.
  maxOtHoursPerDay: z.coerce.number().positive().max(24).optional().nullable(),
  // KUN BRD review (2026-09-10): which SalaryComponent the calculated OT
  // amount pays through.
  payComponentId: optionalNumber(z.coerce.number().int().positive()),
  // Phase 2B.1 (2026-09-11): day-type multipliers, weekly/monthly caps, settlement.
  weekdayFactor: z.coerce.number().min(0).max(10).default(1),
  weeklyOffFactor: z.coerce.number().min(0).max(10).default(1.5),
  holidayFactor: z.coerce.number().min(0).max(10).default(2),
  maxOtHoursPerWeek: optionalNumber(z.coerce.number().positive()),
  maxOtHoursPerMonth: optionalNumber(z.coerce.number().positive()),
  weeklyOffSettlement: z.enum(['COMP_OFF', 'PAYMENT', 'CHOICE']).default('PAYMENT'),
  description: z.string().max(500).optional().nullable(),
  isActive: z.boolean().default(true),
});


// ─── Pattern F: ShiftRotationPlan (code + name + anchor date + ordered shift cycle) ─

export const shiftRotationPlanSchema = z.object({
  code: z.string().min(1).max(20),
  name: z.string().min(1).max(100),
  anchorDate: z.coerce.date(),
  description: z.string().max(500).optional().nullable(),
  isActive: z.boolean().default(true),
  // Ordered list of ShiftMaster ids — index 0 applies the week of
  // anchorDate, index 1 the week after, etc., wrapping back to 0.
  shiftMasterIds: z.array(z.number().int().positive()).min(2).max(12),
});

// ─── Pattern E: Slab/rate tables (versioned, overlap validation) ─────────────

export const tdsSlabSchema = z.object({
  code: z.string().min(1).max(20),
  minSalary: z.coerce.number().nonnegative(),
  maxSalary: z.coerce.number().positive().optional().nullable(),
  ratePercent: z.coerce.number().positive().max(100),
  effectiveFrom: z.coerce.date(),
  effectiveTo: z.coerce.date().optional().nullable(),
  isActive: z.boolean().default(true),
});

// Income Tax Slabs — regime slab table keyed by financial year ("2026-27").
export const incomeTaxSlabSchema = z.object({
  code: z.string().min(1).max(20),
  regime: z.enum(['OLD', 'NEW']).default('NEW'),
  financialYear: z.string().regex(/^\d{4}-\d{2}$/, 'Use FY format like 2026-27'),
  minIncome: z.coerce.number().nonnegative(),
  maxIncome: z.coerce.number().positive().optional().nullable(),
  ratePercent: z.coerce.number().min(0).max(100),
  isActive: z.boolean().default(true),
});

// Admin > WhatsApp Configuration — company-level provider settings. API
// credentials stay in env, never stored here.
export const whatsappConfigSchema = z.object({
  provider: z.enum(['NONE', 'META_CLOUD', 'TWILIO', 'GUPSHUP']).default('NONE'),
  businessPhoneNumber: z.string().max(20).optional().nullable(),
  phoneNumberId: z.string().max(50).optional().nullable(),
  displayName: z.string().max(100).optional().nullable(),
  defaultCountryCode: z.string().regex(/^\+\d{1,4}$/, 'Country code like +91').default('+91'),
  notifyPayslip: z.boolean().default(false),
  notifyLeaveStatus: z.boolean().default(false),
  notifyAttendance: z.boolean().default(false),
  isActive: z.boolean().default(false),
});

// Admin > Utility Settings — company-level formatting/locale utilities.
export const utilitySettingsSchema = z.object({
  financialYearStartMonth: z.coerce.number().int().min(1).max(12).default(4),
  dateFormat: z.enum(['DD-MM-YYYY', 'MM-DD-YYYY', 'YYYY-MM-DD']).default('DD-MM-YYYY'),
  currencyCode: z.string().min(3).max(5).default('INR'),
  defaultCountryCode: z.string().regex(/^\+\d{1,4}$/, 'Country code like +91').default('+91'),
  decimalPlaces: z.coerce.number().int().min(0).max(4).default(2),
  weekOffDay: z.coerce.number().int().min(0).max(6).default(0),
  isActive: z.boolean().default(true),
});

// Deduction Rates (KUN BRD review, 2026-09-10, item 15). Company-scoped
// (companyId comes from the session, not the body, same convention as
// every other company-scoped write). `isLop` is no longer offered: salary is
// already cut for LOP days, so payroll skips rows that still carry it.
export const deductionRateSchema = z
  .object({
    code: z.string().min(1).max(20),
    name: z.string().min(1).max(100),
    deductionType: z.enum(['PERCENT', 'FLAT']),
    rateValue: z.coerce.number().nonnegative(),
    effectiveFrom: z.coerce.date(),
    effectiveTo: z.coerce.date().optional().nullable(),
    isActive: z.boolean().default(true),
  })
  .refine((v) => v.deductionType !== 'PERCENT' || v.rateValue <= 100, {
    message: 'A percentage rate cannot exceed 100',
    path: ['rateValue'],
  });

export const professionalTaxSlabSchema = z.object({
  code: z.string().min(1).max(20),
  minSalary: z.coerce.number().nonnegative(),
  maxSalary: z.coerce.number().positive().optional().nullable(),
  monthlyAmount: z.coerce.number().nonnegative(),
  effectiveFrom: z.coerce.date(),
  effectiveTo: z.coerce.date().optional().nullable(),
  isActive: z.boolean().default(true),
});

export const esiRateSchema = z.object({
  code: z.string().min(1).max(20),
  employeeContributionRate: z.coerce.number().nonnegative().max(100),
  employerContributionRate: z.coerce.number().nonnegative().max(100),
  wageCeilingMonthly: z.coerce.number().nonnegative(),
  effectiveFrom: z.coerce.date(),
  effectiveTo: z.coerce.date().optional().nullable(),
  isActive: z.boolean().default(true),
  components: z.array(rateComponentSchema).optional().default([]),
});

export const pfRateSchema = z.object({
  code: z.string().min(1).max(20),
  employeeContributionRate: z.coerce.number().nonnegative().max(100),
  employerContributionRate: z.coerce.number().nonnegative().max(100),
  pensionContributionRate: z.coerce.number().nonnegative().max(100).optional().nullable(),
  wageCeilingMonthly: z.coerce.number().nonnegative(),
  effectiveFrom: z.coerce.date(),
  effectiveTo: z.coerce.date().optional().nullable(),
  isActive: z.boolean().default(true),
  components: z.array(rateComponentSchema).optional().default([]),
});

// Company-scoped since migration 000013 (companyId comes from the session,
// not the body — same convention as salaryComponentSchema below). 8.33% is
// a hard floor on both rate fields, not just documented — a company can set
// its base/min rate at or above the statutory minimum, never below it.
export const bonusRateSchema = z
  .object({
    code: z.string().min(1).max(20),
    calculationType: z.enum(['BASIC_PROJECTION', 'ACTUAL_NET_PAY']),
    ratePercent: z.coerce.number().min(8.33).max(100),
    minRatePercent: z.coerce.number().min(8.33).max(100),
    maxRatePercent: z.coerce.number().min(8.33).max(100),
    wageEligibilityCeiling: z.coerce.number().nonnegative(),
    calculationWageCeiling: z.coerce.number().nonnegative(),
    minWorkingDays: z.coerce.number().int().nonnegative().default(30),
    effectiveFrom: z.coerce.date(),
    effectiveTo: z.coerce.date().optional().nullable(),
    isActive: z.boolean().default(true),
  })
  .refine((data) => data.minRatePercent <= data.maxRatePercent, {
    message: 'minRatePercent cannot exceed maxRatePercent',
    path: ['minRatePercent'],
  })
  .refine((data) => data.ratePercent >= data.minRatePercent && data.ratePercent <= data.maxRatePercent, {
    message: 'ratePercent must be between minRatePercent and maxRatePercent',
    path: ['ratePercent'],
  });

// Company-scoped (companyId comes from the session, not the body). The
// numerator/denominator pair stays configurable rather than hard-coding
// "15/26" — BRD's own explicit requirement (Gratuity BRD §9).
export const gratuityPolicySchema = z.object({
  code: z.string().min(1).max(20),
  policyName: z.string().min(1).max(100),
  multiplierNumerator: z.coerce.number().positive().default(15),
  multiplierDenominator: z.coerce.number().positive().default(26),
  minEligibleServiceYears: z.coerce.number().nonnegative().default(5),
  maxGratuityCeiling: z.coerce.number().nonnegative(),
  effectiveFrom: z.coerce.date(),
  effectiveTo: z.coerce.date().optional().nullable(),
  isActive: z.boolean().default(true),
});

// ─── Pattern F: DropdownMaster ───────────────────────────────────────────────

export const dropdownMasterSchema = z.object({
  category: z.string().min(1).max(50),
  label: z.string().min(1).max(100),
  value: z.string().min(1).max(100),
  sortOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
});

// Common Logic > Gross % Split (KUN BRD review, 2026-09-10). companyId comes
// from the session, not the body, same convention as other company-scoped
// writes. Bulk-saved as a set — see /api/masters/gross-split-rules.
export const grossSplitRuleSchema = z.object({
  salaryComponentId: z.number().int().positive(),
  percentOfGross: z.coerce.number().min(0).max(100),
  isActive: z.boolean().default(true),
});
export const grossSplitRuleBulkSchema = z.object({
  rules: z.array(grossSplitRuleSchema).max(200),
});

// Company-scoped since migration 000012 — companyId comes from the session
// (getCompanyId()), never the request body, same convention as every other
// company-scoped write this session.
export const salaryComponentSchema = z.object({
  code: z.string().min(1).max(30),
  name: z.string().min(1).max(100),
  type: z.enum(['earning', 'deduction', 'employer_contribution']),
  includeInGratuity: z.boolean().default(false),
  // KUN BRD review (2026-09-10): whether this component counts toward the
  // ESI / PF eligible-wage base.
  includeInEsi: z.boolean().default(false),
  includeInPf: z.boolean().default(false),
  // Whether this earning component counts toward Gross Salary. When false
  // the component is CTC-only (e.g. performance incentive paid from PMS) —
  // paid out but never part of Gross or a statutory base.
  includeInGross: z.boolean().default(true),
  // Which Gross tier this earning belongs to for payslip subtotals.
  // NON_PAYROLL = never touched by payroll at all (see schema.prisma comment
  // on SalaryComponent.grossTier); used for CTC-quoted, display-only figures
  // like Performance Incentive.
  // PAYROLL_HIDDEN = the opposite of NON_PAYROLL: it DOES reduce Net Pay in
  // real payroll (shows on Payroll Processing/Payslip like a normal
  // deduction), but is attached per-employee via the CTC Components picker
  // and deliberately not offered/shown on the Salary Details tab.
  grossTier: z.enum(['FIXED', 'ADDITIONAL', 'NON_PAYROLL', 'PAYROLL_HIDDEN']).default('ADDITIONAL'),
  fnfPayable: z.boolean().default(true),
  fnfProration: z.enum(['PRO_RATA', 'FULL', 'EXCLUDE']).default('PRO_RATA'),
  fnfTaxable: z.boolean().default(true),
  // Optional so the page's one-field quick updates (tier, active, %) never
  // reset it: absent = keep what is saved.
  cutForLop: z.boolean().optional(),
  // The medical insurance deduction — only for employees with Insurance
  // Applicable ticked on Job Info. Optional for the same reason as cutForLop.
  isInsurance: z.boolean().optional(),
  // Comma-separated monthly slabs, e.g. "1000,600". Blank clears.
  insuranceSlabs: z.preprocess(
    (v) => (typeof v === 'string' ? (v.replace(/\s+/g, '') === '' ? null : v.replace(/\s+/g, '')) : v),
    z.string().max(100).regex(/^\d+(\.\d{1,2})?(,\d+(\.\d{1,2})?)*$/, 'Slabs as numbers separated by commas, e.g. 1000,600').nullish(),
  ),
  // Finance > Salary JV (COPY-TABLE): expense-side GL account this component
  // posts to. null = rolls into the company's default salary-expense GL.
  glCode: z.preprocess((v) => (v === '' ? null : v), z.string().trim().max(30).nullish()),
  glName: z.preprocess((v) => (v === '' ? null : v), z.string().trim().max(150).nullish()),
  isActive: z.boolean().default(true),
  // Optional convenience: setting this here upserts the same GrossSplitRule
  // row the Common Logic > Gross % Split page manages, so an earning
  // component's fixed share of Gross can be set right where the component
  // itself is created — see PUT /api/masters/gross-split-rules and its use
  // from src/app/masters/salary-components/route.ts. Omitted leaves any
  // existing rule untouched, null or 0 removes it so the amount is typed per
  // employee; only meaningful for type = 'earning'.
  percentOfGross: optionalNumber(z.coerce.number().min(0).max(100)),
  // Suggested monthly amount for components typed per employee (deductions,
  // Additional earnings). New Revision pre-fills it; HR can change it for each
  // employee. Blank clears it. Ignored for Fixed earnings (they use the %).
  defaultAmount: optionalNumber(z.coerce.number().min(0).max(9999999999)),
});

// A NON_PAYROLL component must never be touched by payroll — force every
// payroll-facing flag off regardless of what was submitted, so it can't be
// wired into Gross/PF/ESI/Gratuity by accident via the flag checkboxes.
// A Fixed earning takes its amount from % of Gross, so it never keeps a
// default amount.
export function normalizeSalaryComponentFlags<T extends { type?: string; grossTier?: string; includeInGross?: boolean; includeInPf?: boolean; includeInEsi?: boolean; includeInGratuity?: boolean; defaultAmount?: number | null; isInsurance?: boolean }>(data: T): T {
  let out = data;
  // Only a deduction can be the insurance deduction.
  if (out.isInsurance && out.type !== undefined && out.type !== 'deduction') {
    out = { ...out, isInsurance: false };
  }
  if (out.type === 'earning' && out.grossTier === 'FIXED' && out.defaultAmount != null) {
    out = { ...out, defaultAmount: null };
  }
  if (out.grossTier !== 'NON_PAYROLL') return out;
  return { ...out, includeInGross: false, includeInPf: false, includeInEsi: false, includeInGratuity: false };
}

// ─── Slab overlap validation (app-layer, Q5) ─────────────────────────────────

/**
 * Validates that a new/updated slab record doesn't overlap with existing records
 * for the same code. Returns an error message if overlap detected, null otherwise.
 */
export function validateSlabOverlap(
  existing: Array<{ effectiveFrom: Date; effectiveTo: Date | null }>,
  newFrom: Date,
  newTo: Date | null,
  excludeId?: number
): string | null {
  const newEnd = newTo ?? new Date('9999-12-31');

  for (const rec of existing) {
    if (excludeId && (rec as { id?: number }).id === excludeId) continue;
    const recEnd = rec.effectiveTo ?? new Date('9999-12-31');
    if (newFrom < recEnd && newEnd > rec.effectiveFrom) {
      return `Effective date range overlaps with an existing record (${rec.effectiveFrom.toISOString().split('T')[0]} to ${rec.effectiveTo ? rec.effectiveTo.toISOString().split('T')[0] : 'current'}).`;
    }
  }
  return null;
}

// ─── Dynamic Payroll Config (Phase 2A) — company-scoped single-row ───────────

export const lomConfigSchema = z.object({
  calculationBasis: z.enum(['GROSS', 'BASIC']).default('GROSS'),
  multiplier: z.coerce.number().min(0.01).max(10).default(1),
  shiftDurationSource: z.enum(['FIXED_8', 'SHIFT_MASTER']).default('FIXED_8'),
  payrollDaysDenominator: z.enum(['CALENDAR', 'FIXED_26']).default('CALENDAR'),
  graceMinutesExempt: z.coerce.number().int().min(0).default(0),
  dailyLomCap: optionalNumber(z.coerce.number().int().min(0)),
  deductionMode: z.enum(['MINUTES', 'COUNTS']).default('MINUTES'),
  countMethod: z.enum(LOM_COUNT_METHODS).default('ADD'),
  countsPerStep: z.coerce.number().int().min(1).max(31).default(3),
  earlyCountsPerStep: optionalNumber(z.coerce.number().int().min(1).max(31)),
  daysPerStep: z.coerce.number().min(0.01).max(31).default(0.5),
  repeatSteps: z.boolean().default(true),
  maxDaysPerMonth: optionalNumber(z.coerce.number().positive().max(31)),
  isActive: z.boolean().default(true),
});

export const roundingConfigSchema = z.object({
  roundingMode: z.enum(['NONE', 'NEAREST_1', 'NEAREST_5', 'NEAREST_10', 'NEAREST_100']).default('NEAREST_1'),
  applyTo: z.enum(['NET_ONLY', 'ALL_COMPONENTS']).default('NET_ONLY'),
  showRoundOff: z.boolean().default(true),
});

export const payrollValidationConfigSchema = z.object({
  allowNegativeNet: z.boolean().default(false),
  minNetPercentOfGross: z.coerce.number().min(0).max(100).default(0),
  requireApprovalIfNegative: z.boolean().default(true),
  maxDeductionPercent: z.coerce.number().min(0).max(100).default(100),
  statutoryIncludedInLimit: z.boolean().default(true),
  maxOtHoursPerMonth: optionalNumber(z.coerce.number().min(0).max(744)),
  maxOtPercentOfGross: optionalNumber(z.coerce.number().min(0).max(999)),
  maxLopDaysPerMonth: optionalNumber(z.coerce.number().int().min(0).max(31)),
  minPayableDays: optionalNumber(z.coerce.number().min(0).max(31)),
  checkGrossReconciliation: z.boolean().optional(),
  checkAttendanceFrozen: z.boolean().optional(),
  checkDuplicateComponents: z.boolean().optional(),
  warnIfZeroGross: z.boolean().optional(),
});

export const payrollWorkflowConfigSchema = z.object({
  enableValidatedStage: z.boolean().default(false),
  enableSubmittedStage: z.boolean().default(false),
  enablePostedStage: z.boolean().default(false),
  approvalStages: z.enum(['HR', 'MANAGER_HR', 'HR_FINANCE', 'MANAGER_HR_FINANCE']).default('HR'),
  cutoffDayOfMonth: optionalNumber(z.coerce.number().int().min(1).max(31)),
  cycleFrom: z.preprocess((v) => (v === '' || v == null ? null : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a date').nullable()),
  allowReopenAfterLock: z.boolean().default(true),
  reopenRequiresReason: z.boolean().default(true),
}).superRefine((d, ctx) => {
  const day = d.cutoffDayOfMonth ?? null;
  const fail = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
  if (day !== null && !d.cycleFrom) fail('cycleFrom', 'Choose the from date of the salary cycle');
  else if (day === null && d.cycleFrom) fail('cutoffDayOfMonth', 'Choose the to date of the salary cycle');
  else if (day !== null && d.cycleFrom && !startDateAllowed(day, d.cycleFrom)) {
    fail('cycleFrom', 'The cycle can start on the 1st of a month or on the day after it ends');
  }
});

export const payrollDisplayConfigSchema = z.object({
  showDeductionPercent: z.boolean().default(true),
  decimalPlaces: z.coerce.number().int().min(0).max(4).default(2),
  showYTD: z.boolean().default(false),
  showLeaveBalance: z.boolean().default(false),
  showTaxBreakdown: z.boolean().default(false),
  showSalaryInEss: z.boolean().default(false),
});

// ─── Time Office Config (Phase 2B) ───────────────────────────────────────────

export const compOffPolicySchema = z.object({
  minQualifyingHours: z.coerce.number().min(0).default(4),
  qualifyingDayTypes: z.string().max(100).default('WEEKLY_OFF,HOLIDAY'),
  requiresApproval: z.boolean().default(true),
  expiryMonths: z.coerce.number().int().min(0).default(3),
  allowEncashment: z.boolean().default(false),
  encashmentRatePerDay: optionalNumber(z.coerce.number().min(0)),
  autoCreditOnApproval: z.boolean().default(true),
  // Leave Policy hour slabs, JSON [[hours, days], ...]; null/blank = 1 day per qualifying day.
  hourSlabs: z
    .string()
    .max(400)
    .nullable()
    .optional()
    .refine((v) => {
      if (!v) return true;
      try {
        const a = JSON.parse(v);
        return Array.isArray(a) && a.every((r) => Array.isArray(r) && Number(r[0]) > 0 && Number(r[1]) > 0);
      } catch {
        return false;
      }
    }, 'Hour slabs must be rows of hours and days, both above 0'),
  // Unused comp-off (src/lib/compOffCredits.ts). Blank use-by days = nothing lapses.
  useWithinDays: optionalNumber(z.coerce.number().int().min(1).max(730)),
  // Date off up to N days before the day worked (src/lib/compOffRules.ts). Blank = no limit, 0 = none before,
  // -1 = from the 1st of the month worked (OFF_BEFORE_SAME_MONTH).
  offBeforeDays: optionalNumber(z.coerce.number().int().min(-1).max(365)),
  requestCloseDays: z.coerce.number().int().min(0).max(60).default(0),
  unusedAction: z.enum(['LEAVE_ONLY', 'ENCASH_ONLY', 'EITHER']).default('LEAVE_ONLY'),
  encashRateBasis: z.enum(['GROSS', 'BASIC', 'FLAT']).default('GROSS'),
  isActive: z.boolean().default(true),
}).refine((v) => v.encashRateBasis !== 'FLAT' || v.unusedAction === 'LEAVE_ONLY' || (v.encashmentRatePerDay ?? 0) > 0, {
  message: 'Enter the flat rate per day',
  path: ['encashmentRatePerDay'],
});

export const onDutyPolicySchema = z.object({
  geoMode: z.enum(['OFF', 'FLAG', 'BLOCK']).default('OFF'),
  requireLocation: z.boolean().default(false),
  toleranceM: z.coerce.number().int().min(0).max(5000).default(100),
  maxAccuracyM: z.coerce.number().int().min(10).max(5000).default(200),
  startCountsAsCheckIn: z.boolean().default(false),
});

export const mispunchPolicySchema = z.object({
  maxBackdateDays: z.coerce.number().int().min(0).default(60),
  maxRequestsPerMonth: z.coerce.number().int().min(0).default(3),
  countMissingPunch: z.boolean().default(true),
  countWrongTime: z.boolean().default(true),
  countRejected: z.boolean().default(false),
  mpDeductMode: z.enum(['DAY', 'GROUP']).default('DAY'),
  mpDeductDays: z.coerce.number().refine((v) => [0, 0.25, 0.5, 0.75, 1].includes(v), 'Choose 0, 0.25, 0.5, 0.75 or 1 day').default(1),
  mpGroupSize: z.coerce.number().int().min(1).max(31).default(3),
  mpFreeDays: z.coerce.number().int().min(0).max(31).default(0),
  mpOffDayPaid: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export const otIncentiveSlabSchema = z.object({
  code: z.string().min(1).max(20),
  name: z.string().min(1).max(100),
  minOtHours: z.coerce.number().min(0),
  maxOtHours: optionalNumber(z.coerce.number().min(0)),
  incentiveMultiplier: z.coerce.number().min(0.01).max(10).default(1),
  // A fixed monthly bonus for this band, e.g. INR 500 for 50+ OT hours.
  // When set, this slab pays flatBonusAmount and incentiveMultiplier is ignored.
  flatBonusAmount: optionalNumber(z.coerce.number().min(0)),
  effectiveFrom: z.coerce.date(),
  effectiveTo: optionalNumber(z.coerce.date()),
  isActive: z.boolean().default(true),
});

export const attendanceBonusConfigSchema = z.object({
  bonusAmount: z.coerce.number().min(0).default(0),
  requiresZeroLop: z.boolean().default(true),
  requiresZeroLate: z.boolean().default(false),
  requiresZeroEarlyOut: z.boolean().default(false),
  requiresZeroCl: z.boolean().default(false),
  prorateByPayableDays: z.boolean().default(false),
  minPayableDaysPercent: z.coerce.number().min(0).max(100).default(100),
  isActive: z.boolean().default(true),
});

// ─── Statutory Config (Phase 2C) ─────────────────────────────────────────────

export const lwfRateSchema = z.object({
  code: z.string().min(1).max(20),
  state: z.string().min(1).max(50),
  employeeRate: z.coerce.number().min(0),
  employerRate: z.coerce.number().min(0),
  rateType: z.enum(['FLAT', 'PERCENT']).default('FLAT'),
  frequency: z.enum(['MONTHLY', 'HALF_YEARLY', 'YEARLY']).default('MONTHLY'),
  deductionMonth: z.coerce.number().int().min(1).max(12).default(1),
  effectiveFrom: z.coerce.date(),
  effectiveTo: optionalNumber(z.coerce.date()),
  isActive: z.boolean().default(true),
});

export const statePtConfigSchema = z.object({
  code: z.string().min(1).max(20),
  state: z.string().min(1).max(50),
  slabCode: z.string().min(1).max(20),
  effectiveFrom: z.coerce.date(),
  effectiveTo: optionalNumber(z.coerce.date()),
  isActive: z.boolean().default(true),
});

export const tdsRegimeConfigSchema = z.object({
  defaultRegime: z.enum(['OLD', 'NEW']).default('NEW'),
  financialYearStart: z.coerce.number().int().min(1).max(12).default(4),
  cessRate: z.coerce.number().min(0).max(100).default(4),
  surchargeThreshold: z.coerce.number().min(0).default(5000000),
  surchargeRate: z.coerce.number().min(0).max(100).default(10),
  rebateUptoIncome: z.coerce.number().min(0).default(500000),
  rebateAmount: z.coerce.number().min(0).default(12500),
  standardDeduction: z.coerce.number().min(0).default(50000),
  isActive: z.boolean().default(true),
});

export const healthInsuranceConfigSchema = z.object({
  employeeContributionRate: z.coerce.number().min(0).max(100).default(0),
  employerContributionRate: z.coerce.number().min(0).max(100).default(0),
  monthlyPremium: z.coerce.number().min(0).default(0),
  applyToAllEmployees: z.boolean().default(true),
  isActive: z.boolean().default(true),
});

// ─── Phase 2D — Leave Encashment, FnF, Bank File ──────────────────────────────

export const leaveEncashmentConfigSchema = z.object({
  // TAKE_HOME (2026-12-04): take-home ÷ divisor; Earned leave by salary slab (src/lib/leave/elSlabs.ts).
  calculationBasis: z.enum(['GROSS', 'BASIC', 'BASIC_DA', 'TAKE_HOME']).default('GROSS'),
  denominator: z.coerce.number().int().min(1).max(31).default(26),
  minServiceMonths: z.coerce.number().int().min(0).default(0),
  maxEncashableDays: z.coerce.number().min(0).default(45),
  includeEarnedOnly: z.boolean().default(true),
  prorateByLop: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export const fullAndFinalConfigSchema = z.object({
  includeUnpaidSalary: z.boolean().default(true),
  includeLeaveEncashment: z.boolean().default(true),
  includeGratuity: z.boolean().default(true),
  includeBonusProportion: z.boolean().default(true),
  includeNoticePay: z.boolean().default(true),
  noticePeriodDays: z.coerce.number().int().min(0).default(30),
  includeLoanRecovery: z.boolean().default(true),
  includeAssetRecovery: z.boolean().default(true),
  salaryDivisor: z.coerce.number().int().min(1).max(31).default(30),
  salaryDivisorMode: z.enum(['DAYS_30', 'CALENDAR', 'PAYROLL', 'WORKING']).default('CALENDAR'),
  noticeRateBasis: z.enum(['GROSS', 'BASIC', 'BASIC_DA']).default('GROSS'),
  includeTds: z.boolean().default(true),
  includePf: z.boolean().default(true),
  includeEsi: z.boolean().default(true),
  includePt: z.boolean().default(true),
  clearanceRequired: z.boolean().default(true),
  approvalStages: z.enum(['HR', 'HR_FINANCE', 'MANAGER_HR_FINANCE']).default('HR_FINANCE'),
  enforceSegregationOfDuties: z.boolean().default(true),
  isActive: z.boolean().default(true),
});

export const bankFileTemplateSchema = z.object({
  code: z.string().min(1).max(20),
  name: z.string().min(1).max(100),
  bankName: z.string().min(1).max(100),
  fileFormat: z.enum(['CSV', 'XLSX', 'TXT', 'FIXED_WIDTH']).default('CSV'),
  delimiter: z.string().max(5).default(','),
  columnMapping: z.string().min(1).max(2000).superRefine((text, ctx) => {
    const problem = columnMappingProblem(text);
    if (problem) ctx.addIssue({ code: 'custom', message: problem });
  }),
  headerRow: z.boolean().default(true),
  footerRow: z.boolean().default(false),
  footerTemplate: z.string().max(500).optional().nullable(),
  isActive: z.boolean().default(true),
});

// ─── Phase 4 — TDS Investment Declarations & Proofs ──────────────────────────

export const tdsInvestmentDeclarationSchema = z.object({
  financialYear: z.coerce.number().int().min(2000).max(2100),
  regime: z.enum(['OLD', 'NEW']).default('NEW'),
  section80C: z.coerce.number().min(0).max(150000).default(0),
  section80D: z.coerce.number().min(0).max(100000).default(0),
  section80CCD: z.coerce.number().min(0).max(50000).default(0),
  section80G: z.coerce.number().min(0).default(0),
  section80E: z.coerce.number().min(0).default(0),
  section80TTA: z.coerce.number().min(0).max(10000).default(0),
  otherDeductions: z.coerce.number().min(0).default(0),
  hraExemption: z.coerce.number().min(0).default(0),
  otherIncome: z.coerce.number().min(0).default(0),
  remarks: z.string().max(500).optional().nullable(),
});

export const tdsInvestmentProofSchema = z.object({
  section: z.enum(['80C', '80D', '80CCD', '80G', '80E', '80TTA', 'OTHER', 'HRA']),
  amount: z.coerce.number().min(0),
  description: z.string().max(500).optional().nullable(),
  documentUrl: z.string().max(500).optional().nullable(),
});

// ─── Phase 6 — Loans and Advances ────────────────────────────────────────────

export const loanSchema = z.object({
  employeeId: z.coerce.number().int().positive(),
  loanTypeId: z.coerce.number().int().positive(),
  code: z.string().min(1).max(20),
  principal: z.coerce.number().min(0.01),
  interestRate: z.coerce.number().min(0).max(100).default(0),
  tenureMonths: z.coerce.number().int().min(1),
  installmentAmount: z.coerce.number().min(0.01),
  disbursementDate: z.coerce.date(),
  firstDeductionMonth: z.coerce.number().int().min(1).max(12).optional().nullable(),
  firstDeductionYear: z.coerce.number().int().optional().nullable(),
  remarks: z.string().max(500).optional().nullable(),
});

// ─── Phase 9 — Incentives & Allowances ───────────────────────────────────────

export const incentivePolicySchema = z.object({
  type: z.enum(['ATTENDANCE_BONUS', 'SHIFT_BONUS', 'PRODUCTION', 'SPECIAL', 'OTHER']),
  name: z.string().min(1).max(100),
  amount: z.coerce.number().min(0),
  calculationType: z.enum(['FLAT', 'FORMULA']).default('FLAT'),
  formula: z.string().max(500).optional().nullable(),
  eligibility: z.string().max(500).optional().nullable(),
  eligibleShiftCodes: z.string().max(200).optional().nullable(),
  isActive: z.boolean().default(true),
});

export const canteenTokenSchema = z.object({
  employeeId: z.coerce.number().int().positive(),
  date: z.coerce.date(),
  tokensUsed: z.coerce.number().int().min(0),
  ratePerToken: z.coerce.number().min(0),
  companyContribution: z.coerce.number().min(0).default(0),
});

export const petrolAllowanceEntrySchema = z.object({
  employeeId: z.coerce.number().int().positive(),
  travelDate: z.coerce.date(),
  km: z.coerce.number().min(0),
  ratePerKm: z.coerce.number().min(0),
});

export const allowanceConfigSchema = z.object({
  componentCode: z.string().min(1).max(30),
  amount: z.coerce.number().min(0),
  eligibilityType: z.enum(['ALL', 'DESIGNATION', 'DEPARTMENT', 'SHIFT']).default('ALL'),
  eligibilityValue: z.string().max(200).optional().nullable(),
  isActive: z.boolean().default(true),
});
