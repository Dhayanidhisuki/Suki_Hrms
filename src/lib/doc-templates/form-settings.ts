/**
 * Form settings — what an admin can change on a form that keeps the system's
 * layout (payslip, F&F statement, visitor pass, gate pass, incentive register,
 * No Due form, bank letter): the title, any printed label, which optional
 * rows / blocks show, an extra note and the footer note.
 *
 * Client-safe: the settings screen lists FORM_FIELDS; the generators call
 * formView() with the company's published settings (or a draft, for preview).
 * Labels are keyed by their built-in text, so a renamed label never depends on
 * a code-only key. Settings apply to the built-in layouts only — an uploaded
 * "own designed PDF" prints exactly as designed.
 */

export type FormSettings = {
  /** '' keeps the built-in title. */
  title: string;
  /** Printed above the footer / sign-off ('' = none). */
  note: string;
  /** '' keeps the branding's footer note (or the form's own closing line). */
  footerNote: string;
  /** Built-in label text → the company's text. */
  labels: Record<string, string>;
  /** Built-in label texts of rows / blocks not printed. */
  hidden: string[];
};

export const EMPTY_FORM_SETTINGS: FormSettings = { title: '', note: '', footerNote: '', labels: {}, hidden: [] };

export type FormField = { label: string; hideable?: boolean; group: string };

const f = (group: string, labels: string[], hideable = false): FormField[] => labels.map((label) => ({ label, group, hideable }));

/** The built-in title of each form (shown as the placeholder on the settings screen). */
export const FORM_TITLES: Record<string, string> = {
  PAYSLIP: 'PAYSLIP / TIME CARD AS PER RULE 103-B',
  FNF_STATEMENT: 'FULL AND FINAL SETTLEMENT STATEMENT',
  NO_DUE_FORM: 'No Due / Clearance Certificate',
  BANK_LETTER: 'Salary Credit Request',
  VISITOR_PASS: 'VISITOR PASS',
  GATE_PASS: 'GATE PASS',
  INCENTIVE_REGISTER: 'PMS Incentives Register (Performance Incentive Report)',
  CTC_BREAKUP: 'ANNEXURE - I : CTC BREAK-UP',
  TRAINING_CERTIFICATE: 'Certificate of Completion',
};

