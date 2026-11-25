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
import { empId } from '@/lib/employeeId';
import { bankFileExt, bankFooter, bankLine, bankRow, parseBankColumns } from '@/lib/payroll/bankFileFormat';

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
      code: empId(l.employee),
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

export type BankFileResult =
  | { ok: false; status: number; error: string }
  | {
      ok: true;
      /** The text file; XLSX templates are written from `table`. */
      content: string;
      /** Header (when the template has one), rows and footer, cell by cell. */
      table: string[][];
      template: NonNullable<Awaited<ReturnType<typeof prisma.bankFileTemplate.findFirst>>>;
      withBank: number;
      missingBank: { employeeCode: string; name: string }[];
      totalAmount: number;
    };

/**
 * The bank transfer file of a run from a BankFileTemplate (the given one, else
 * the first active). `onlyBank` keeps the employees of one bank (the mail sends
 * each bank its own), `exceptBank` everyone else's — spellings of one bank match.
 */
export async function buildBankFile(
  companyId: number,
  run: { id: number; year: number; month: number },
  opts: { templateId?: number | null; onlyBank?: string; exceptBank?: string; paymentDate?: string } = {}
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
  if (opts.onlyBank || opts.exceptBank) {
    const k = bankKey(opts.onlyBank || opts.exceptBank || '');
    // No bank on record is nobody's bank: kept, so the caller can report them as missing.
    eligible = eligible.filter((l) => {
      const own = l.employee.bankDetail?.bankName?.trim();
      if (!own) return !opts.onlyBank;
      return (bankKey(own) === k) === Boolean(opts.onlyBank);
    });
  }
  const missingBank = eligible.filter((l) => !l.employee.bankDetail?.accountNumber);
  const withBank = eligible.filter((l) => l.employee.bankDetail?.accountNumber);

  const parsed = parseBankColumns(template.columnMapping);
  if ('error' in parsed) return { ok: false, status: 400, error: `${template.name}: ${parsed.error}. Fix it under Masters > Bank File Templates.` };
  const { columns } = parsed;

  const table: string[][] = [];
  if (template.headerRow) table.push(columns.map((c) => c.label ?? c.field));

  for (const [i, line] of withBank.entries()) {
    const emp = line.employee;
    const bank = emp.bankDetail!;
    const fieldValues: Record<string, string> = {
      employeeCode: empId(emp),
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
      paymentDate: opts.paymentDate ?? '',
      serialNo: String(i + 1),
    };
    table.push(bankRow(columns, fieldValues));
  }

  const totalAmount = withBank.reduce((sum, l) => sum + Number(l.netSalary), 0);
  const format = (template.fileFormat || 'CSV').toUpperCase();
  const lines_ = table.map((cells) => bankLine(cells, columns, format, template.delimiter || ','));
  if (template.footerRow && template.footerTemplate) {
    const footer = bankFooter(template.footerTemplate, withBank.length, totalAmount);
    lines_.push(footer);
    table.push(footer.split(template.delimiter || ','));
  }

  return {
    ok: true,
    content: lines_.join('\n'),
    table,
    template,
    withBank: withBank.length,
    missingBank: missingBank.map((l) => ({
      employeeCode: empId(l.employee),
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
      ext: bankFileExt(format),
    };
  }
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Salary credit');
  for (const [i, cells] of file.table.entries()) {
    const row = ws.addRow(cells.map((cell) => (/^\d+\.\d{2}$/.test(cell) ? Number(cell) : cell)));
    if (i === 0 && file.template.headerRow) row.font = { bold: true };
  }
  for (let c = 0; c < Math.max(...file.table.map((x) => x.length), 0); c++) {
    ws.getColumn(c + 1).width = Math.min(45, Math.max(10, ...file.table.map((x) => (x[c] ?? '').length + 2)));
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
  return bankFileExt((t?.fileFormat || 'CSV').toUpperCase());
}
