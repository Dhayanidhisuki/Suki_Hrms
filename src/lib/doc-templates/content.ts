/**
 * Editable document templates — the content model (DocumentTemplate.contentJson).
 *
 * Client-safe (no server imports): the editor page, the preview and the PDF
 * renderer all read it.
 *
 * A LETTER is a list of sections. Each section has a body and optional
 * variants: a variant replaces the section's body for the people its rules
 * match (designation, grade, department, employee type, employment type,
 * location). The most specific matching variant wins; no match → the body.
 *
 * Body markup (plain text, one paragraph per blank-line-separated block):
 *   **bold**  *italic*
 *   - item / • item       bullet list
 *   1. item               numbered list
 *   {{Employee Name}}     a value filled in from HRMS (PLACEHOLDERS below)
 *   [[SALARY_TABLE]]      a block the system draws (LOCKED_BLOCKS), on its own line
 *
 * A FORM (payslip, passes, F&F, No Due, bank letter, incentive register) keeps
 * the system's layout; its content is settings: title, footer note.
 */

import { EMPTY_FORM_SETTINGS, parseFormSettings, type FormSettings } from './form-settings';

export const LETTER_DOC_TYPES = [
  'OFFER_LETTER', 'APPOINTMENT_LETTER', 'WARNING_LETTER', 'SHOW_CAUSE', 'SERVICE_LETTER', 'BONAFIDE', 'COMPANY_RELIEVING',
  'CONFIRMATION', 'PROMOTION', 'DESIGNATION_CHANGE', 'INTERNAL_TRANSFER', 'INTERNSHIP_ACCEPTANCE', 'INTERNSHIP_COMPLETION', 'INCREMENT_LETTER',
] as const;
export type LetterDocType = (typeof LETTER_DOC_TYPES)[number];

export const FORM_DOC_TYPES = ['PAYSLIP', 'FNF_STATEMENT', 'NO_DUE_FORM', 'BANK_LETTER', 'INCENTIVE_REGISTER', 'CTC_BREAKUP', 'VISITOR_PASS', 'GATE_PASS', 'TRAINING_CERTIFICATE'] as const;
export type FormDocType = (typeof FORM_DOC_TYPES)[number];

export type DocGroup = 'Recruitment' | 'Employment' | 'Exit and certificates' | 'Payroll' | 'Passes';

export const DOC_TYPE_INFO: Record<LetterDocType | FormDocType, { label: string; group: DocGroup; kind: 'LETTER' | 'FORM'; owner?: 'CANDIDATE' | 'EMPLOYEE' }> = {
  OFFER_LETTER: { label: 'Offer letter', group: 'Recruitment', kind: 'LETTER', owner: 'CANDIDATE' },
  APPOINTMENT_LETTER: { label: 'Appointment order', group: 'Recruitment', kind: 'LETTER', owner: 'CANDIDATE' },
  INTERNSHIP_ACCEPTANCE: { label: 'Internship acceptance', group: 'Recruitment', kind: 'LETTER', owner: 'CANDIDATE' },
  CONFIRMATION: { label: 'Confirmation letter', group: 'Employment', kind: 'LETTER', owner: 'EMPLOYEE' },
  PROMOTION: { label: 'Promotion letter', group: 'Employment', kind: 'LETTER', owner: 'EMPLOYEE' },
  INCREMENT_LETTER: { label: 'Increment letter', group: 'Employment', kind: 'LETTER', owner: 'EMPLOYEE' },
  DESIGNATION_CHANGE: { label: 'Designation change', group: 'Employment', kind: 'LETTER', owner: 'EMPLOYEE' },
  INTERNAL_TRANSFER: { label: 'Internal transfer', group: 'Employment', kind: 'LETTER', owner: 'EMPLOYEE' },
  WARNING_LETTER: { label: 'Warning letter', group: 'Employment', kind: 'LETTER', owner: 'EMPLOYEE' },
  SHOW_CAUSE: { label: 'Show cause notice', group: 'Employment', kind: 'LETTER', owner: 'EMPLOYEE' },
  COMPANY_RELIEVING: { label: 'Relieving letter', group: 'Exit and certificates', kind: 'LETTER', owner: 'EMPLOYEE' },
  SERVICE_LETTER: { label: 'Service certificate', group: 'Exit and certificates', kind: 'LETTER', owner: 'EMPLOYEE' },
  BONAFIDE: { label: 'Bonafide certificate', group: 'Exit and certificates', kind: 'LETTER', owner: 'EMPLOYEE' },
  INTERNSHIP_COMPLETION: { label: 'Internship completion', group: 'Exit and certificates', kind: 'LETTER', owner: 'EMPLOYEE' },
  NO_DUE_FORM: { label: 'No Due / clearance form', group: 'Exit and certificates', kind: 'FORM' },
  TRAINING_CERTIFICATE: { label: 'Training certificate', group: 'Exit and certificates', kind: 'FORM' },
  FNF_STATEMENT: { label: 'Full and final statement', group: 'Payroll', kind: 'FORM' },
  PAYSLIP: { label: 'Payslip', group: 'Payroll', kind: 'FORM' },
  BANK_LETTER: { label: 'Bank salary letter', group: 'Payroll', kind: 'FORM' },
  INCENTIVE_REGISTER: { label: 'Performance incentive report', group: 'Payroll', kind: 'FORM' },
  CTC_BREAKUP: { label: 'CTC break-up (annexure)', group: 'Payroll', kind: 'FORM' },
  VISITOR_PASS: { label: 'Visitor pass', group: 'Passes', kind: 'FORM' },
  GATE_PASS: { label: 'Gate pass', group: 'Passes', kind: 'FORM' },
};