/** Every label each form prints, in order; hideable ones can be left out. */
export const FORM_FIELDS: Record<string, FormField[]> = {
  // The built-in certificate's wording comes from Masters → Learning → Certificates; here only the
  // title and the note (printed under the completion line) apply, where that wording leaves them empty.
  TRAINING_CERTIFICATE: [],
  PAYSLIP: [
    ...f('Employee details', ['Name']),
    ...f('Employee details', ['Emp ID', 'UAN No', 'ESI No', 'Father Name'], true),
    ...f('Attendance', ['Working days', 'Pay days', 'LOP days'], true),
    ...f('Employee details', ['Designation', 'Department'], true),
    ...f('Salary table', ['Earnings', 'Earnings (Rs)', 'Deductions', 'Amount', 'Total', 'Total Deductions', 'Net Salary']),
    ...f('Salary table', ['Actual (Rs)', 'Leave In Credit', 'Amount in words:'], true),
    ...f('Sign-off', ['Received payment as per Form 25B', 'Seal Of the Company', 'Signature Of Employee'], true),
  ],
  FNF_STATEMENT: [
    ...f('Employee details', ['Name of the employee', 'Emp ID', 'Designation', 'Department', 'F & F Date', 'Resignation Date', 'Date of Joining', 'Date of Leaving']),
    ...f('Salary', ['Salary Particulars', 'Total Days in the Month', 'Paid days', 'Earnings', 'Actual', 'Earned', 'Total', 'Less Deductions (-)', 'Total Deductions', 'Net Salary (For Current Month)']),
    ...f('Other earnings', ['Other Earnings', 'Eligibility Period', 'Net Payable (Rs)']),
    ...f('Other earnings', ['Earned Leave Encashment (Days)', 'Gratuity (Eligible)', 'Incentives', 'Bonus', 'Amount in Words'], true),
    ...f('Sign-off', ['Prepared By', 'Verified By', 'Approval 1', 'Approval 2', 'EXECUTIVE - HR', 'MANAGER - HR & ADMIN', 'CEO', 'FINANCE - HEAD']),
    ...f('Sign-off', ['Declaration'], true),
    ...f('Sign-off', ['Employee Signature']),
  ],
  VISITOR_PASS: [
    ...f('Visitor', ['Name', 'Pass No', 'Valid From', 'Valid To']),
    ...f('Visitor', ['Mobile', 'Type', 'Purpose', 'To Meet'], true),
    ...f('Logistics', ['No. of Persons', 'Food Required', 'Food Category', 'Food Type', 'Gadgets', 'QR Token'], true),
  ],
  GATE_PASS: [
    ...f('Pass', ['Gate Pass No', 'Valid From', 'Valid To']),
    ...f('Pass', ['Pass Type', 'Status', 'Date'], true),
    ...f('Visitor', ['VISITOR DETAILS', 'Name']),
    ...f('Visitor', ['Mobile', 'Visitor Type', 'Party', 'Email', 'Address', 'Purpose'], true),
    ...f('Host and logistics', ['HOST & LOGISTICS', 'Person To Meet']),
    ...f('Host and logistics', ['No. of Persons', 'Planned In', 'Planned Out', 'Food Required', 'Food Category', 'Food Type', 'Gadgets'], true),
    ...f('Gate movement', ['GATE MOVEMENT', 'Check-In', 'Check-Out']),
  ],
  INCENTIVE_REGISTER: [
    ...f('Columns', ['Sl No', 'Emp ID', 'Employee Name', 'PMS NET']),
    ...f('Columns', ['Month/Yr', 'Department', 'Designation', 'DOJ', 'Category', 'PMS INC FI', 'Cal Days', 'LOP', 'Pay Days', 'PMS Inc Earning', 'PMS %', 'PMS Incent', 'EMP ESI(0.75%)', 'Employer(3.25%)', 'Bank A/c No', 'Bank IFSC', 'Bank Name', 'Remarks'], true),
    ...f('Totals', ['Total Employees', 'Total PMS NET']),
  ],
  NO_DUE_FORM: [],
  BANK_LETTER: [],
  CTC_BREAKUP: [
    ...f('Employee details', ['Name', 'Emp ID']),
    ...f('Employee details', ['Designation', 'Department', 'Date of Joining', 'Effective From', 'Financial Year'], true),
    ...f('Salary table', ['Component', 'Per Month', 'Per Annum', 'EARNINGS', 'Gross Salary', 'Total CTC']),
    ...f('Salary table', ['DEDUCTIONS', 'Total Deductions', 'Net Pay', 'EMPLOYER CONTRIBUTION'], true),
    ...f('Sign-off', ['Employee acknowledgement'], true),
  ],
};

/** Clean a submitted / stored settings object. */
export function parseFormSettings(raw: unknown): FormSettings {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const labels: Record<string, string> = {};
  if (o.labels && typeof o.labels === 'object') {
    for (const [k, v] of Object.entries(o.labels as Record<string, unknown>).slice(0, 120)) {
      const text = str(v, 80);
      if (text && k.length <= 80 && text !== k) labels[k] = text;
    }
  }
  const hidden = Array.isArray(o.hidden) ? [...new Set(o.hidden.map((h) => str(h, 80)).filter(Boolean))].slice(0, 120) : [];
  return { title: str(o.title, 150), note: str(o.note, 500), footerNote: str(o.footerNote, 300), labels, hidden };
}

export type FormView = {
  /** The form's title: the company's, else the built-in one. */
  title: (builtIn: string) => string;
  /** A label as the company named it. */
  label: (builtIn: string) => string;
  /** False when the company hid this row / block. */
  shows: (builtIn: string) => boolean;
  note: string;
  footerNote: string;
};

export function formView(settings: FormSettings | null | undefined): FormView {
  const s = settings ?? EMPTY_FORM_SETTINGS;
  const hidden = new Set(s.hidden);
  return {
    title: (builtIn) => s.title || builtIn,
    label: (builtIn) => s.labels[builtIn] || builtIn,
    shows: (builtIn) => !hidden.has(builtIn),
    note: s.note,
    footerNote: s.footerNote,
  };
}
