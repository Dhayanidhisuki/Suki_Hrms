/**
 * Send-to-bank mail — server-side data loading shared by the bank-letters
 * report route, the bank-file route and the bank-mail APIs, so the letter and
 * file a bank receives by mail are byte-for-byte what the download buttons
 * produce.
 */

import { prisma } from '@/lib/prisma';
import { loadCompanyProfile } from '@/lib/company-profile';
import { generateBankLetterPdf } from '@/lib/payroll/bank-letter-pdf';
import { MISSING_BANK, MONTH_NAMES, bankKey, buildMailValues, rupees, type MailValues } from '@/lib/payroll/bank-mail';

export const PAYABLE = ['OK', 'PROCESSED', 'PAID'];

export type BankRow = {
  id: number;
  bank: string;
  count: number;
  totalNet: number;
  employees: Array<{ code: string; name: string; account: string | null; ifsc: string | null; net: number }>;
};

/** Payable lines of a run grouped by the employee's bank, biggest total first. */
export async function loadRunBankRows(runId: number): Promise<{ rows: BankRow[]; branches: Map<string, string> }> {
  const lines = await prisma.payrollLine.findMany({
    where: { payrollRunId: runId, status: { in: PAYABLE }, netSalary: { gt: 0 } },
    include: {
      employee: {
        select: {
          employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
          bankDetail: { select: { bankName: true, accountNumber: true, ifscCode: true, branchName: true } },
        },
      },
    },
    orderBy: { employeeId: 'asc' },
  });

  const branches = new Map<string, string>();
  // Spelling variants of one bank ("IDFC", "IDFC FIRST BANK"…) are one group, shown under the most common spelling.
  const banks = new Map<string, { count: number; totalNet: number; employees: BankRow['employees']; spellings: Map<string, number> }>();
  for (const l of lines) {
    const raw = l.employee.bankDetail?.bankName?.trim() || MISSING_BANK;
    const bank = bankKey(raw);
    const g = banks.get(bank) ?? { count: 0, totalNet: 0, employees: [], spellings: new Map<string, number>() };
    g.spellings.set(raw, (g.spellings.get(raw) ?? 0) + 1);
    g.count += 1;
    if (!branches.get(bank) && l.employee.bankDetail?.branchName) branches.set(bank, l.employee.bankDetail.branchName);
    g.totalNet += Number(l.netSalary);
    g.employees.push({
      code: l.employee.oldEmployeeCode ?? l.employee.employeeCode,
      name: `${l.employee.firstName} ${l.employee.lastName}`.trim(),
      account: l.employee.bankDetail?.accountNumber ?? null,
      ifsc: l.employee.bankDetail?.ifscCode ?? null,
      net: Number(l.netSalary),
    });
    banks.set(bank, g);
  }

  const rows = [...banks.entries()].sort((a, b) => b[1].totalNet - a[1].totalNet).map(([key, g], i) => {
    const name = [...g.spellings.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0][0];
    // branches were collected under the key; expose them under the display name too
    if (branches.has(key)) branches.set(name, branches.get(key)!);
    return { g, name, i };
  }).map(({ g, name, i }) => ({
    id: i,
    bank: name,
    count: g.count,
    totalNet: Math.round(g.totalNet * 100) / 100,
    employees: g.employees.sort((a, b) => a.code.localeCompare(b.code)),
  }));
  return { rows, branches };
}

/** One bank's salary credit request letter (the company's uploaded template when there is one). */
export async function buildBankLetter(
  companyId: number,
  run: { year: number; month: number },
  row: BankRow,
  branch: string | null
): Promise<Uint8Array> {
  const profile = await loadCompanyProfile(companyId);
  return generateBankLetterPdf({
    companyId,
    companyName: profile?.name ?? '',
    companyAddress: profile?.address ?? null,
    companyPhone: profile?.phone ?? null,
    companyEmail: profile?.email ?? null,
    bankName: row.bank,
    bankBranch: branch,
    date: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' }),
    month: `${MONTH_NAMES[run.month - 1]} ${run.year}`,
    totalAmount: `Rs. ${rupees(row.totalNet)}`,
    employees: row.employees.map((e) => ({ code: e.code, name: e.name, accountNo: e.account ?? '-', ifsc: e.ifsc, net: rupees(e.net) })),
  });
}

