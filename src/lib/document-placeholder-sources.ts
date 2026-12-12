/**
 * Where each {{Placeholder}} in an uploaded template gets its value.
 *
 * Client-safe (no server imports): the admin's field-mapping panel and the
 * letter editor both read it. An admin types placeholders like
 * {{Employee Name}} (or {{employeeName}}) into the template before saving it
 * as PDF; on upload each one is matched to a source here by its label (case,
 * spacing and camelCase ignored), and anything unrecognised is typed in at
 * download time. A template designed with sample data instead can have that
 * sample text — or its logo image — marked as a field on the admin page.
 */

export type PlaceholderSource = {
  code: string;
  label: string;
  group: 'Company' | 'Person' | 'Letter' | 'Recruitment' | 'Salary' | 'Payslip' | 'F&F' | 'No Due' | 'Pass' | 'Bank letter' | 'Incentive' | 'Certificate' | 'Other';
  /** Normalised placeholder labels that map here automatically. */
  aliases: string[];
};

export const MANUAL_SOURCE = 'manual';
/** The same text on every document — set once on the admin page (CIN, website …). */
export const FIXED_SOURCE = 'fixed';
export const LOGO_SOURCE = 'company.logo';

export const PLACEHOLDER_SOURCES: PlaceholderSource[] = [
  { code: LOGO_SOURCE, label: 'Company logo', group: 'Company', aliases: ['company logo', 'logo'] },
  { code: 'company.name', label: 'Company name', group: 'Company', aliases: ['company name', 'company', 'organisation', 'organization', 'organisation name', 'organization name'] },
  { code: 'company.address', label: 'Company address', group: 'Company', aliases: ['company address', 'address', 'registered office address', 'registered office'] },
  { code: 'company.phone', label: 'Company phone', group: 'Company', aliases: ['company phone', 'phone', 'company contact'] },
  { code: 'company.email', label: 'Company email', group: 'Company', aliases: ['company email', 'email', 'hr email'] },
  // From Document Branding (else Mail Branding) — Masters → Communication → Document Templates.
  { code: 'company.cin', label: 'Company CIN', group: 'Company', aliases: ['company cin', 'cin', 'cin no', 'cin number'] },
  { code: 'company.website', label: 'Company website', group: 'Company', aliases: ['company website', 'website', 'web site'] },

  // Learning certificates (Training Certificate) — src/lib/learning/certificatePdf.ts fills these.
  { code: 'cert.title', label: 'Certificate: course / program / skill level', group: 'Certificate', aliases: ['course name', 'course', 'course title', 'program', 'program name', 'training', 'training name', 'certified for'] },
  { code: 'cert.mode', label: 'Certificate: training mode', group: 'Certificate', aliases: ['training mode', 'mode', 'training type'] },
  { code: 'cert.completedOn', label: 'Certificate: completion date', group: 'Certificate', aliases: ['completion date', 'completed on'] },
  { code: 'cert.hours', label: 'Certificate: duration', group: 'Certificate', aliases: ['duration', 'hours', 'training hours'] },
  { code: 'cert.number', label: 'Certificate no', group: 'Certificate', aliases: ['certificate no', 'certificate number', 'cert no', 'certificate id'] },
  { code: 'cert.issueDate', label: 'Certificate: issue date', group: 'Certificate', aliases: ['issue date', 'issued on', 'date of issue'] },
  { code: 'cert.expiryDate', label: 'Certificate: valid until', group: 'Certificate', aliases: ['valid until', 'valid till', 'expiry date', 'expires on'] },
  { code: 'cert.skill', label: 'Certificate: skill', group: 'Certificate', aliases: ['skill', 'skill name'] },
  { code: 'cert.level', label: 'Certificate: skill level', group: 'Certificate', aliases: ['skill level', 'level', 'level name'] },
  { code: 'cert.signatoryName', label: 'Certificate: signatory name', group: 'Certificate', aliases: ['signatory name', 'signatory', 'authorised signatory'] },
  { code: 'cert.signatoryTitle', label: 'Certificate: signatory title', group: 'Certificate', aliases: ['signatory title', 'signatory designation'] },

  { code: 'person.name', label: 'Employee / candidate name', group: 'Person', aliases: ['employee name', 'name', 'full name', 'candidate name', 'applicant name', 'person name'] },
  { code: 'person.code', label: 'Employee code', group: 'Person', aliases: ['employee code', 'emp code', 'employee id', 'emp id', 'employee no', 'emp no'] },
  { code: 'person.designation', label: 'Designation', group: 'Person', aliases: ['designation', 'position', 'role', 'job title'] },
  { code: 'person.department', label: 'Department', group: 'Person', aliases: ['department', 'dept'] },
  { code: 'person.joinDate', label: 'Date of joining', group: 'Person', aliases: ['date of joining', 'joining date', 'doj', 'join date', 'start date'] },
  // Employee letters (Contact Details / KYC / Job Info) and recruitment candidates (candidate
  // details / joining form) — blank for legacy applicants.
  { code: 'person.fatherName', label: "Father's name", group: 'Person', aliases: ['son of', 's o', 'd o', 'father or guardian', 'guardian name', 'employee father name', 'candidate father name', 'father name', 'fathers name', 'father s name', 'father'] },
  { code: 'person.address', label: 'Address (one line)', group: 'Person', aliases: ['employee address', 'candidate address', 'full address', 'residential address', 'home address', 'person address'] },
  { code: 'person.pan', label: 'PAN no', group: 'Person', aliases: ['pan', 'pan no', 'pan number', 'pan card', 'pan card no'] },
  { code: 'person.addressLine1', label: 'Address line 1', group: 'Person', aliases: ['employee address line1', 'employee address line 1', 'address line1', 'address line 1'] },
  { code: 'person.addressLine2', label: 'Address line 2', group: 'Person', aliases: ['employee address line2', 'employee address line 2', 'address line2', 'address line 2'] },
  { code: 'person.city', label: 'City', group: 'Person', aliases: ['employee city', 'city'] },
  { code: 'person.state', label: 'State', group: 'Person', aliases: ['employee state', 'state'] },
  { code: 'person.country', label: 'Country', group: 'Person', aliases: ['employee country', 'country'] },
  { code: 'person.postalCode', label: 'Postal code', group: 'Person', aliases: ['employee postal code', 'postal code', 'pincode', 'pin code', 'zip code'] },
  { code: 'person.phone', label: 'Mobile', group: 'Person', aliases: ['employee phone', 'employee mobile', 'mobile', 'mobile no', 'mobile number'] },
  { code: 'person.aadhaar', label: 'Aadhaar no', group: 'Person', aliases: ['aadhaar number', 'aadhaar no', 'aadhaar', 'aadhar number', 'aadhar no', 'aadhar'] },
  { code: 'person.heShe', label: 'He / She', group: 'Person', aliases: ['he she', 'he/she'] },
  { code: 'person.heSheLower', label: 'he / she (lower case)', group: 'Person', aliases: [] },
  { code: 'person.hisHer', label: 'his / her', group: 'Person', aliases: ['his her', 'his/her', 'pronoun'] },
  { code: 'person.himHer', label: 'him / her', group: 'Person', aliases: ['him her', 'him/her'] },
  { code: 'person.sonDaughter', label: 'son / daughter', group: 'Person', aliases: ['son daughter', 'son/daughter'] },
  { code: 'person.email', label: 'Email', group: 'Person', aliases: ['employee email', 'candidate email', 'email', 'email id'] },
  { code: 'person.joinMonth', label: 'Joining month (e.g. December)', group: 'Person', aliases: ['joining month', 'join month'] },
  { code: 'person.joinYear', label: 'Joining year', group: 'Person', aliases: ['joining year', 'join year'] },
  { code: 'person.completedYears', label: 'Completed years of service', group: 'Person', aliases: ['completed years', 'years of service', 'service years', 'years completed'] },
  { code: 'person.relationPrefix', label: 'S/O or D/O', group: 'Person', aliases: ['s o d o', 'son of daughter of', 'relation prefix', 'son daughter of'] },
  { code: 'person.grade', label: 'Grade', group: 'Person', aliases: ['grade', 'employee grade'] },
  { code: 'person.subDepartment', label: 'Sub department', group: 'Person', aliases: ['sub department', 'subdepartment', 'section'] },
  { code: 'person.noticePeriod', label: 'Notice period', group: 'Person', aliases: ['notice period', 'notice'] },
  { code: 'person.confirmationDate', label: 'Confirmation date', group: 'Person', aliases: ['confirmation date', 'date of confirmation'] },

  { code: 'letter.ref', label: 'Reference no (set on download)', group: 'Letter', aliases: ['reference no', 'ref no', 'reference number', 'ref', 'reference', 'letter no'] },
  { code: 'letter.date', label: 'Letter date', group: 'Letter', aliases: ['date', 'letter date', 'issue date', 'today', 'issued date', 'current date'] },
  { code: 'letter.effectiveDate', label: 'Effective date', group: 'Letter', aliases: ['effective date', 'effective from', 'with effect from', 'wef', 'increment effective date'] },
  { code: 'letter.ctc', label: 'CTC / compensation', group: 'Letter', aliases: ['ctc', 'annual ctc', 'salary', 'compensation', 'revised ctc', 'revised compensation', 'gross', 'gross salary'] },
  { code: 'letter.previousCtc', label: 'Previous CTC', group: 'Letter', aliases: ['previous ctc', 'previous compensation', 'old ctc', 'current ctc'] },
  { code: 'letter.incrementPercent', label: 'Increment %', group: 'Letter', aliases: ['increment', 'increment percent', 'increment percentage', 'hike'] },
  { code: 'letter.lastWorkingDay', label: 'Last working day', group: 'Letter', aliases: ['last working day', 'relieving date', 'lwd', 'relieved on'] },
  { code: 'letter.purpose', label: 'Purpose', group: 'Letter', aliases: ['purpose'] },
  { code: 'letter.misconduct', label: 'Misconduct / charge', group: 'Letter', aliases: ['misconduct', 'charge', 'remarks', 'reason'] },
  { code: 'letter.absencePeriod', label: 'Period / particulars', group: 'Letter', aliases: ['absence period', 'period', 'particulars', 'dates'] },
  { code: 'letter.explanationDeadline', label: 'Explanation deadline', group: 'Letter', aliases: ['explanation deadline', 'deadline', 'reply by'] },
  { code: 'letter.previousDesignation', label: 'Previous designation', group: 'Letter', aliases: ['previous designation', 'old designation'] },
  { code: 'letter.previousDepartment', label: 'Previous department', group: 'Letter', aliases: ['previous department', 'old department'] },
  { code: 'letter.transferLocation', label: 'Transfer location', group: 'Letter', aliases: ['transfer location', 'new location', 'location', 'transfer to'] },
  { code: 'letter.internshipPeriod', label: 'Internship period', group: 'Letter', aliases: ['internship period', 'internship duration', 'duration'] },
  { code: 'letter.employmentType', label: 'Employment type', group: 'Letter', aliases: ['employment type', 'type of employment', 'nature of employment'] },
  { code: 'letter.probation', label: 'Probation period', group: 'Letter', aliases: ['probation', 'probation period', 'probation months', 'probation duration'] },
  { code: 'letter.reportingManager', label: 'Reporting manager', group: 'Letter', aliases: ['reporting manager', 'reports to', 'reporting to', 'manager'] },
  { code: 'letter.workLocation', label: 'Work location / site', group: 'Letter', aliases: ['work location', 'place of work', 'place of posting', 'site', 'posting location'] },
  { code: 'letter.validUntil', label: 'Offer valid until', group: 'Letter', aliases: ['offer valid until', 'valid until', 'offer validity', 'offer expiry', 'offer expiry date', 'valid till'] },
  { code: 'letter.body', label: 'Letter text (standard wording)', group: 'Letter', aliases: ['body', 'letter body', 'content'] },

  // Recruitment letters (offer / appointment / internship) — filled from the candidate,
  // the offer and the internship record (src/lib/recruitment/letter-sources.ts).
  { code: 'person.titledName', label: 'Name with title (Mr. / Ms.)', group: 'Recruitment', aliases: ['titled name', 'name with title', 'salutation name'] },
  { code: 'person.titledNameUpper', label: 'Name with title, capitals', group: 'Recruitment', aliases: ['titled name upper', 'name with title upper'] },
  { code: 'person.joinDateNumeric', label: 'Date of joining (dd/mm/yyyy)', group: 'Recruitment', aliases: ['joining date numeric', 'doj numeric'] },
  { code: 'offer.joinBySentence', label: 'Offer: "join us on or before …" sentence', group: 'Recruitment', aliases: [] },
  { code: 'offer.salaryTable', label: 'Offer: salary breakup table (rows)', group: 'Recruitment', aliases: [] },
  { code: 'offer.monthlyCtc', label: 'Offer: monthly CTC', group: 'Recruitment', aliases: ['monthly ctc'] },
  { code: 'offer.annualCtc', label: 'Offer: annual CTC', group: 'Recruitment', aliases: ['annual ctc amount'] },
  { code: 'offer.monthlyGrossPlain', label: 'Offer: monthly gross (digits only)', group: 'Recruitment', aliases: [] },
  { code: 'offer.annualCtcPlain', label: 'Offer: annual CTC (digits only)', group: 'Recruitment', aliases: [] },
  { code: 'offer.rolesTitle', label: 'Offer: roles heading (designation)', group: 'Recruitment', aliases: [] },
  ...Array.from({ length: 10 }, (_, i) => ({ code: `offer.role${i + 1}`, label: `Offer: roles & responsibilities line ${i + 1}`, group: 'Recruitment' as const, aliases: [] })),
  { code: 'offer.reportingToText', label: 'Offer: "reporting to …" text', group: 'Recruitment', aliases: [] },
  { code: 'offer.probationWords', label: 'Offer: probation in words (Six Months)', group: 'Recruitment', aliases: [] },
  { code: 'intern.college', label: 'Intern: college', group: 'Recruitment', aliases: ['college', 'college name', 'institution'] },
  { code: 'intern.collegeLine1', label: 'Intern: college (line 1)', group: 'Recruitment', aliases: [] },
  { code: 'intern.collegeLine2', label: 'Intern: college place (line 2)', group: 'Recruitment', aliases: [] },
  { code: 'intern.regNoText', label: 'Intern: ", Reg No. …" text', group: 'Recruitment', aliases: [] },
  { code: 'intern.course', label: 'Intern: course', group: 'Recruitment', aliases: ['course', 'course name'] },
  { code: 'intern.startLong', label: 'Intern: start date (10th January 2026)', group: 'Recruitment', aliases: ['internship start', 'training start'] },
  { code: 'intern.endLong', label: 'Intern: end date (10th April 2026)', group: 'Recruitment', aliases: ['internship end', 'training end'] },
  { code: 'intern.startNumeric', label: 'Intern: start date (dd-mm-yyyy)', group: 'Recruitment', aliases: [] },
  { code: 'intern.endNumeric', label: 'Intern: end date (dd-mm-yyyy)', group: 'Recruitment', aliases: [] },

  // The employee's current Salary Details revision + CTC-only components, worked out
  // the way the CTC tab does (employer PF from Masters > PF Rates). Employee letters only.
  { code: 'salary.currency', label: 'Currency symbol', group: 'Salary', aliases: ['currency symbol', 'currency'] },
  { code: 'salary.annualIncrease', label: 'Annual CTC increase (vs previous revision)', group: 'Salary', aliases: ['annual salary increase', 'salary increase', 'increment amount', 'annual increase'] },
  { code: 'salary.basicMonthly', label: 'Basic — monthly', group: 'Salary', aliases: ['basic monthly', 'basic per month'] },
  { code: 'salary.basicYearly', label: 'Basic — yearly', group: 'Salary', aliases: ['basic yearly', 'basic annual', 'basic per annum'] },
  { code: 'salary.hraMonthly', label: 'HRA — monthly', group: 'Salary', aliases: ['hra monthly', 'hra per month'] },
  { code: 'salary.hraYearly', label: 'HRA — yearly', group: 'Salary', aliases: ['hra yearly', 'hra annual', 'hra per annum'] },
  { code: 'salary.specialMonthly', label: 'Special allowance — monthly', group: 'Salary', aliases: ['special allowance monthly'] },
  { code: 'salary.specialYearly', label: 'Special allowance — yearly', group: 'Salary', aliases: ['special allowance yearly', 'special allowance annual'] },
  { code: 'salary.conveyanceMonthly', label: 'Conveyance — monthly', group: 'Salary', aliases: ['conveyance allowance monthly', 'conveyance monthly'] },
  { code: 'salary.conveyanceYearly', label: 'Conveyance — yearly', group: 'Salary', aliases: ['conveyance allowance yearly', 'conveyance yearly', 'conveyance allowance annual'] },
  { code: 'salary.otherMonthly', label: 'Other allowance — monthly', group: 'Salary', aliases: ['other allowance monthly', 'other allowances monthly'] },
  { code: 'salary.otherYearly', label: 'Other allowance — yearly', group: 'Salary', aliases: ['other allowance yearly', 'other allowances yearly', 'other allowance annual'] },
  { code: 'salary.employerPfMonthly', label: 'PF (employer) — monthly', group: 'Salary', aliases: ['employer pf monthly', 'pf employer monthly'] },
  { code: 'salary.employerPfYearly', label: 'PF (employer) — yearly', group: 'Salary', aliases: ['employer pf yearly', 'pf employer yearly', 'employer pf annual'] },
  { code: 'salary.healthInsuranceMonthly', label: 'Health insurance — monthly', group: 'Salary', aliases: ['health insurance monthly'] },
  { code: 'salary.healthInsuranceYearly', label: 'Health insurance — yearly', group: 'Salary', aliases: ['health insurance yearly', 'health insurance annual'] },
  { code: 'salary.healthInsuranceCover', label: 'Health insurance cover', group: 'Salary', aliases: ['health insurance coverage', 'health insurance cover', 'health cover'] },
  { code: 'salary.termInsuranceMonthly', label: 'Term insurance — monthly', group: 'Salary', aliases: ['term insurance monthly'] },
  { code: 'salary.termInsuranceYearly', label: 'Term insurance — yearly', group: 'Salary', aliases: ['term insurance yearly', 'term insurance annual'] },
  { code: 'salary.termInsuranceCover', label: 'Term insurance cover', group: 'Salary', aliases: ['term insurance coverage', 'term insurance cover', 'term cover'] },
  { code: 'salary.monthlyCtc', label: 'Monthly CTC', group: 'Salary', aliases: ['monthly ctc', 'ctc monthly', 'ctc per month'] },
  { code: 'salary.annualCtc', label: 'Annual CTC (from Salary Details)', group: 'Salary', aliases: ['yearly ctc', 'ctc yearly', 'ctc per annum'] },
  // CTC Break-Up document (Employee profile > Salary Details). Common names such as
  // {{Net Pay}}, {{Gross Earnings}}, {{Effective From}} also fill from it — see salary/breakup.
  { code: 'salary.financialYear', label: 'Financial year of the revision', group: 'Salary', aliases: ['financial year', 'fy', 'salary financial year'] },
  { code: 'salary.grossMonthly', label: 'Gross — monthly', group: 'Salary', aliases: ['gross monthly', 'monthly gross', 'gross per month', 'gross salary monthly'] },
  { code: 'salary.grossYearly', label: 'Gross — yearly', group: 'Salary', aliases: ['gross yearly', 'annual gross', 'yearly gross', 'gross per annum', 'gross salary yearly'] },
  { code: 'salary.deductionsMonthly', label: 'Total deductions — monthly', group: 'Salary', aliases: ['deductions monthly', 'total deductions monthly', 'monthly deductions'] },
  { code: 'salary.deductionsYearly', label: 'Total deductions — yearly', group: 'Salary', aliases: ['deductions yearly', 'total deductions yearly', 'annual deductions'] },
  { code: 'salary.netMonthly', label: 'Net pay — monthly', group: 'Salary', aliases: ['net monthly', 'net pay monthly', 'monthly net', 'net salary monthly', 'take home monthly'] },
  { code: 'salary.netYearly', label: 'Net pay — yearly', group: 'Salary', aliases: ['net yearly', 'net pay yearly', 'annual net', 'net salary yearly', 'take home yearly'] },
  { code: 'salary.employerEsiMonthly', label: 'ESI (employer) — monthly', group: 'Salary', aliases: ['employer esi monthly', 'esi employer monthly'] },
  { code: 'salary.employerEsiYearly', label: 'ESI (employer) — yearly', group: 'Salary', aliases: ['employer esi yearly', 'esi employer yearly', 'employer esi annual'] },
  { code: 'salary.bonusYearly', label: 'Bonus — yearly (in CTC)', group: 'Salary', aliases: ['bonus yearly', 'annual bonus', 'statutory bonus'] },
  { code: 'salary.breakup', label: 'CTC break-up table (component, per month, per year)', group: 'Salary', aliases: ['ctc breakup', 'ctc break up', 'ctc breakup table', 'salary breakup', 'salary break up', 'breakup table'] },

  // Aliases follow the reference payslip template's placeholder names
  // (scripts/make-payslip-template-sample.mjs: {{month}}, {{uanNumber}},
  // {{netSalaryWords}} …) plus the obvious spellings, so an uploaded design
  // that uses them is filled without mapping each field by hand. Labels are
  // normalised before matching ("uanNumber" / "uan_number" → "uan number").
  { code: 'payslip.month', label: 'Pay month (e.g. SEPTEMBER 2026)', group: 'Payslip', aliases: ['month', 'pay month', 'salary month', 'payslip month', 'month year', 'for the month of', 'pay period'] },
  { code: 'payslip.title', label: 'Title line (PAYSLIP FOR THE MONTH OF …)', group: 'Payslip', aliases: ['payslip title', 'title'] },
  { code: 'payslip.generated', label: 'Generated date', group: 'Payslip', aliases: ['generated date', 'generated', 'generated on', 'date generated', 'payslip date', 'print date', 'printed on'] },
  { code: 'payslip.uan', label: 'UAN no', group: 'Payslip', aliases: ['uan', 'uan no', 'uan number'] },
  { code: 'payslip.esi', label: 'ESI no', group: 'Payslip', aliases: ['esi', 'esi no', 'esi number', 'esic no', 'esic number'] },
  { code: 'payslip.pf', label: 'PF no', group: 'Payslip', aliases: ['pf', 'pf no', 'pf number', 'epf no', 'epf number'] },
  { code: 'payslip.nodw', label: 'Working days (NODW)', group: 'Payslip', aliases: ['working days', 'nodw', 'nodw days', 'no of working days', 'total working days', 'days in month', 'month days'] },
  { code: 'payslip.nopl', label: 'Payable days (NOPL)', group: 'Payslip', aliases: ['pay days', 'payable days', 'paid days', 'nopl', 'nopl days', 'no of paid days', 'no of payable days'] },
  { code: 'payslip.noph', label: 'Paid holidays (NOPH)', group: 'Payslip', aliases: ['noph', 'noph days', 'nop holidays', 'paid holidays', 'no of paid holidays', 'holidays'] },
  { code: 'payslip.lop', label: 'LOP days', group: 'Payslip', aliases: ['lop', 'lop days', 'loss of pay', 'loss of pay days'] },
  { code: 'payslip.lom', label: 'Loss of minutes amount', group: 'Payslip', aliases: ['lom', 'lom days', 'lom minutes', 'loss of minutes', 'loss of minute'] },
  { code: 'payslip.doj', label: 'Date of joining', group: 'Payslip', aliases: ['payslip doj', 'joined on'] },
  { code: 'payslip.father', label: 'Father name', group: 'Payslip', aliases: ['father name', 'fathers name', 'father s name', 'father', 'father husband name'] },
  { code: 'payslip.bankAccount', label: 'Bank account no', group: 'Payslip', aliases: ['bank account no', 'bank account number', 'bank account', 'bank a c', 'bank a c no', 'bank ac', 'bank ac no', 'account no', 'account number', 'a c no'] },
  { code: 'payslip.bankName', label: 'Bank name', group: 'Payslip', aliases: ['bank name', 'bank'] },
  { code: 'payslip.earnings', label: 'Earnings table', group: 'Payslip', aliases: ['earnings table', 'earnings'] },
  { code: 'payslip.deductions', label: 'Deductions table', group: 'Payslip', aliases: ['deductions table', 'deductions'] },
  { code: 'payslip.fixedTotal', label: 'Total fixed', group: 'Payslip', aliases: ['fixed gross', 'total fixed', 'fixed total', 'gross fixed', 'fixed salary total'] },
  { code: 'payslip.grossTotal', label: 'Total earnings', group: 'Payslip', aliases: ['gross earnings', 'total earnings', 'earnings total', 'total gross', 'gross total', 'gross pay', 'total earning'] },
  { code: 'payslip.dedTotal', label: 'Total deductions', group: 'Payslip', aliases: ['total deductions', 'total deduction', 'deductions total', 'total ded', 'deduction total'] },
  { code: 'payslip.net', label: 'Net salary', group: 'Payslip', aliases: ['net salary', 'net pay', 'net', 'net payable', 'net amount', 'take home', 'net salary rs'] },
  { code: 'payslip.netWords', label: 'Net salary in words', group: 'Payslip', aliases: ['net salary words', 'net salary in words', 'net pay words', 'net pay in words', 'amount in words', 'net in words', 'in words', 'rupees in words', 'salary in words'] },
  { code: 'payslip.clBalance', label: 'CL balance (days)', group: 'Payslip', aliases: ['cl balance', 'cl', 'casual leave balance', 'cl days'] },
  { code: 'payslip.elBalance', label: 'EL balance (days)', group: 'Payslip', aliases: ['el balance', 'el', 'earned leave balance', 'el days'] },
  { code: 'payslip.leave1', label: 'Leave balances — first cell', group: 'Payslip', aliases: ['leave 1', 'leave balance 1', 'leave in credit 1', 'leave credit 1'] },
  { code: 'payslip.leave2', label: 'Leave balances — second cell', group: 'Payslip', aliases: ['leave 2', 'leave balance 2', 'leave in credit 2', 'leave credit 2'] },
  { code: 'payslip.ytdGross', label: 'Year to date gross (needs Show Year-to-Date)', group: 'Payslip', aliases: ['ytd gross', 'year to date gross'] },
  { code: 'payslip.ytdNet', label: 'Year to date net (needs Show Year-to-Date)', group: 'Payslip', aliases: ['ytd net', 'year to date net'] },
  { code: 'payslip.ytdPf', label: 'Year to date PF (needs Show Year-to-Date)', group: 'Payslip', aliases: ['ytd pf', 'year to date pf'] },
  { code: 'payslip.ytdTds', label: 'Year to date TDS (needs Show Year-to-Date)', group: 'Payslip', aliases: ['ytd tds', 'year to date tds'] },
  { code: 'fnf.date', label: 'F&F date', group: 'F&F', aliases: ['settlement date', 'fnf date', 'f f date'] },
  { code: 'fnf.resignationDate', label: 'Resignation date', group: 'F&F', aliases: ['resignation date'] },
  { code: 'fnf.joinDate', label: 'Date of joining', group: 'F&F', aliases: [] },
  { code: 'fnf.leavingDate', label: 'Date of leaving', group: 'F&F', aliases: ['date of leaving', 'leaving date'] },
  { code: 'fnf.month', label: 'Salary month', group: 'F&F', aliases: [] },
  { code: 'fnf.totalDays', label: 'Total days in month', group: 'F&F', aliases: [] },
  { code: 'fnf.paidDays', label: 'Paid days', group: 'F&F', aliases: [] },
  { code: 'fnf.earnings', label: 'Earnings table', group: 'F&F', aliases: [] },
  { code: 'fnf.deductions', label: 'Deductions table', group: 'F&F', aliases: [] },
  { code: 'fnf.leaveDays', label: 'Leave encashment days', group: 'F&F', aliases: ['leave encashment days'] },
  { code: 'fnf.leaveAmount', label: 'Leave encashment amount', group: 'F&F', aliases: ['leave encashment amount'] },
  { code: 'fnf.gratuityPeriod', label: 'Gratuity period', group: 'F&F', aliases: ['gratuity eligibility period', 'gratuity period'] },
  { code: 'fnf.gratuityAmount', label: 'Gratuity amount', group: 'F&F', aliases: ['gratuity amount'] },
  { code: 'fnf.gratuityStatus', label: 'Gratuity status / remark', group: 'F&F', aliases: ['gratuity status', 'gratuity remark'] },
  { code: 'fnf.incentiveActual', label: 'Incentive (actual)', group: 'F&F', aliases: ['incentive actual', 'incentive period'] },
  { code: 'fnf.incentiveEarned', label: 'Incentive (earned)', group: 'F&F', aliases: ['incentive amount', 'incentive earned'] },
  { code: 'fnf.incentiveStatus', label: 'Incentive status / remark', group: 'F&F', aliases: ['incentive status', 'incentive remark'] },
  { code: 'fnf.bonusPeriod', label: 'Bonus period', group: 'F&F', aliases: ['bonus period'] },
  { code: 'fnf.bonusAmount', label: 'Bonus amount', group: 'F&F', aliases: ['bonus amount'] },
  { code: 'fnf.earnTotalActual', label: 'Total earnings (actual)', group: 'F&F', aliases: [] },
  { code: 'fnf.earnTotalEarned', label: 'Total earnings (earned)', group: 'F&F', aliases: [] },
  { code: 'fnf.otherTotal', label: 'Other earnings total', group: 'F&F', aliases: ['other earnings total', 'other earnings'] },
  { code: 'fnf.dedTotalActual', label: 'Total deductions (actual)', group: 'F&F', aliases: ['actual deductions'] },
  { code: 'fnf.dedTotalEarned', label: 'Total deductions (earned)', group: 'F&F', aliases: [] },
  { code: 'fnf.netActual', label: 'Net salary (actual)', group: 'F&F', aliases: ['actual net salary'] },
  { code: 'fnf.netEarned', label: 'Net salary (earned)', group: 'F&F', aliases: [] },
  { code: 'fnf.salaryStatus', label: 'Salary status', group: 'F&F', aliases: ['salary status'] },
  { code: 'fnf.netPayable', label: 'Net payable (amount · status)', group: 'F&F', aliases: [] },
  { code: 'fnf.netAmount', label: 'Net payable (amount only)', group: 'F&F', aliases: ['net payable amount'] },
  { code: 'fnf.paymentStatus', label: 'Payment status', group: 'F&F', aliases: ['payment status', 'net payable status'] },
  { code: 'fnf.netWords', label: 'Net payable in words', group: 'F&F', aliases: ['net payable words', 'net payable in words'] },
  { code: 'fnf.ackDate', label: 'Acknowledgement date', group: 'F&F', aliases: ['acknowledgement date', 'acknowledgment date'] },
  { code: 'fnf.preparedBy', label: 'Prepared by', group: 'F&F', aliases: ['prepared by'] },
  { code: 'fnf.verifiedBy', label: 'Verified by (finance)', group: 'F&F', aliases: ['verified by', 'finance verified by'] },
  { code: 'fnf.approval1', label: 'Approval 1 (manager / HOD)', group: 'F&F', aliases: ['approval1', 'approval 1', 'first approval', 'manager approval'] },
  { code: 'fnf.approval2', label: 'Approval 2 (HR)', group: 'F&F', aliases: ['approval2', 'approval 2', 'second approval', 'hr approval'] },
  { code: 'nodue.ref', label: 'Reference no', group: 'No Due', aliases: ['certificate reference', 'certificate ref', 'certificate no', 'no due ref'] },
  { code: 'nodue.date', label: 'Date', group: 'No Due', aliases: ['certificate date', 'no due date'] },
  { code: 'nodue.joinDate', label: 'Date of joining', group: 'No Due', aliases: [] },
  { code: 'nodue.lastDay', label: 'Last working day', group: 'No Due', aliases: [] },
  { code: 'nodue.reason', label: 'Reason for leaving', group: 'No Due', aliases: ['reason for leaving', 'leaving reason', 'separation reason'] },
  { code: 'nodue.clearances', label: 'Clearance table', group: 'No Due', aliases: [] },
  { code: 'nodue.status', label: 'Overall clearance status', group: 'No Due', aliases: ['clearance status', 'overall clearance status', 'overall status'] },
  { code: 'nodue.managerStatus', label: 'Manager / HOD — status', group: 'No Due', aliases: ['manager status', 'hod status'] },
  { code: 'nodue.managerRemark', label: 'Manager / HOD — remarks', group: 'No Due', aliases: ['manager remarks sign', 'manager remarks', 'manager remark', 'hod remarks'] },
  { code: 'nodue.itStatus', label: 'IT — status', group: 'No Due', aliases: ['it status'] },
  { code: 'nodue.itRemark', label: 'IT — remarks', group: 'No Due', aliases: ['it remarks sign', 'it remarks', 'it remark'] },
  { code: 'nodue.financeStatus', label: 'Finance — status', group: 'No Due', aliases: ['finance status', 'accounts status'] },
  { code: 'nodue.financeRemark', label: 'Finance — remarks', group: 'No Due', aliases: ['finance remarks sign', 'finance remarks', 'finance remark', 'accounts remarks'] },
  { code: 'nodue.hrStatus', label: 'HR — status', group: 'No Due', aliases: ['hr status'] },
  { code: 'nodue.hrRemark', label: 'HR — remarks', group: 'No Due', aliases: ['hr remarks sign', 'hr remarks', 'hr remark'] },
  { code: 'pass.no', label: 'Pass no', group: 'Pass', aliases: [] },
  { code: 'pass.type', label: 'Pass type', group: 'Pass', aliases: [] },
  { code: 'pass.status', label: 'Status', group: 'Pass', aliases: [] },
  { code: 'pass.date', label: 'Visit date', group: 'Pass', aliases: [] },
  { code: 'pass.validFrom', label: 'Valid from', group: 'Pass', aliases: [] },
  { code: 'pass.validTo', label: 'Valid to', group: 'Pass', aliases: [] },
  { code: 'pass.visitorName', label: 'Visitor name', group: 'Pass', aliases: [] },
  { code: 'pass.mobile', label: 'Mobile', group: 'Pass', aliases: [] },
  { code: 'pass.visitorType', label: 'Visitor type', group: 'Pass', aliases: [] },
  { code: 'pass.party', label: 'Party / company', group: 'Pass', aliases: [] },
  { code: 'pass.email', label: 'Email', group: 'Pass', aliases: [] },
  { code: 'pass.address', label: 'Address', group: 'Pass', aliases: [] },
  { code: 'pass.purpose', label: 'Purpose', group: 'Pass', aliases: [] },
  { code: 'pass.host', label: 'Person to meet', group: 'Pass', aliases: [] },
  { code: 'pass.persons', label: 'No. of persons', group: 'Pass', aliases: [] },
  { code: 'pass.plannedIn', label: 'Planned in', group: 'Pass', aliases: [] },
  { code: 'pass.plannedOut', label: 'Planned out', group: 'Pass', aliases: [] },
  { code: 'pass.food', label: 'Food required', group: 'Pass', aliases: [] },
  { code: 'pass.foodCategory', label: 'Food category', group: 'Pass', aliases: [] },
  { code: 'pass.foodType', label: 'Food type', group: 'Pass', aliases: [] },
  { code: 'pass.gadgets', label: 'Gadgets', group: 'Pass', aliases: [] },
  { code: 'pass.checkIn', label: 'Check-in', group: 'Pass', aliases: [] },
  { code: 'pass.checkOut', label: 'Check-out', group: 'Pass', aliases: [] },
  { code: 'pass.qr', label: 'QR code (image)', group: 'Pass', aliases: [] },
  { code: 'pass.qrToken', label: 'QR token', group: 'Pass', aliases: [] },
  { code: 'bank.date', label: 'Date', group: 'Bank letter', aliases: [] },
  { code: 'bank.name', label: 'Bank name', group: 'Bank letter', aliases: [] },
  { code: 'bank.branch', label: 'Bank branch', group: 'Bank letter', aliases: [] },
  { code: 'bank.month', label: 'Salary month', group: 'Bank letter', aliases: [] },
  { code: 'bank.total', label: 'Total amount', group: 'Bank letter', aliases: [] },
  { code: 'bank.employees', label: 'Employee table', group: 'Bank letter', aliases: [] },
  { code: 'bank.count', label: 'Total row label', group: 'Bank letter', aliases: [] },
  { code: 'incentive.month', label: 'Incentive month', group: 'Incentive', aliases: ['incentive month', 'report month'] },
  { code: 'incentive.scope', label: 'Report scope', group: 'Incentive', aliases: ['report scope', 'scope'] },
  { code: 'incentive.count', label: 'Total employees', group: 'Incentive', aliases: ['total employees', 'employee count'] },
  { code: 'incentive.total', label: 'Total PMS net', group: 'Incentive', aliases: ['total pms net', 'pms net total', 'total net'] },
  { code: 'incentive.rows', label: 'Incentive table', group: 'Incentive', aliases: [] },
  { code: FIXED_SOURCE, label: 'Fixed text (set here)', group: 'Other', aliases: [] },
  { code: MANUAL_SOURCE, label: 'Type at download', group: 'Other', aliases: [] },
];