export const DOC_GROUPS: DocGroup[] = ['Recruitment', 'Employment', 'Exit and certificates', 'Payroll', 'Passes'];

export function isLetterDocType(t: string): t is LetterDocType {
  return (LETTER_DOC_TYPES as readonly string[]).includes(t);
}
export function isEditableDocType(t: string): t is LetterDocType | FormDocType {
  return Object.prototype.hasOwnProperty.call(DOC_TYPE_INFO, t);
}

/* ------------------------------------------------------------------ model */

export type VariantRules = {
  designationIds: number[];
  gradeIds: number[];
  departmentIds: number[];
  employeeTypeIds: number[];
  /** Offer employment type text ("Permanent", "Contract" …), for candidates. */
  employmentTypes: string[];
  unitIds: number[];
};

export type SectionVariant = { id: string; label: string; rules: VariantRules; body: string };
export type DocSection = { id: string; heading: string; showHeading: boolean; body: string; variants: SectionVariant[] };

export type LetterContent = {
  v: 1;
  kind: 'LETTER';
  title: string;
  /** "Dear {{Employee Name}}," line at the top; '' for none (certificates). */
  greeting: string;
  sections: DocSection[];
  showRefDate: boolean;
  showSignature: boolean;
};

/** A form's settings (form-settings.ts): title, note, footer note, renamed and hidden labels. */
export type FormContent = { v: 1; kind: 'FORM' } & FormSettings;

export type DocContent = LetterContent | FormContent;

/** Who the document is being issued for — what variant rules are matched against. */
export type MatchContext = {
  designationId?: number | null;
  gradeId?: number | null;
  departmentId?: number | null;
  employeeTypeId?: number | null;
  employmentType?: string | null;
  unitId?: number | null;
};

export const EMPTY_RULES: VariantRules = { designationIds: [], gradeIds: [], departmentIds: [], employeeTypeIds: [], employmentTypes: [], unitIds: [] };

/** Weight of each rule kind — designation is the most specific, location the least. */
const RULE_WEIGHT: Record<keyof VariantRules, number> = {
  designationIds: 32, gradeIds: 16, departmentIds: 8, employeeTypeIds: 4, employmentTypes: 4, unitIds: 2,
};

function ruleHit(kind: keyof VariantRules, rules: VariantRules, ctx: MatchContext): boolean | null {
  const list = rules[kind] as (number | string)[];
  if (!list?.length) return null; // not part of this variant's rules
  switch (kind) {
    case 'designationIds': return ctx.designationId != null && list.includes(ctx.designationId);
    case 'gradeIds': return ctx.gradeId != null && list.includes(ctx.gradeId);
    case 'departmentIds': return ctx.departmentId != null && list.includes(ctx.departmentId);
    case 'employeeTypeIds': return ctx.employeeTypeId != null && list.includes(ctx.employeeTypeId);
    case 'employmentTypes': {
      const t = (ctx.employmentType ?? '').trim().toLowerCase();
      return Boolean(t) && (list as string[]).some((x) => x.trim().toLowerCase() === t);
    }
    case 'unitIds': return ctx.unitId != null && list.includes(ctx.unitId);
  }
}

