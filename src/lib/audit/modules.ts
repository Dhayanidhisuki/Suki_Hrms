/**
 * Audit Log modules — maps an AuditLog.entityType (a Prisma model name, or
 * "Auth" for sign-in events) to the module a person filters the trail by.
 * Pure; shared by the Admin › Audit Log API and page. The first matching
 * rule wins, so the specific rules (EmployeeSalary… → Payroll) sit above
 * the general ones (Employee… → Employees).
 */

export type AuditModuleKey =
  | 'auth' | 'recruitment' | 'payroll' | 'attendance' | 'employees' | 'performance'
  | 'learning' | 'visitor' | 'admin' | 'approvals' | 'chat' | 'masters';

export const AUDIT_MODULES: ReadonlyArray<{ key: AuditModuleKey; label: string; match: RegExp }> = [
  { key: 'auth', label: 'Sign-in & Security', match: /^Auth$/ },
  {
    key: 'recruitment', label: 'Recruitment',
    match: /^(Candidate.*|Interview.*|OfferLetter|OfferTemplate|AppointmentOrder|AppointmentTemplate|JobPosting|JobDescription.*|ManpowerRequisition|Recruitment.*|SourcingChannel|ChecklistMaster|BgvStep|CallInterview|Internship.*|JoiningApprovalMatrix|JoiningForm|JoiningReport|OtherJoiningDocType|SlaConfig|EmailTemplate)$/,
  },
  {
    key: 'payroll', label: 'Payroll & Benefits',
    match: /^(Payroll.*|SalaryStructure|SalaryComponent|GrossSplitRule|EmployeeSalary.*|EmployeeCtc.*|SalaryRevision.*|SalaryArrear.*|ManualArrear|Bonus.*|Gratuity(Policy|Record)|Loan.*|FnF.*|FullAndFinalConfig|TdsInvestment.*|PmsIncentive.*|DoubleMachine.*|IncentivePolicy|EmployeeBenefit|BenefitRequest|BenefitRateByEmployeeType|BankMail.*|BankFileTemplate|EmployeeDeductionExclusion|EmployeeProjectAllocation|PetrolClaim|PetrolAllowanceEntry|AllowanceConfig|LicDeductionConfig|LeaveEncashmentConfig|HealthInsuranceConfig|AttendanceBonusConfig|CanteenToken)$/,
  },
  {
    key: 'attendance', label: 'Attendance & Leave',
    match: /^(DailyAttendance|MonthlyLom|Leave(Application|Balance|Transaction|AccrualRun|EncashmentRequest)|MispunchCorrection|OTRequest|CompOff(Request|Balance|Transaction)|OtConversionRequest|ShiftChangeRequest|ShiftAssignmentOverride|PermissionRequest|OnDutyRequest|WfhRequest|SiteVisitLog|EmployeeAttendanceSite)$/,
  },
  {
    key: 'employees', label: 'Employees',
    match: /^(Employee|PersonalDetails|EmployeeContactDetails|EmployeeEmergencyContact|JobInfo|EmployeeBankDetail|EmployeeDependent|EmployeeExperience|EmployeeEducation|EmployeeDocument|EmployeeAssetAllocation|ExitInterview|ExitClearanceCheck|EmployeePassport|EmployeeKyc|EmployeeSkill|EmployeeStateTransition|EmployeeReportingHistory|GeneratedHrLetter|EsiApplication|PfNomination|PfNominee|GratuityNomination|GratuityNominee|InsuranceForm|ProjectAssignment)$/,
  },
  {
    key: 'performance', label: 'Performance',
    match: /^(PerformanceCycle|RatingScale|Kra|Kpi|GoalTemplate.*|EmployeeGoal.*|KpiRevision)$/,
  },
  {
    key: 'learning', label: 'Learning',
    match: /^(Training.*|Trainer|Assessment.*|QuestionBank.*|Skill.*|Competency.*|EmployeeCompetency|EmployeeSkillLevel|Induction.*|Ojt.*|CertificationMaster|ExternalTraining.*|IndividualDevelopmentPlan|MonthlyTrainingPlan.*)$/,
  },
  { key: 'visitor', label: 'Visitor & Gate', match: /^(Visitor.*|GateNumberRegister|GNR.*|GateLocation)$/ },
  {
    key: 'admin', label: 'Admin & Access',
    match: /^(User|Role|Permission|RolePermission|RolePageAccess|UserScope|Company|CompanyModule|MailSettings|WhatsAppConfig|UtilitySettings|DocumentTemplateFile|Announcement)$/,
  },
  {
    key: 'approvals', label: 'Approvals & Workflow',
    match: /^(Workflow.*|ApprovalChainConfig|ApprovalFlowSetting|Notification.*|PlatformDocument.*|ConfigSnapshot)$/,
  },
  { key: 'chat', label: 'Chat', match: /^Chat.*$/ },
  { key: 'masters', label: 'Masters & Settings', match: /^.*$/ },
];

/**
 * Entity types left out of the unfiltered "All modules" list: the
 * notification engine's own "RAISED" rows (one per e-mail / in-app alert
 * sent) outnumber real changes many times over. Still shown under
 * Approvals & Workflow, or when asked for by entity type.
 */
export const HIDDEN_BY_DEFAULT: readonly string[] = ['NotificationEvent'];

export function moduleOf(entityType: string): AuditModuleKey {
  return AUDIT_MODULES.find((m) => m.match.test(entityType))!.key;
}

export function moduleLabel(key: string): string {
  return AUDIT_MODULES.find((m) => m.key === key)?.label ?? key;
}

/** The entity types (out of `all`) that belong to a module. */
export function entityTypesFor(key: AuditModuleKey, all: readonly string[]): string[] {
  return all.filter((t) => moduleOf(t) === key);
}

/** Readable name for an entity type: "LeaveApplication" → "Leave Application". */
export function entityLabel(entityType: string): string {
  return entityType.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
}