const SOURCE_BY_CODE = new Map(PLACEHOLDER_SOURCES.map((s) => [s.code, s]));
/** alias → every source that answers to it, in catalogue order (an alias like "email" fits a person and a company). */
const SOURCES_BY_ALIAS = new Map<string, string[]>();
for (const s of PLACEHOLDER_SOURCES) for (const a of s.aliases) SOURCES_BY_ALIAS.set(a, [...(SOURCES_BY_ALIAS.get(a) ?? []), s.code]);

const LETTER_DOCS = [
  'OFFER_LETTER', 'APPOINTMENT_LETTER', 'WARNING_LETTER', 'SHOW_CAUSE', 'SERVICE_LETTER', 'BONAFIDE', 'COMPANY_RELIEVING',
  'CONFIRMATION', 'PROMOTION', 'DESIGNATION_CHANGE', 'INTERNAL_TRANSFER', 'INTERNSHIP_ACCEPTANCE', 'INTERNSHIP_COMPLETION', 'INCREMENT_LETTER',
];
type Group = PlaceholderSource['group'];
/** The source groups each document's generator fills — an upload is auto-mapped only within them. */
const DOC_GROUPS: Record<string, Group[]> = {
  PAYSLIP: ['Company', 'Person', 'Payslip'],
  FNF_STATEMENT: ['Company', 'Person', 'F&F'],
  NO_DUE_FORM: ['Company', 'Person', 'No Due'],
  BANK_LETTER: ['Company', 'Bank letter'],
  VISITOR_PASS: ['Company', 'Pass'],
  GATE_PASS: ['Company', 'Pass'],
  INCENTIVE_REGISTER: ['Company', 'Incentive'],
  CTC_BREAKUP: ['Company', 'Person', 'Salary', 'Letter'],
  TRAINING_CERTIFICATE: ['Company', 'Person', 'Certificate'],
  ...Object.fromEntries(LETTER_DOCS.map((d) => [d, ['Company', 'Person', 'Letter', 'Recruitment', 'Salary'] as Group[]])),
};
/** Words that mean a different field on a particular document (checked before the general aliases). */
const LETTER_ALIASES: Record<string, string> = {
  'certificate reference': 'letter.ref', 'certificate ref': 'letter.ref', 'reference': 'letter.ref',
  'generated date': 'letter.date', 'generated': 'letter.date', 'employee id': 'person.code', 'emp id': 'person.code',
  'location': 'letter.workLocation', 'employee type': 'letter.employmentType', 'month': 'letter.absencePeriod',
};
const DOC_ALIASES: Record<string, Record<string, string>> = {
  ...Object.fromEntries(LETTER_DOCS.map((d) => [d, LETTER_ALIASES])),
  FNF_STATEMENT: {
    'month': 'fnf.month', 'working days': 'fnf.totalDays', 'total days': 'fnf.totalDays', 'pay days': 'fnf.paidDays', 'paid days': 'fnf.paidDays',
    'fixed gross': 'fnf.earnTotalActual', 'gross earnings': 'fnf.earnTotalEarned', 'actual deductions': 'fnf.dedTotalActual',
    'total deductions': 'fnf.dedTotalEarned', 'actual net salary': 'fnf.netActual', 'net salary': 'fnf.netEarned',
    'net payable': 'fnf.netAmount', 'date of joining': 'fnf.joinDate', 'earnings table': 'fnf.earnings', 'deductions table': 'fnf.deductions',
  },
  NO_DUE_FORM: { 'last working day': 'nodue.lastDay', 'date of joining': 'nodue.joinDate' },
  CTC_BREAKUP: {
    'emp id': 'person.code', 'employee id': 'person.code', 'date': 'letter.date', 'generated date': 'letter.date',
    'effective from': 'letter.effectiveDate', 'effective date': 'letter.effectiveDate', 'with effect from': 'letter.effectiveDate', 'wef': 'letter.effectiveDate',
    'gross': 'salary.grossMonthly', 'gross salary': 'salary.grossMonthly', 'gross earnings': 'salary.grossMonthly',
    'net': 'salary.netMonthly', 'net pay': 'salary.netMonthly', 'net salary': 'salary.netMonthly', 'take home': 'salary.netMonthly',
    'total deductions': 'salary.deductionsMonthly', 'ctc': 'salary.annualCtc', 'annual ctc': 'salary.annualCtc', 'total ctc': 'salary.annualCtc',
    'ctc breakup': 'salary.breakup', 'ctc break up': 'salary.breakup', 'salary breakup': 'salary.breakup',
  },
  BANK_LETTER: {
    'generated date': 'bank.date', 'date': 'bank.date', 'bank name': 'bank.name', 'branch name': 'bank.branch', 'branch': 'bank.branch',
    'month': 'bank.month', 'total amount': 'bank.total', 'total': 'bank.total',
  },
  ...Object.fromEntries(['VISITOR_PASS', 'GATE_PASS'].map((d) => [d, {
    'employee name': 'pass.visitorName', 'name': 'pass.visitorName', 'visitor name': 'pass.visitorName', 'mobile number': 'pass.mobile', 'mobile': 'pass.mobile',
    'type': 'pass.visitorType', 'visitor type': 'pass.visitorType', 'party': 'pass.party', 'email': 'pass.email', 'address': 'pass.address',
    'purpose': 'pass.purpose', 'pass no': 'pass.no', 'gate pass no': 'pass.no', 'pass type': 'pass.type', 'status': 'pass.status',
    'date': 'pass.date', 'no of person': 'pass.persons', 'no of persons': 'pass.persons', 'food required': 'pass.food',
    'food category': 'pass.foodCategory', 'food type': 'pass.foodType', 'gadgets': 'pass.gadgets', 'employee code': 'pass.host', 'host': 'pass.host',
    'person to meet': 'pass.host', 'to meet': 'pass.host', 'check in': 'pass.checkIn', 'check out': 'pass.checkOut', 'qr token': 'pass.qrToken',
  }])),
};