/**
 * Specificity of a variant for this person: the sum of the weights of its rule
 * kinds when every rule matches, -1 when any rule fails, 0 for a variant with
 * no rules (never chosen — it would shadow the section body).
 */
export function variantScore(rules: VariantRules, ctx: MatchContext): number {
  let score = 0;
  for (const kind of Object.keys(RULE_WEIGHT) as (keyof VariantRules)[]) {
    const hit = ruleHit(kind, rules, ctx);
    if (hit === false) return -1;
    if (hit) score += RULE_WEIGHT[kind];
  }
  return score;
}

/** The variant this person gets for a section, or null → the section's own body. */
export function pickVariant(section: DocSection, ctx: MatchContext): SectionVariant | null {
  let best: SectionVariant | null = null;
  let bestScore = 0;
  for (const v of section.variants) {
    const s = variantScore(v.rules, ctx);
    if (s > bestScore) {
      best = v;
      bestScore = s;
    }
  }
  return best;
}

/** The body text each section prints for this person. */
export function resolveSections(content: LetterContent, ctx: MatchContext): { section: DocSection; body: string; variant: SectionVariant | null }[] {
  return content.sections.map((section) => {
    const variant = pickVariant(section, ctx);
    return { section, body: variant ? variant.body : section.body, variant };
  });
}

/* ------------------------------------------------------------------ parsing */

const asNums = (v: unknown): number[] => (Array.isArray(v) ? v.map(Number).filter((n) => Number.isInteger(n) && n > 0) : []);
const asStrs = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : []);
const asStr = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');

export const LIMITS = { sections: 40, variants: 30, body: 20_000, heading: 150, title: 150 } as const;

function parseRules(r: unknown): VariantRules {
  const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
  return {
    designationIds: asNums(o.designationIds), gradeIds: asNums(o.gradeIds), departmentIds: asNums(o.departmentIds),
    employeeTypeIds: asNums(o.employeeTypeIds), employmentTypes: asStrs(o.employmentTypes), unitIds: asNums(o.unitIds),
  };
}

