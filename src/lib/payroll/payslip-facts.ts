/**
 * Payslip facts the masters keep no history of — the employee's bank account
 * and EL / CL balances — captured on each payroll line when the run is
 * approved and again when it is locked. A payslip reprinted months later then
 * shows what was true for that payroll, not today's bank account or balance.
 *
 * Never blocks approval or locking: a failure is logged and the payslip falls
 * back to the live values (as every run approved before 2026-11-16 does).
 *
 * The account number is encrypted (same key and cipher as the bank master)
 * under its own prefix, not the shared "enc:v1:" one: the Prisma client
 * decrypts "enc:v1:" values on every read, and several payroll-line APIs
 * return whole rows — this way they only ever carry ciphertext.
 */

import { prisma } from '@/lib/prisma';
import { decryptField, encryptField } from '@/lib/crypto';

export type LeaveBalanceFact = { label: string; days: number };

const ACCOUNT_PREFIX = 'pslip:v1:';

export function sealAccountNo(accountNo: string | null | undefined): string | null {
  if (!accountNo) return null;
  try {
    const c = encryptField(accountNo);
    return c ? ACCOUNT_PREFIX + c : null;
  } catch {
    return null; // no ENCRYPTION_KEY → keep no copy; the payslip reads the live number
  }
}

export function openAccountNo(sealed: string | null | undefined): string | null {
  if (!sealed?.startsWith(ACCOUNT_PREFIX)) return null;
  try {
    return decryptField(sealed.slice(ACCOUNT_PREFIX.length));
  } catch {
    return null;
  }
}

/** EL / CL closing balances for a year, labelled the way the payslip prints them. */
export async function payslipLeaveBalances(employeeIds: number[], year: number): Promise<Map<number, LeaveBalanceFact[]>> {
  const rows = await prisma.leaveBalance.findMany({
    where: {
      employeeId: { in: employeeIds },
      year,
      OR: [
        { leaveMaster: { code: { in: ['EL', 'CL'] } } },
        { leaveMaster: { name: { in: ['Earned Leave', 'Casual Leave'] } } },
      ],
    },
    include: { leaveMaster: { select: { code: true, name: true } } },
  });
  // Matched by name too (a company may code them LT-001 / LT-002) — the payslip prints CL / EL.
  const shortCode = (m: { code: string; name: string }) =>
    m.name === 'Casual Leave' ? 'CL' : m.name === 'Earned Leave' ? 'EL' : m.code.toUpperCase();
  const out = new Map<number, LeaveBalanceFact[]>();
  for (const b of rows) {
    out.set(b.employeeId, [...(out.get(b.employeeId) ?? []), { label: shortCode(b.leaveMaster), days: Number(b.closingBalance) }]);
  }
  return out;
}

export function parseLeaveBalanceFacts(json: string | null | undefined): LeaveBalanceFact[] | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as unknown;
    if (!Array.isArray(v)) return null;
    return v
      .filter((x): x is LeaveBalanceFact => !!x && typeof x === 'object' && 'label' in x)
      .map((x) => ({ label: String(x.label), days: Number(x.days) || 0 }));
  } catch {
    return null;
  }
}

type LineFacts = { bankAccountEnc: string | null; bankName: string | null; leaveBalanceJson: string | null; factsCapturedAt: Date | null };
type LiveFacts = { bankAccountNo: string | null; bankName: string | null; leaveBalances: LeaveBalanceFact[] };

/**
 * What a payslip prints for bank and leave: the values captured on the line
 * when they exist, else the live ones (runs approved before this change,
 * or a capture that failed).
 */
export function payslipFactsFor(line: LineFacts, live: LiveFacts): LiveFacts {
  if (!line.factsCapturedAt) return live;
  const account = openAccountNo(line.bankAccountEnc);
  const leave = parseLeaveBalanceFacts(line.leaveBalanceJson);
  return {
    // A missing captured account (no key at capture, or no bank on file then) → live, never a blank.
    bankAccountNo: account ?? live.bankAccountNo,
    bankName: account ? line.bankName : live.bankName,
    leaveBalances: leave ?? live.leaveBalances,
  };
}

/** Capture the facts on every line of a run. Returns the number of lines captured. */
export async function capturePayslipFacts(runId: number): Promise<number> {
  try {
    const run = await prisma.payrollRun.findUnique({ where: { id: runId }, select: { year: true } });
    if (!run) return 0;
    const lines = await prisma.payrollLine.findMany({ where: { payrollRunId: runId }, select: { id: true, employeeId: true } });
    if (!lines.length) return 0;
    const ids = lines.map((l) => l.employeeId);
    const [banks, leave] = await Promise.all([
      prisma.employeeBankDetail.findMany({ where: { employeeId: { in: ids } }, select: { employeeId: true, accountNumber: true, bankName: true } }),
      payslipLeaveBalances(ids, run.year),
    ]);
    const bankBy = new Map(banks.map((b) => [b.employeeId, b]));
    const now = new Date();
    for (const l of lines) {
      const bank = bankBy.get(l.employeeId);
      await prisma.payrollLine.update({
        where: { id: l.id },
        data: {
          bankAccountEnc: sealAccountNo(bank?.accountNumber),
          bankName: bank?.bankName?.slice(0, 100) ?? null,
          leaveBalanceJson: JSON.stringify(leave.get(l.employeeId) ?? []).slice(0, 500),
          factsCapturedAt: now,
        },
      });
    }
    return lines.length;
  } catch (err) {
    console.error('[payroll] capturing payslip facts failed for run', runId, err);
    return 0;
  }
}