export const sourceLabel = (code: string) => SOURCE_BY_CODE.get(code)?.label ?? code;
export const isKnownSource = (code: string) => SOURCE_BY_CODE.has(code);

/** "Employee  Name" / "employee_name" / "employeeName" → "employee name" */
export const normaliseLabel = (label: string) =>
  label
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[_\-.:]+/g, ' ')
    .replace(/\s+/g, ' ');

/** Stable key for a placeholder label: "Employee Name" → "employee_name". */
export const placeholderKey = (label: string) => normaliseLabel(label).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/**
 * The source a placeholder label maps to. With the document type, only sources
 * that document's generator fills are considered (and its own words first), so
 * {{Generated Date}} on a letter is the letter date, not the payslip date.
 */
export function autoSourceFor(label: string, docType?: string): string {
  const norm = normaliseLabel(label).replace(/[^a-z0-9 ]+/g, '').replace(/\s+/g, ' ').trim();
  const keys = [normaliseLabel(label), norm];
  if (docType) {
    for (const k of keys) {
      const own = DOC_ALIASES[docType]?.[k];
      if (own) return own;
    }
    const groups = DOC_GROUPS[docType];
    for (const k of keys) {
      // The document's own fields first, then person, then company ("father name" on a payslip is the payslip's father name).
      const rank = (code: string) => { const g = SOURCE_BY_CODE.get(code)!.group; return g === 'Company' ? 2 : g === 'Person' ? 1 : 0; };
      const hit = (SOURCES_BY_ALIAS.get(k) ?? []).filter((code) => !groups || groups.includes(SOURCE_BY_CODE.get(code)!.group)).sort((a, b) => rank(a) - rank(b))[0];
      if (hit) return hit;
    }
    return MANUAL_SOURCE;
  }
  for (const k of keys) {
    const hit = SOURCES_BY_ALIAS.get(k)?.[0];
    if (hit) return hit;
  }
  return MANUAL_SOURCE;
}

