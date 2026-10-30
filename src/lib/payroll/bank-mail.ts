/**
 * Send-to-bank mail — pure helpers (no database, safe to import from the
 * client too): the default draft, {{placeholder}} rendering, and recipient
 * list validation. The data-loading half lives in bank-mail-data.ts.
 */

export const MAX_RECIPIENTS = 10;
/** Column width of BankMailContact / BankMailDispatch to/cc lists. */
export const MAX_LIST_LENGTH = 500;
export const MAX_SUBJECT_LENGTH = 300;
export const MAX_BODY_LENGTH = 20000;
/** Bucket name for payable employees with no bank on file — never mailed. */
export const MISSING_BANK = 'Missing bank details';

/** Run statuses a bank mail may go out for — the figures are final. */
export const SENDABLE_RUN_STATUSES = ['APPROVED', 'LOCKED', 'POSTED'];

export const PLACEHOLDERS: { key: string; description: string }[] = [
  { key: 'company_name', description: 'Your company name' },
  { key: 'bank_name', description: 'The bank this mail is for' },
  { key: 'pay_period', description: 'Salary month, e.g. September 2026' },
  { key: 'run_id', description: 'Payroll run number' },
  { key: 'employee_count', description: 'Employees to be credited at this bank' },
  { key: 'total_net_amount', description: 'Total net salary for this bank, e.g. Rs. 12,45,380.00' },
  { key: 'sender_name', description: 'Name of the person sending the mail' },
  { key: 'signature', description: 'Sender name followed by the company name' },
];

export const DEFAULT_SUBJECT = 'Salary credit request - {{bank_name}} - {{pay_period}}';

export const DEFAULT_BODY = `Dear Sir/Madam,

Please find attached our salary credit request for {{pay_period}} (payroll run {{run_id}}).

Bank: {{bank_name}}
Employees to be credited: {{employee_count}}
Total net amount: {{total_net_amount}}

Kindly debit our company account and credit the net salaries to the respective employee accounts, and confirm once the credit is done.

Regards,
{{signature}}`;

export type MailValues = Record<string, string>;

const PLACEHOLDER_RE = /\{\{\s*([a-z_]+)\s*\}\}/gi;

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Placeholder keys used in a template that are not in the catalog — typos to warn about. */
export function unknownPlaceholders(template: string): string[] {
  const known = new Set(PLACEHOLDERS.map((p) => p.key));
  const bad = new Set<string>();
  for (const m of template.matchAll(PLACEHOLDER_RE)) {
    if (!known.has(m[1].toLowerCase())) bad.add(m[1]);
  }
  return [...bad];
}

/** Fill {{placeholders}} with plain-text values; unknown keys are left as written so a typo stays visible. */
export function renderText(template: string, values: MailValues): string {
  return template.replace(PLACEHOLDER_RE, (whole, key: string) => {
    const v = values[key.toLowerCase()];
    return v === undefined ? whole : v;
  });
}

/** Subject lines are single-line. */
export function renderSubject(template: string, values: MailValues): string {
  return renderText(template, values).replace(/\s*[\r\n]+\s*/g, ' ').trim();
}

/** Blank-line-separated blocks, each a list of lines. */
export function splitParagraphs(text: string): string[][] {
  return text
    .replace(/\r\n?/g, '\n')
    .trim()
    .split(/\n{2,}/)
    .map((block) => block.split('\n').map((l) => l.trimEnd()))
    .filter((lines) => lines.some((l) => l.trim()));
}

/** Plain text (already placeholder-filled) to safe HTML: blocks become paragraphs, single newlines <br>. */
export function textToHtml(text: string): string {
  return splitParagraphs(text)
    .map((lines) => `<p style="margin:0 0 12px">${lines.map(escapeHtml).join('<br>')}</p>`)
    .join('');
}

/** Fill the placeholders, then convert to HTML — values are escaped, never interpreted as markup. */
export function renderBodyHtml(template: string, values: MailValues): string {
  return textToHtml(renderText(template, values));
}

const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

export function isValidEmail(s: string): boolean {
  return s.length <= 254 && EMAIL_RE.test(s);
}

export type EmailListResult = { ok: true; emails: string[] } | { ok: false; error: string };