let idSeq = 0;
export const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${(idSeq++).toString(36)}`;

/** Validate and normalise stored or submitted content; null when it isn't content at all. */
export function parseContent(raw: unknown): DocContent | null {
  let j: unknown = raw;
  if (typeof raw === 'string') {
    try { j = JSON.parse(raw); } catch { return null; }
  }
  if (!j || typeof j !== 'object') return null;
  const o = j as Record<string, unknown>;
  if (o.kind === 'FORM') {
    return { v: 1, kind: 'FORM', ...parseFormSettings(o) };
  }
  if (o.kind !== 'LETTER' || !Array.isArray(o.sections)) return null;
  const sections: DocSection[] = (o.sections as unknown[]).slice(0, LIMITS.sections).map((s, i) => {
    const so = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
    const variants = Array.isArray(so.variants) ? (so.variants as unknown[]).slice(0, LIMITS.variants) : [];
    return {
      id: asStr(so.id, 40) || `s${i + 1}`,
      heading: asStr(so.heading, LIMITS.heading).trim(),
      showHeading: so.showHeading === true,
      body: asStr(so.body, LIMITS.body),
      variants: variants.map((v, k) => {
        const vo = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
        return { id: asStr(vo.id, 40) || `v${i + 1}_${k + 1}`, label: asStr(vo.label, 100).trim() || `Variant ${k + 1}`, rules: parseRules(vo.rules), body: asStr(vo.body, LIMITS.body) };
      }),
    };
  });
  return {
    v: 1,
    kind: 'LETTER',
    title: asStr(o.title, LIMITS.title).trim(),
    greeting: asStr(o.greeting, 200),
    sections,
    showRefDate: o.showRefDate !== false,
    showSignature: o.showSignature !== false,
  };
}

/* ------------------------------------------------------------------ body markup */

export const LOCKED_BLOCKS = {
  SALARY_TABLE: 'Salary breakup table',
  DOCUMENT_LIST: 'Joining documents list',
  ROLES: 'Roles and responsibilities (JD master)',
  ACCEPTANCE_SLIP: 'Acceptance slip',
  SIGNATURE: 'Signature block',
  PAGE_BREAK: 'Page break',
} as const;
export type LockedBlock = keyof typeof LOCKED_BLOCKS;

export type Inline = { text: string; bold: boolean; italic: boolean; placeholder?: string };
export type Block =
  | { type: 'p'; inlines: Inline[] }
  | { type: 'ul' | 'ol'; items: Inline[][] }
  | { type: 'block'; block: LockedBlock };

const BLOCK_LINE = /^\s*\[\[([A-Z_]+)\]\]\s*$/;
const BULLET = /^\s*(?:[-*•])\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;

/** "Hello **{{Name}}**, *welcome*" → runs of text with bold / italic and placeholder names. */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let bold = false;
  let italic = false;
  let buf = '';
  const flush = () => {
    if (buf) out.push({ text: buf, bold, italic });
    buf = '';
  };
  for (let i = 0; i < text.length; i++) {
    if (text.startsWith('**', i)) { flush(); bold = !bold; i++; continue; }
    // A lone * opens italic only when followed by text ("5 * 3" stays literal), and always closes it.
    if (text[i] === '*' && (italic || (text[i + 1] !== undefined && text[i + 1] !== ' '))) { flush(); italic = !italic; continue; }
    if (text.startsWith('{{', i)) {
      const end = text.indexOf('}}', i + 2);
      if (end > i) {
        flush();
        const name = text.slice(i + 2, end).trim();
        out.push({ text: name, bold, italic, placeholder: name });
        i = end + 1;
        continue;
      }
    }
    buf += text[i];
  }
  flush();
  return out;
}

/** Body text → paragraphs, lists and locked blocks. */
export function parseBody(body: string): Block[] {
  const blocks: Block[] = [];
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  let para: string[] = [];
  let list: { type: 'ul' | 'ol'; items: Inline[][] } | null = null;
  const endPara = () => {
    if (para.length) blocks.push({ type: 'p', inlines: parseInline(para.join(' ').replace(/\s+/g, ' ').trim()) });
    para = [];
  };
  const endList = () => {
    if (list) blocks.push(list);
    list = null;
  };
  for (const line of lines) {
    const blockMatch = BLOCK_LINE.exec(line);
    if (blockMatch && blockMatch[1] in LOCKED_BLOCKS) {
      endPara(); endList();
      blocks.push({ type: 'block', block: blockMatch[1] as LockedBlock });
      continue;
    }
    const b = BULLET.exec(line);
    const n = b ? null : NUMBERED.exec(line);
    if (b || n) {
      endPara();
      const type = b ? 'ul' : 'ol';
      if (!list || list.type !== type) { endList(); list = { type, items: [] }; }
      list.items.push(parseInline((b ?? n)![1].trim()));
      continue;
    }
    if (!line.trim()) { endPara(); endList(); continue; }
    endList();
    para.push(line.trim());
  }
  endPara(); endList();
  return blocks;
}

/** Every {{placeholder}} name used in a body (for the "needs mapping" check). */
export function placeholdersIn(body: string): string[] {
  const out = new Set<string>();
  for (const m of body.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)) out.add(m[1]);
  return [...out];
}

/* ------------------------------------------------------------------ placeholders */

export type PlaceholderDef = { name: string; source: string; group: string; hint?: string };

/**
 * The placeholders the editor offers, by friendly name → HRMS source
 * (document-placeholder-sources.ts codes). Imported documents may use other
 * spellings; those go through autoSourceFor() at render time.
 */
export const PLACEHOLDERS: PlaceholderDef[] = [
  { name: 'Company Name', source: 'company.name', group: 'Company' },
  { name: 'Company Address', source: 'company.address', group: 'Company' },
  { name: 'Company Phone', source: 'company.phone', group: 'Company' },
  { name: 'Company Email', source: 'company.email', group: 'Company' },
  { name: 'Company CIN', source: 'company.cin', group: 'Company' },
  { name: 'Company Website', source: 'company.website', group: 'Company' },

  { name: 'Employee Name', source: 'person.name', group: 'Person', hint: 'Employee or candidate' },
  { name: 'Name with Title', source: 'person.titledName', group: 'Person', hint: 'Mr. / Ms. …' },
  { name: 'Employee Code', source: 'person.code', group: 'Person', hint: 'Application no. for a candidate' },
  { name: "Father's Name", source: 'person.fatherName', group: 'Person' },
  { name: 'Son / Daughter Of', source: 'person.relationPrefix', group: 'Person', hint: 'S/O or D/O' },
  { name: 'He / She', source: 'person.heShe', group: 'Person' },
  { name: 'he / she', source: 'person.heSheLower', group: 'Person' },
  { name: 'His / Her', source: 'person.hisHer', group: 'Person' },
  { name: 'Him / Her', source: 'person.himHer', group: 'Person' },
  { name: 'Address', source: 'person.address', group: 'Person', hint: "The person's address" },
  { name: 'Address Line 1', source: 'person.addressLine1', group: 'Person' },
  { name: 'Address Line 2', source: 'person.addressLine2', group: 'Person' },
  { name: 'Mobile', source: 'person.phone', group: 'Person' },
  { name: 'Email', source: 'person.email', group: 'Person', hint: 'Office email, else personal' },
  { name: 'PAN', source: 'person.pan', group: 'Person' },
  { name: 'Aadhaar', source: 'person.aadhaar', group: 'Person' },

  { name: 'Designation', source: 'person.designation', group: 'Job (masters)' },
  { name: 'Department', source: 'person.department', group: 'Job (masters)' },
  { name: 'Sub Department', source: 'person.subDepartment', group: 'Job (masters)' },
  { name: 'Grade', source: 'person.grade', group: 'Job (masters)' },
  { name: 'Employee Type', source: 'letter.employmentType', group: 'Job (masters)', hint: 'Permanent, Contract …' },
  { name: 'Work Location', source: 'letter.workLocation', group: 'Job (masters)' },
  { name: 'Reporting Manager', source: 'letter.reportingManager', group: 'Job (masters)' },
  { name: 'Date of Joining', source: 'person.joinDate', group: 'Job (masters)' },
  { name: 'Probation Period', source: 'letter.probation', group: 'Job (masters)' },
  { name: 'Notice Period', source: 'person.noticePeriod', group: 'Job (masters)' },
  { name: 'Confirmation Date', source: 'person.confirmationDate', group: 'Job (masters)' },
  { name: 'Years of Service', source: 'person.completedYears', group: 'Job (masters)' },

  { name: 'Annual CTC', source: 'letter.ctc', group: 'Salary', hint: 'Offer CTC, or the CTC typed on the letter' },
  { name: 'Monthly CTC', source: 'salary.monthlyCtc', group: 'Salary' },
  { name: 'Previous CTC', source: 'letter.previousCtc', group: 'Salary' },
  { name: 'Increment %', source: 'letter.incrementPercent', group: 'Salary' },

  { name: 'Reference No', source: 'letter.ref', group: 'Letter' },
  { name: 'Letter Date', source: 'letter.date', group: 'Letter' },
  { name: 'Effective Date', source: 'letter.effectiveDate', group: 'Letter' },
  { name: 'Offer Valid Until', source: 'letter.validUntil', group: 'Letter' },
  { name: 'Last Working Day', source: 'letter.lastWorkingDay', group: 'Letter' },
  { name: 'Purpose', source: 'letter.purpose', group: 'Letter' },
  { name: 'Misconduct', source: 'letter.misconduct', group: 'Letter' },
  { name: 'Particulars', source: 'letter.absencePeriod', group: 'Letter' },
  { name: 'Reply By', source: 'letter.explanationDeadline', group: 'Letter' },
  { name: 'Previous Designation', source: 'letter.previousDesignation', group: 'Letter' },
  { name: 'Previous Department', source: 'letter.previousDepartment', group: 'Letter' },
  { name: 'Transfer Location', source: 'letter.transferLocation', group: 'Letter' },
  { name: 'Internship Period', source: 'letter.internshipPeriod', group: 'Letter' },
  { name: 'College', source: 'intern.college', group: 'Letter' },
  { name: 'Course', source: 'intern.course', group: 'Letter' },
];

const norm = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim();
const PLACEHOLDER_BY_NAME = new Map(PLACEHOLDERS.map((p) => [norm(p.name), p.source]));

/** The editor's own name for a placeholder, or null → resolve it by alias (imported text). */
export function placeholderSource(name: string): string | null {
  const n = name.trim();
  if (/^[a-z]+\.[A-Za-z0-9]+$/.test(n)) return n; // a source code written directly: {{person.name}}
  return PLACEHOLDER_BY_NAME.get(norm(n)) ?? null;
}

/* ------------------------------------------------------------------ ready-made wording */

const sec = (id: string, heading: string, body: string, showHeading = false): DocSection => ({ id, heading, showHeading, body, variants: [] });

const letter = (title: string, greeting: string, sections: DocSection[], extra: Partial<LetterContent> = {}): LetterContent => ({
  v: 1, kind: 'LETTER', title, greeting, sections, showRefDate: true, showSignature: true, ...extra,
});

/**
 * The wording every letter type starts with (the same text the built-in
 * letters print). A company edits it on the page; nothing here is any
 * company's own wording.
 */
export function defaultContent(docType: string): DocContent {
  switch (docType) {
    case 'OFFER_LETTER':
      return letter('Offer Letter', 'Dear {{Employee Name}},', [
        sec('opening', 'Opening', 'We are pleased to offer you the position of **{{Designation}}** in {{Department}}. Your proposed date of joining is {{Date of Joining}}.'),
        sec('role', 'Role and duties', 'You will report to {{Reporting Manager}} and your place of work will be {{Work Location}}.\n\n[[ROLES]]', true),
        sec('pay', 'Compensation', 'Your annual cost to company will be {{Annual CTC}}, as detailed below.\n\n[[SALARY_TABLE]]', true),
        sec('terms', 'Terms', '- This offer is subject to verification of your documents.\n- You will be on probation for {{Probation Period}}.\n- The notice period is {{Notice Period}}.', true),
        sec('documents', 'Documents for joining', 'Please bring the following on your date of joining:\n\n[[DOCUMENT_LIST]]', true),
        sec('closing', 'Closing', 'This offer is valid until {{Offer Valid Until}}. Please sign and return a copy of this letter to confirm your acceptance.\n\n[[SIGNATURE]]\n\n[[ACCEPTANCE_SLIP]]'),
      ], { showSignature: false });
    case 'APPOINTMENT_LETTER':
      return letter('Appointment Order', 'Dear {{Employee Name}},', [
        sec('opening', 'Appointment', 'You are hereby appointed as **{{Designation}}** in {{Department}} with effect from {{Date of Joining}}.'),
        sec('pay', 'Compensation', 'Your annual cost to company is {{Annual CTC}}.\n\n[[SALARY_TABLE]]', true),
        sec('terms', 'Terms', '- Probation is {{Probation Period}} unless confirmed earlier in writing.\n- The notice period is {{Notice Period}}.\n- You will report to {{Reporting Manager}} at {{Work Location}}.', true),
        sec('closing', 'Closing', 'All other terms are as per the company’s standing orders and HR policy.'),
      ]);
    case 'WARNING_LETTER':
      return letter('Warning Letter', 'Dear {{Employee Name}},', [
        sec('body', 'Warning', 'This is a warning regarding {{Misconduct}}.\n\nPeriod / dates: {{Particulars}}.\n\nYou are required to improve immediately. Any further occurrence may lead to disciplinary action, including termination.'),
      ]);
    case 'SHOW_CAUSE':
      return letter('Show Cause Notice', 'Dear {{Employee Name}},', [
        sec('body', 'Notice', 'You are required to explain {{Misconduct}}.\n\nParticulars: {{Particulars}}.\n\nSubmit your written explanation on or before {{Reply By}}, failing which action will be taken as deemed fit.'),
      ]);
    case 'SERVICE_LETTER':
      return letter('Service Certificate', '', [
        sec('body', 'Certificate', 'This is to certify that **{{Name with Title}}** (Emp ID {{Employee Code}}) was employed with {{Company Name}} as {{Designation}} in {{Department}} from {{Date of Joining}} to {{Last Working Day}}.\n\nDuring {{His / Her}} tenure, {{his / her}} conduct was found satisfactory to the best of our knowledge.\n\nWe wish {{Him / Her}} success in the future.'),
      ]);
    case 'BONAFIDE':
      return letter('Bonafide Certificate', '', [
        sec('body', 'Certificate', 'This is to certify that **{{Name with Title}}** (Emp ID {{Employee Code}}), {{Son / Daughter Of}} {{Father\'s Name}}, is a bona fide employee of {{Company Name}}, working as {{Designation}} in {{Department}} since {{Date of Joining}}.\n\nThis certificate is issued for the purpose of {{Purpose}}.'),
      ]);
    case 'COMPANY_RELIEVING':
      return letter('Relieving Letter', 'Dear {{Employee Name}},', [
        sec('body', 'Relieving', 'This is to confirm that you have been relieved from the services of {{Company Name}} as {{Designation}} at the close of business on {{Last Working Day}}.\n\nYour full and final settlement will be processed as per company policy.\n\nWe thank you for your contribution and wish you success.'),
      ]);
    case 'CONFIRMATION':
      return letter('Confirmation Letter', 'Dear {{Employee Name}},', [
        sec('body', 'Confirmation', 'We are pleased to confirm your services with {{Company Name}} with effect from {{Effective Date}}.\n\nYou continue as {{Designation}} in {{Department}}. All other terms and conditions of your appointment remain unchanged.\n\nWe look forward to your continued contribution.'),
      ]);
    case 'PROMOTION':
      return letter('Promotion Letter', 'Dear {{Employee Name}},', [
        sec('body', 'Promotion', 'We are pleased to inform you that you have been promoted to the position of **{{Designation}}** from {{Previous Designation}} with effect from {{Effective Date}}.\n\nYour revised annual compensation is {{Annual CTC}}.\n\nYour commitment and performance have earned this recognition. We are confident you will excel in your new role.'),
      ]);
    case 'DESIGNATION_CHANGE':
      return letter('Designation Change Letter', 'Dear {{Employee Name}},', [
        sec('body', 'Change', 'This is to inform you that your designation stands changed to **{{Designation}}** from {{Previous Designation}} with effect from {{Effective Date}}.\n\nAll other terms of your employment remain unchanged.'),
      ]);
    case 'INTERNAL_TRANSFER':
      return letter('Internal Job Transfer Letter', 'Dear {{Employee Name}},', [
        sec('body', 'Transfer', 'You are hereby transferred to {{Transfer Location}} from {{Previous Department}} with effect from {{Effective Date}}.\n\nYou will continue as {{Designation}} in {{Department}}. Please report to your new reporting manager on the effective date.'),
      ]);
    case 'INTERNSHIP_ACCEPTANCE':
      return letter('Internship Acceptance Letter', 'Dear {{Employee Name}},', [
        sec('body', 'Internship', 'We are pleased to offer you an internship with {{Company Name}} in {{Department}}.\n\nInternship period: {{Internship Period}}.\n\nThis internship does not constitute an offer of employment.'),
      ]);
    case 'INTERNSHIP_COMPLETION':
      return letter('Internship Completion Certificate', '', [
        sec('body', 'Certificate', 'This is to certify that **{{Name with Title}}** of {{College}} has successfully completed an internship with {{Company Name}} in {{Department}} during {{Internship Period}}.\n\nDuring the internship {{he / she}} demonstrated sincere effort and willingness to learn. We wish {{Him / Her}} success in the future.'),
      ]);
    case 'INCREMENT_LETTER':
      return letter('Increment Letter', 'Dear {{Employee Name}},', [
        sec('body', 'Revision', 'We are pleased to inform you that your salary has been revised with effect from {{Effective Date}}.\n\nYour previous compensation was {{Previous CTC}}; your revised annual compensation is {{Annual CTC}}, an increment of {{Increment %}}.\n\nAll other terms of your employment remain unchanged. We appreciate your contribution and look forward to your continued performance.'),
      ]);
    default:
      return { v: 1, kind: 'FORM', ...EMPTY_FORM_SETTINGS };
  }
}

/** A form template's settings without the content envelope. */
export function formSettingsOf(c: FormContent): FormSettings {
  return { title: c.title, note: c.note, footerNote: c.footerNote, labels: c.labels, hidden: c.hidden };
}