/** Every source a label could mean (used where the document's own data decides). */
const sourcesFor = (label: string) => {
  const norm = normaliseLabel(label).replace(/[^a-z0-9 ]+/g, '').replace(/\s+/g, ' ').trim();
  return [...new Set([...(SOURCES_BY_ALIAS.get(normaliseLabel(label)) ?? []), ...(SOURCES_BY_ALIAS.get(norm) ?? [])])];
};

/**
 * Value for a field still set to "Type at download" whose label names a data
 * source this document supplies (e.g. {{salaryStatus}} → Salary status).
 * Templates mapped before those sources existed kept the manual setting, and
 * a document filled without a typing step (F&F, No Due …) printed it blank.
 * undefined → nothing known, keep it manual.
 */
export function manualFallbackValue(field: { label: string; key: string }, bySource: Record<string, string>): string | undefined {
  for (const name of [field.label, field.key]) {
    const hit = sourcesFor(name).find((code) => Object.prototype.hasOwnProperty.call(bySource, code));
    if (hit) return bySource[hit];
  }
  return undefined;
}

/** One placeholder in a template and how it is filled (DocumentTemplateFile.fieldsJson). */
export type TemplateField = {
  key: string;
  label: string;
  source: string;
  /** false = shown but not editable at download (e.g. salary figures). */
  editable: boolean;
  /** Sample text in the design that this field replaces (instead of a {{placeholder}}). */
  match?: string;
  /** More spellings of the same sample text (e.g. "… Pvt Ltd" and "… Private Ltd"). */
  alsoMatch?: string[];
  /** Only replace on these text lines (TemplateScan line ids) — for sample text that also appears elsewhere. */
  lineIds?: string[];
  /**
   * The {{placeholder}} this field fills, as placeholderKey() gives it, when it is
   * not the field's own key — so one placeholder used for different values in a
   * design ({{Amount}} for the monthly and the annual figure) can be split into
   * several fields by lineIds / nth.
   */
  placeholder?: string;
  /** Only the nth (1-based) occurrence of the placeholder / sample text on a line. */
  nth?: number;
  /** Printed around a non-empty value ("to " + manager + "."); nothing is printed for an empty value. */
  prefix?: string;
  suffix?: string;
  /** Not shown in the letter screen (a fixed correction, e.g. "Page 2 of 4"). */
  hidden?: boolean;
  /** For a value alone on its line (a table cell): keep the right edge or centre of the original. */
  align?: 'right' | 'center';
  /** Force the value's weight (when the design's weight can't be read reliably, e.g. two-character values). */
  bold?: boolean;
  /** Force the value's colour (0-255 RGB) — e.g. where the sample was a grey placeholder dash. */
  color?: [number, number, number];
  /**
   * A table in the design: rows[r][c] is the text line of the sample cell
   * (row r, column c), '' for an empty cell. The value is a JSON string[][];
   * rows beyond the design's sample rows continue on an extra page under
   * the header cells. aligns: per column, default left.
   */
  table?: {
    rows: string[][];
    header?: string[];
    aligns?: ('left' | 'right')[];
    /**
     * Keep a long table on the template page: when there are more rows than the
     * design's sample rows, the rows inside this box (PDF points, origin
     * bottom-left; top > bottom, the interior between the header and the total
     * row) are redrawn closer together. cols are the x of the vertical borders
     * (first to last). Tables with the same group share one row count so a
     * grid shared by two tables (earnings | deductions) stays aligned.
     */
    fit?: {
      group: string;
      top: number;
      bottom: number;
      cols: number[];
      maxRows?: number;
      /**
       * Let the table grow at the design's own row height: the page below the table
       * (from y = cut, the blank band above the footer, up to the total row) moves
       * down by the extra rows, at most maxDelta points. Preferred over squeezing.
       */
      grow?: { cut: number; maxDelta: number };
    };
  };
  /** A blank box on the page the value is written into, wrapped (PDF points, origin bottom-left; y = top edge). */
  area?: { page: number; x: number; y: number; w: number; h: number; size?: number };
  /** Image in the design this field replaces, e.g. the logo (TemplateScan image id). */
  imageId?: string;
  /** The text for a Fixed text field. */
  fixed?: string;
};