/** Name to sign the mail with — the user's employee record, else their login email. */
export async function loadSenderName(companyId: number, userId: number): Promise<string> {
  if (!userId) return '';
  const emp = await prisma.employee.findFirst({
    where: { userId, companyId, deletedAt: null },
    select: { firstName: true, lastName: true },
  });
  if (emp) return `${emp.firstName} ${emp.lastName}`.trim();
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  return user?.email ?? '';
}

export type PreparedBankMail =
  | { ok: false; status: number; error: string }
  | {
      ok: true;
      run: { id: number; year: number; month: number; status: string };
      row: BankRow;
      branch: string | null;
      companyName: string;
      senderName: string;
      values: MailValues;
    };

/** Run + one bank's figures + the placeholder values for its mail, company-scoped. */
export async function prepareBankMail(companyId: number, runId: number, bank: string, userId: number): Promise<PreparedBankMail> {
  const run = await prisma.payrollRun.findFirst({ where: { id: runId, companyId }, select: { id: true, year: true, month: true, status: true } });
  if (!run) return { ok: false, status: 404, error: 'Payroll run not found' };
  const { rows, branches } = await loadRunBankRows(runId);
  const k = bank.trim().toLowerCase();
  const row = rows.find((r) => r.bank.toLowerCase() === k);
  if (!row) return { ok: false, status: 404, error: `No payable employees are paid through ${bank} in this run` };
  if (row.bank === MISSING_BANK) return { ok: false, status: 400, error: 'Employees without bank details cannot be mailed - fix their bank details first' };
  const [profile, senderName] = await Promise.all([loadCompanyProfile(companyId), loadSenderName(companyId, userId)]);
  const companyName = profile?.name ?? '';
  return {
    ok: true,
    run,
    row,
    branch: branches.get(row.bank) ?? null,
    companyName,
    senderName,
    values: buildMailValues({ companyName, bankName: row.bank, run, count: row.count, totalNet: row.totalNet, senderName }),
  };
}

interface ColumnDef {
  field: string;
  label?: string;
  width?: number;
  pad?: 'left' | 'right';
  /** Constant value for every row (e.g. Client_Code, Product_Code) — takes precedence over field lookup. */
  value?: string;
}

export type BankFileResult =
  | { ok: false; status: number; error: string }
  | {
      ok: true;
      content: string;
      template: NonNullable<Awaited<ReturnType<typeof prisma.bankFileTemplate.findFirst>>>;
      withBank: number;
      missingBank: { employeeCode: string; name: string }[];
      totalAmount: number;
    };

/**
 * The bank transfer file of a run from a BankFileTemplate (the given one, else
 * the first active). `onlyBank` restricts it to employees banking with that
 * bank — used by the mail, where each bank gets only its own employees.
 */