/** Parse "a@x.com, b@y.com" (comma, semicolon or newline separated); de-duplicated, max 10, each validated. */
export function parseEmailList(input: unknown, opts: { required?: boolean; label?: string } = {}): EmailListResult {
  const label = opts.label ?? 'Email';
  if (input === undefined || input === null || (typeof input === 'string' && !input.trim())) {
    return opts.required ? { ok: false, error: `${label} is required` } : { ok: true, emails: [] };
  }
  if (typeof input !== 'string') return { ok: false, error: `${label} must be a comma-separated list` };
  const seen = new Set<string>();
  const emails: string[] = [];
  const invalid: string[] = [];
  for (const raw of input.split(/[,;\n]+/)) {
    const e = raw.trim();
    if (!e) continue;
    if (!isValidEmail(e)) {
      invalid.push(e);
      continue;
    }
    const k = e.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      emails.push(e);
    }
  }
  if (invalid.length) return { ok: false, error: `${label}: invalid address ${invalid.slice(0, 3).join(', ')}` };
  if (emails.length > MAX_RECIPIENTS) return { ok: false, error: `${label}: at most ${MAX_RECIPIENTS} addresses` };
  if (opts.required && emails.length === 0) return { ok: false, error: `${label} is required` };
  if (emails.join(', ').length > MAX_LIST_LENGTH) return { ok: false, error: `${label}: list is too long` };
  return { ok: true, emails };
}

export const rupees = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function payPeriod(run: { month: number; year: number }): string {
  return `${MONTH_NAMES[run.month - 1] ?? run.month} ${run.year}`;
}

export type BankSummaryLine = { bank: string | null | undefined; net: number };
export type BankSummary = { bank: string; count: number; totalNet: number };

/** Per-bank employee count and net total from payable payslip lines, biggest bank first. */
export function summariseBanks(lines: BankSummaryLine[]): BankSummary[] {
  const map = new Map<string, BankSummary>();
  for (const l of lines) {
    const bank = l.bank?.trim() || MISSING_BANK;
    const g = map.get(bank) ?? { bank, count: 0, totalNet: 0 };
    g.count += 1;
    g.totalNet += l.net;
    map.set(bank, g);
  }
  return [...map.values()]
    .map((g) => ({ ...g, totalNet: Math.round(g.totalNet * 100) / 100 }))
    .sort((a, b) => b.totalNet - a.totalNet);
}

export function buildMailValues(p: {
  companyName: string;
  bankName: string;
  run: { id: number; month: number; year: number };
  count: number;
  totalNet: number;
  senderName: string;
}): MailValues {
  const sender = p.senderName.trim();
  return {
    company_name: p.companyName,
    bank_name: p.bankName,
    pay_period: payPeriod(p.run),
    run_id: String(p.run.id),
    employee_count: String(p.count),
    total_net_amount: `Rs. ${rupees(p.totalNet)}`,
    sender_name: sender,
    signature: [sender, p.companyName].filter(Boolean).join('\n'),
  };
}

/**
 * One key per real bank, however it was typed: "IDFC", "IDFC FIRST BANK" and
 * "Idfc First bank" are all "idfc". Case, punctuation and the filler words
 * bank / first / ltd / limited / pvt / private / the are ignored.
 */
export function bankKey(name: string): string {
  const t = name.trim();
  if (t === MISSING_BANK) return t;
  const words = t.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w && !['bank', 'first', 'ltd', 'limited', 'pvt', 'private', 'the'].includes(w));
  return words.join(' ') || t.toLowerCase();
}

/** The saved contact for a bank — spelling variants of the same bank match. */
export function findContact<T extends { bankName: string }>(contacts: T[], bank: string): T | undefined {
  const k = bankKey(bank);
  return contacts.find((c) => bankKey(c.bankName) === k);
}

const safeName = (s: string) => s.replace(/[^\w-]+/g, '_');

export function letterFileName(bank: string, run: { month: number; year: number }): string {
  return `salary_credit_${safeName(bank)}_${run.year}_${String(run.month).padStart(2, '0')}.pdf`;
}

export function bankFileAttachmentName(bank: string, run: { month: number; year: number }, ext = 'csv'): string {
  return `bank_file_${safeName(bank)}_${run.year}_${String(run.month).padStart(2, '0')}.${ext}`;
}
