/**
 * Salary Processing → Reports → Circulate (2026-11-18). Server only.
 *
 *   processIntoBatch   HR: Pending employees → Batch N, In Progress, sent to Reports
 *   setPayStatus       finance (Reports) or HR (Salary Processing): per employee
 *                      In Progress / Payment Hold / Credited — one column, so the
 *                      two pages always agree
 *   circulate          HR: Credited employees → payslip opens in ESS, an
 *                      announcement on their portal, payslip PDF by mail when
 *                      the company's mail is set up
 *
 * Statuses: src/lib/payroll/payStage.ts.
 */

import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/platform/audit/service';
import { publishAnnouncement } from '@/lib/platform/announcement/publish';
import { getPayslipData } from '@/lib/payslipReport';
import { generatePayslipPdf } from '@/lib/payslipPdf';
import { brandedMail } from '@/lib/email/branding';
import { isMailConfigured } from '@/lib/email/mailConfig';
import { sendEmail } from '@/lib/email/sendEmail';
import type { PayStatus } from './payStage';

export const PAYABLE_RUN_STATUSES = ['APPROVED', 'LOCKED', 'POSTED'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const periodOf = (run: { year: number; month: number }) => `${MONTHS[run.month - 1]} ${run.year}`;

export type FlowResult<T> = ({ ok: true } & T) | { ok: false; error: string; status: number };

type RunRow = { id: number; companyId: number; year: number; month: number; status: string };

async function loadRun(companyId: number, runId: number): Promise<RunRow | null> {
  return prisma.payrollRun.findFirst({
    where: { id: runId, companyId },
    select: { id: true, companyId: true, year: true, month: true, status: true },
  });
}

// ── Process ─────────────────────────────────────────────────────────────────

export async function processIntoBatch(
  companyId: number,
  runId: number,
  lineIds: number[],
  userId: number | null,
): Promise<FlowResult<{ batchNo: number; processed: number; skipped: number; message: string }>> {
  const run = await loadRun(companyId, runId);
  if (!run) return { ok: false, error: 'Payroll run not found', status: 404 };
  if (!PAYABLE_RUN_STATUSES.includes(run.status)) {
    return { ok: false, error: `This run is ${run.status}. Run Auto Payroll (or Approve) before processing employees.`, status: 409 };
  }

  const lines = await prisma.payrollLine.findMany({
    where: { id: { in: lineIds }, payrollRunId: runId },
    select: { id: true, status: true },
  });
  if (lines.length !== new Set(lineIds).size) return { ok: false, error: 'Some lines do not belong to this run', status: 400 };
  const pending = lines.filter((l) => l.status === 'OK').map((l) => l.id);
  const skipped = lines.length - pending.length;
  if (pending.length === 0) {
    return { ok: false, error: 'None of the selected employees is Pending. Held employees must be released first; processed ones are already in a batch.', status: 409 };
  }

  // Batch number + line update in one transaction; the unique (run, batchNo)
  // key stops two clicks from making the same batch twice.
  const result = await prisma.$transaction(async (tx) => {
    const last = await tx.payrollBatch.findFirst({ where: { payrollRunId: runId }, orderBy: { batchNo: 'desc' }, select: { batchNo: true } });
    const batch = await tx.payrollBatch.create({
      data: { companyId, payrollRunId: runId, batchNo: (last?.batchNo ?? 0) + 1, createdByUserId: userId },
    });
    const res = await tx.payrollLine.updateMany({
      where: { id: { in: pending }, payrollRunId: runId, status: 'OK' },
      data: { status: 'PROCESSED', batchId: batch.id, payStatus: 'IN_PROGRESS', payHoldReason: null, holdReason: null, holdByUserId: null },
    });
    return { batch, count: res.count };
  });

  await audit({
    companyId,
    entityType: 'PayrollRun',
    entityId: runId,
    entityRef: `${run.year}-${String(run.month).padStart(2, '0')}`,
    action: 'PROCESS_BATCH',
    actor: { userId, source: 'user' },
    after: { batchNo: result.batch.batchNo, lines: result.count },
    remark: `Batch ${result.batch.batchNo}: ${result.count} employee(s) processed and sent to Reports`,
  });

  return {
    ok: true,
    batchNo: result.batch.batchNo,
    processed: result.count,
    skipped,
    message: `Batch ${result.batch.batchNo}: ${result.count} employee(s) processed and sent to Reports — In Progress until the salary is credited.${skipped ? ` ${skipped} not Pending, left out.` : ''}`,
  };
}

// ── Credit status ───────────────────────────────────────────────────────────

export async function setPayStatus(
  companyId: number,
  runId: number,
  input: { lineIds: number[]; payStatus: PayStatus; reason?: string; paymentDate?: string; reference?: string; from: 'reports' | 'salary-processing' },
  userId: number | null,
): Promise<FlowResult<{ updated: number; skipped: number; message: string }>> {
  const run = await loadRun(companyId, runId);
  if (!run) return { ok: false, error: 'Payroll run not found', status: 404 };
  if (input.payStatus === 'HOLD' && !input.reason?.trim()) return { ok: false, error: 'Give a reason for the hold', status: 400 };

  const lines = await prisma.payrollLine.findMany({
    where: { id: { in: input.lineIds }, payrollRunId: runId },
    select: { id: true, status: true, payStatus: true, circulatedAt: true },
  });
  if (lines.length !== new Set(input.lineIds).size) return { ok: false, error: 'Some lines do not belong to this run', status: 400 };

  // Only employees HR has processed into a batch; a circulated payslip is final.
  const eligible = lines.filter((l) => l.status === 'PROCESSED' && l.payStatus !== null && !l.circulatedAt && l.payStatus !== input.payStatus);
  const skipped = lines.length - eligible.length;
  if (eligible.length === 0) {
    const notProcessed = lines.filter((l) => l.status !== 'PROCESSED').length;
    return {
      ok: false,
      status: 409,
      error: notProcessed
        ? `${notProcessed} of the selected employees are not processed yet — HR processes them in Salary Processing first.`
        : 'Nothing to change: the selected employees already have this status, or their payslip is already circulated.',
    };
  }

  const ids = eligible.map((l) => l.id);
  const credited = input.payStatus === 'CREDITED';
  const paidOn = credited && input.paymentDate ? new Date(`${input.paymentDate}T00:00:00Z`) : new Date();
  const res = await prisma.payrollLine.updateMany({
    where: { id: { in: ids }, payrollRunId: runId, status: 'PROCESSED', circulatedAt: null },
    data: {
      payStatus: input.payStatus,
      payHoldReason: input.payStatus === 'HOLD' ? input.reason!.trim().slice(0, 500) : null,
      creditedAt: credited ? paidOn : null,
      creditedByUserId: credited ? userId : null,
      paymentRef: credited ? input.reference?.trim().slice(0, 100) || null : null,
    },
  });

  const label = { IN_PROGRESS: 'In Progress', HOLD: 'Payment Hold', CREDITED: 'Credited' }[input.payStatus];
  await audit({
    companyId,
    entityType: 'PayrollRun',
    entityId: runId,
    entityRef: `${run.year}-${String(run.month).padStart(2, '0')}`,
    action: 'PAY_STATUS',
    actor: { userId, source: 'user' },
    after: { payStatus: input.payStatus, lines: res.count, from: input.from, paymentDate: input.paymentDate ?? null, reference: input.reference || null, reason: input.reason || null },
    remark: `${res.count} employee(s) set to ${label} from ${input.from === 'reports' ? 'Reports' : 'Salary Processing'}`,
  });

  return {
    ok: true,
    updated: res.count,
    skipped,
    message: `${res.count} employee(s) set to ${label}.${skipped ? ` ${skipped} skipped (not processed, already ${label}, or already circulated).` : ''}`,
  };
}

// ── Move back to Pending ────────────────────────────────────────────────────

/**
 * HR (Salary Processing): take employees out of their batch and back to
 * Pending, e.g. when their attendance turns out wrong after the push. Only In
 * Progress or Payment Hold employees whose payslip is not circulated — a
 * Credited salary is paid. A batch left with no employees is removed, so it
 * disappears from Reports too. The reason goes to the audit log.
 */
export async function moveBackToPending(
  companyId: number,
  runId: number,
  lineIds: number[],
  reason: string,
  userId: number | null,
): Promise<FlowResult<{ moved: number; skipped: number; removedBatches: number[]; message: string }>> {
  const run = await loadRun(companyId, runId);
  if (!run) return { ok: false, error: 'Payroll run not found', status: 404 };
  if (run.status !== 'APPROVED') {
    return { ok: false, error: `This run is ${run.status} — employees can be moved back to Pending only while the run is Approved.`, status: 409 };
  }
  if (!reason.trim()) return { ok: false, error: 'Give a reason for moving back to Pending', status: 400 };

  const lines = await prisma.payrollLine.findMany({
    where: { id: { in: lineIds }, payrollRunId: runId },
    select: { id: true, status: true, payStatus: true, circulatedAt: true, batchId: true, employee: { select: { employeeCode: true } } },
  });
  if (lines.length !== new Set(lineIds).size) return { ok: false, error: 'Some lines do not belong to this run', status: 400 };

  const eligible = lines.filter((l) => l.status === 'PROCESSED' && (l.payStatus === 'IN_PROGRESS' || l.payStatus === 'HOLD') && !l.circulatedAt);
  const skipped = lines.length - eligible.length;
  if (eligible.length === 0) {
    return { ok: false, error: 'Only In Progress or Payment Hold employees can be moved back to Pending. Credited salaries are already paid.', status: 409 };
  }

  const ids = eligible.map((l) => l.id);
  const batchIds = [...new Set(eligible.map((l) => l.batchId).filter((b): b is number => b !== null))];

  const result = await prisma.$transaction(async (tx) => {
    const res = await tx.payrollLine.updateMany({
      where: { id: { in: ids }, payrollRunId: runId, status: 'PROCESSED', payStatus: { in: ['IN_PROGRESS', 'HOLD'] }, circulatedAt: null },
      data: { status: 'OK', batchId: null, payStatus: null, payHoldReason: null, creditedAt: null, creditedByUserId: null, paymentRef: null },
    });
    // Batches the move emptied.
    const empty = await tx.payrollBatch.findMany({
      where: { id: { in: batchIds }, payrollRunId: runId, lines: { none: {} } },
      select: { id: true, batchNo: true },
    });
    if (empty.length) await tx.payrollBatch.deleteMany({ where: { id: { in: empty.map((b) => b.id) } } });
    return { count: res.count, removed: empty.map((b) => b.batchNo).sort((a, b) => a - b) };
  });

  await audit({
    companyId,
    entityType: 'PayrollRun',
    entityId: runId,
    entityRef: `${run.year}-${String(run.month).padStart(2, '0')}`,
    action: 'MOVE_TO_PENDING',
    actor: { userId, source: 'user' },
    after: { lines: result.count, employees: eligible.map((l) => l.employee.employeeCode), removedBatches: result.removed, reason: reason.trim() },
    remark: `${result.count} employee(s) moved back from their batch to Pending: ${reason.trim().slice(0, 200)}`,
  });

  const removedNote = result.removed.length ? ` Batch ${result.removed.join(', ')} had no one left and was removed.` : '';
  return {
    ok: true,
    moved: result.count,
    skipped,
    removedBatches: result.removed,
    message: `${result.count} employee(s) moved back to Pending.${removedNote}${skipped ? ` ${skipped} skipped (Credited, circulated or not in a batch).` : ''} To correct attendance, put them On Hold and reopen the month.`,
  };
}

// ── Circulate ───────────────────────────────────────────────────────────────

/** Announcement audience values are one NVARCHAR(2000) column: split long lists. */
function chunkCodes(codes: string[], max = 1900): string[][] {
  const out: string[][] = [];
  let cur: string[] = [];
  let len = 0;
  for (const c of codes) {
    if (cur.length && len + c.length + 1 > max) {
      out.push(cur);
      cur = [];
      len = 0;
    }
    cur.push(c);
    len += c.length + 1;
  }
  if (cur.length) out.push(cur);
  return out;
}

export async function circulate(
  companyId: number,
  runId: number,
  lineIds: number[] | null,
  userId: number | null,
): Promise<FlowResult<{ circulated: number; announced: number; mailLineIds: number[]; mailConfigured: boolean; message: string }>> {
  const run = await loadRun(companyId, runId);
  if (!run) return { ok: false, error: 'Payroll run not found', status: 404 };

  const lines = await prisma.payrollLine.findMany({
    where: {
      payrollRunId: runId,
      status: 'PROCESSED',
      payStatus: 'CREDITED',
      circulatedAt: null,
      ...(lineIds ? { id: { in: lineIds } } : {}),
    },
    select: { id: true, employee: { select: { employeeCode: true } } },
  });
  if (lines.length === 0) {
    return { ok: false, error: 'Only Credited employees can be circulated, and none of the selected ones is Credited and not yet circulated.', status: 409 };
  }

  const ids = lines.map((l) => l.id);
  await prisma.payrollLine.updateMany({
    where: { id: { in: ids }, payrollRunId: runId, payStatus: 'CREDITED', circulatedAt: null },
    data: { circulatedAt: new Date(), circulatedByUserId: userId },
  });

  // Portal announcement, addressed to exactly these employees.
  const period = periodOf(run);
  let announced = 0;
  for (const codes of chunkCodes(lines.map((l) => l.employee.employeeCode))) {
    try {
      const a = await prisma.announcement.create({
        data: {
          companyId,
          title: `Salary credited — ${period}`,
          body: `Your salary for ${period} has been credited to your bank account. Your payslip is now available under Payslips.`,
          category: 'GENERAL',
          priority: 'NORMAL',
          status: 'DRAFT',
          audienceScopeType: 'EMPLOYEE',
          audienceScopeValues: codes.join(','),
          createdByUserId: userId,
        },
      });
      const pub = await publishAnnouncement(a.id, companyId, userId);
      if (pub.ok) announced += codes.length;
    } catch (err) {
      // The payslips are released either way; only the portal notice failed.
      console.error('[payroll circulate] announcement failed:', err);
    }
  }

  const mailConfigured = await isMailConfigured();

  await audit({
    companyId,
    entityType: 'PayrollRun',
    entityId: runId,
    entityRef: `${run.year}-${String(run.month).padStart(2, '0')}`,
    action: 'CIRCULATE',
    actor: { userId, source: 'user' },
    after: { lines: ids.length, announced, mail: mailConfigured },
    remark: `Payslips circulated to ${ids.length} employee(s)${mailConfigured ? ', payslip mail queued' : ' (mail not set up)'}`,
  });

  return {
    ok: true,
    circulated: ids.length,
    announced,
    mailLineIds: mailConfigured ? ids : [],
    mailConfigured,
    message: `Circulated to ${ids.length} employee(s): payslip released in ESS with an announcement.${mailConfigured ? ' Payslip mails are being sent now.' : ' Mail is not set up for this company, so no mail was sent.'}`,
  };
}

/**
 * Mails each circulated employee their payslip PDF (office mail, else personal).
 * Runs after the response; records payslipMailedAt / payslipMailError per line.
 */
export async function mailPayslips(companyId: number, runId: number, lineIds: number[]): Promise<void> {
  const run = await loadRun(companyId, runId);
  if (!run || lineIds.length === 0) return;
  const period = periodOf(run);
  const lines = await prisma.payrollLine.findMany({
    where: { id: { in: lineIds }, payrollRunId: runId },
    select: {
      id: true,
      employeeId: true,
      employee: { select: { firstName: true, lastName: true, employeeCode: true, officeEmail: true, personalDetails: { select: { personalEmail: true } } } },
    },
  });

  for (const l of lines) {
    const to = l.employee.officeEmail?.trim() || l.employee.personalDetails?.personalEmail?.trim() || '';
    let error: string | null = null;
    try {
      if (!to) throw new Error('No office or personal email on the employee');
      const data = await getPayslipData(companyId, run.year, run.month, l.employeeId);
      if (!data) throw new Error('Payslip data not found');
      const pdf = await generatePayslipPdf(data);
      const name = [l.employee.firstName, l.employee.lastName].filter((p) => p?.trim()).join(' ');
      const mail = await brandedMail(companyId, {
        heading: `Payslip — ${period}`,
        body: `Dear ${name},\n\nYour salary for ${period} has been credited. Your payslip is attached and is also available in the employee portal under Payslips.\n\nRegards,\nHR`,
      });
      const sent = await sendEmail({
        to,
        subject: `Payslip for ${period}`,
        text: mail.text,
        html: mail.html,
        replyTo: mail.replyTo,
        attachments: [
          ...mail.attachments,
          { filename: `payslip-${data.employeeCode}-${run.year}-${String(run.month).padStart(2, '0')}.pdf`, content: Buffer.from(pdf), contentType: 'application/pdf' },
        ],
      });
      if (!sent.ok) error = sent.error;
    } catch (err) {
      error = err instanceof Error ? err.message : 'Unknown error';
    }
    await prisma.payrollLine
      .update({
        where: { id: l.id },
        data: error ? { payslipMailError: error.slice(0, 500) } : { payslipMailedAt: new Date(), payslipMailError: null },
      })
      .catch((e) => console.error('[payroll circulate] could not record mail result:', e));
  }
}