export async function buildBankFile(
  companyId: number,
  run: { id: number; year: number; month: number },
  opts: { templateId?: number | null; onlyBank?: string } = {}
): Promise<BankFileResult> {
  const template = opts.templateId
    ? await prisma.bankFileTemplate.findFirst({ where: { id: opts.templateId, companyId } })
    : await prisma.bankFileTemplate.findFirst({ where: { companyId, isActive: true } });
  if (!template) {
    return { ok: false, status: 400, error: 'No bank file template configured. Create one under Masters > Bank File Templates.' };
  }

  const lines = await prisma.payrollLine.findMany({
    where: { payrollRunId: run.id, status: { in: PAYABLE } },
    include: {
      employee: {
        select: {
          id: true,
          employeeCode: true,
          oldEmployeeCode: true,
          firstName: true,
          lastName: true,
          bankDetail: true,
        },
      },
    },
    orderBy: { employeeId: 'asc' },
  });

  let eligible = lines.filter((l) => Number(l.netSalary) > 0);
  if (opts.onlyBank) {
    const k = bankKey(opts.onlyBank);
    eligible = eligible.filter((l) => bankKey(l.employee.bankDetail?.bankName?.trim() || '') === k);
  }
  const missingBank = eligible.filter((l) => !l.employee.bankDetail?.accountNumber);
  const withBank = eligible.filter((l) => l.employee.bankDetail?.accountNumber);

  let columns: ColumnDef[] = [];
  try {
    columns = JSON.parse(template.columnMapping);
  } catch {
    return { ok: false, status: 500, error: 'Invalid column mapping JSON in template' };
  }

  const rows: string[] = [];
  if (template.headerRow) {
    rows.push(columns.map((c) => c.label ?? c.field).join(template.delimiter));
  }

  for (const line of withBank) {
    const emp = line.employee;
    const bank = emp.bankDetail!;
    const fieldValues: Record<string, string> = {
      employeeCode: emp.oldEmployeeCode?.trim() || emp.employeeCode,
      employeeName: `${emp.firstName} ${emp.lastName}`.trim(),
      bankName: bank.bankName ?? '',
      accountNumber: bank.accountNumber ?? '',
      ifscCode: bank.ifscCode ?? '',
      branchName: bank.branchName ?? '',
      netSalary: Number(line.netSalary).toFixed(2),
      grossEarnings: Number(line.grossEarnings).toFixed(2),
      month: String(run.month),
      year: String(run.year),
      payrollRunId: String(run.id),
    };
    const row = columns.map((c) => {
      const val = c.value !== undefined ? c.value : fieldValues[c.field] ?? '';
      if (c.width && template.fileFormat === 'FIXED_WIDTH') {
        const padChar = ' ';
        return c.pad === 'left' ? val.padStart(c.width, padChar) : val.padEnd(c.width, padChar);
      }
      return val;
    });
    rows.push(row.join(template.delimiter));
  }

  const totalAmount = withBank.reduce((sum, l) => sum + Number(l.netSalary), 0);
  if (template.footerRow && template.footerTemplate) {
    rows.push(template.footerTemplate.replace('{count}', String(withBank.length)).replace('{total}', totalAmount.toFixed(2)));
  }

  return {
    ok: true,
    content: rows.join('\n'),
    template,
    withBank: withBank.length,
    missingBank: missingBank.map((l) => ({
      employeeCode: l.employee.oldEmployeeCode?.trim() || l.employee.employeeCode,
      name: `${l.employee.firstName} ${l.employee.lastName}`.trim(),
    })),
    totalAmount,
  };
}

/**
 * The bank file as an email attachment, in the template's own format: a real
 * .xlsx workbook for XLSX templates (amounts as numbers, everything else as
 * text so account numbers keep their leading zeros), otherwise the text file.
 */
export async function encodeBankFileAttachment(
  file: Extract<BankFileResult, { ok: true }>,
): Promise<{ content: Buffer; contentType: string; ext: string }> {
  const format = (file.template.fileFormat || 'CSV').toUpperCase();
  if (format !== 'XLSX') {
    return {
      content: Buffer.from(file.content, 'utf-8'),
      contentType: format === 'CSV' ? 'text/csv; charset=utf-8' : 'text/plain; charset=utf-8',
      ext: format === 'TXT' || format === 'FIXED_WIDTH' ? 'txt' : 'csv',
    };
  }
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Salary credit');
  const delimiter = file.template.delimiter || ',';
  for (const line of file.content.split('\n')) {
    ws.addRow(line.split(delimiter).map((cell) => (/^\d+\.\d{2}$/.test(cell) ? Number(cell) : cell)));
  }
  const buf = await wb.xlsx.writeBuffer();
  return {
    content: Buffer.from(buf),
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ext: 'xlsx',
  };
}

/** File extension the bank file will have, for showing the attachment name before sending. */
export async function bankFileExtension(companyId: number): Promise<string> {
  const t = await prisma.bankFileTemplate.findFirst({ where: { companyId, isActive: true }, select: { fileFormat: true } });
  const f = (t?.fileFormat || 'CSV').toUpperCase();
  return f === 'XLSX' ? 'xlsx' : f === 'TXT' || f === 'FIXED_WIDTH' ? 'txt' : 'csv';
}