export type TemplateFields = { v: 1; fields: TemplateField[] };

export function parseTemplateFields(raw: unknown): TemplateFields | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const j = JSON.parse(raw) as TemplateFields;
    if (j?.v !== 1 || !Array.isArray(j.fields)) return null;
    return {
      v: 1,
      fields: j.fields
        .filter((f) => f && typeof f.key === 'string' && typeof f.label === 'string')
        .map((f) => ({
          key: f.key,
          label: f.label,
          source: isKnownSource(f.source) ? f.source : MANUAL_SOURCE,
          editable: f.editable !== false,
          ...(typeof f.match === 'string' && f.match ? { match: f.match } : {}),
          ...(Array.isArray(f.alsoMatch) && f.alsoMatch.length ? { alsoMatch: f.alsoMatch.filter((m) => typeof m === 'string' && m).slice(0, 10) } : {}),
          ...(Array.isArray(f.lineIds) && f.lineIds.length ? { lineIds: f.lineIds.filter((m) => typeof m === 'string' && m).slice(0, 40) } : {}),
          ...(typeof f.placeholder === 'string' && f.placeholder ? { placeholder: f.placeholder } : {}),
          ...(Number.isInteger(f.nth) && (f.nth as number) > 0 ? { nth: f.nth } : {}),
          ...(typeof f.prefix === 'string' && f.prefix ? { prefix: f.prefix.slice(0, 200) } : {}),
          ...(typeof f.suffix === 'string' && f.suffix ? { suffix: f.suffix.slice(0, 200) } : {}),
          ...(f.hidden === true ? { hidden: true } : {}),
          ...(f.align === 'right' || f.align === 'center' ? { align: f.align } : {}),
          ...(typeof f.bold === 'boolean' ? { bold: f.bold } : {}),
          ...(Array.isArray(f.color) && f.color.length === 3 && f.color.every((n) => typeof n === 'number') ? { color: f.color } : {}),
          ...(f.table && Array.isArray(f.table.rows)
            ? {
                table: {
                  rows: f.table.rows.filter(Array.isArray).map((r) => r.map((c) => (typeof c === 'string' ? c : ''))),
                  ...(Array.isArray(f.table.header) ? { header: f.table.header.map((c) => (typeof c === 'string' ? c : '')) } : {}),
                  ...(Array.isArray(f.table.aligns) ? { aligns: f.table.aligns.map((a) => (a === 'right' ? 'right' : 'left')) } : {}),
                  ...(f.table.fit &&
                  typeof f.table.fit.group === 'string' &&
                  [f.table.fit.top, f.table.fit.bottom].every((n) => typeof n === 'number' && Number.isFinite(n)) &&
                  Array.isArray(f.table.fit.cols) &&
                  f.table.fit.cols.length >= 2 &&
                  f.table.fit.cols.every((n) => typeof n === 'number' && Number.isFinite(n))
                    ? {
                        fit: {
                          group: f.table.fit.group,
                          top: f.table.fit.top,
                          bottom: f.table.fit.bottom,
                          cols: f.table.fit.cols,
                          ...(typeof f.table.fit.maxRows === 'number' ? { maxRows: f.table.fit.maxRows } : {}),
                          ...(f.table.fit.grow && typeof f.table.fit.grow.cut === 'number' && typeof f.table.fit.grow.maxDelta === 'number'
                            ? { grow: { cut: f.table.fit.grow.cut, maxDelta: f.table.fit.grow.maxDelta } }
                            : {}),
                        },
                      }
                    : {}),
                },
              }
            : {}),
          ...(f.area && [f.area.page, f.area.x, f.area.y, f.area.w, f.area.h].every((n) => typeof n === 'number' && Number.isFinite(n))
            ? { area: { page: f.area.page, x: f.area.x, y: f.area.y, w: f.area.w, h: f.area.h, ...(typeof f.area.size === 'number' ? { size: f.area.size } : {}) } }
            : {}),
          ...(typeof f.imageId === 'string' && f.imageId ? { imageId: f.imageId } : {}),
          ...(typeof f.fixed === 'string' ? { fixed: f.fixed } : {}),
        })),
    };
  } catch {
    return null;
  }
}
