/**
 * POST /api/workforce/comp-off-request/[id]/revoke  { reason }
 *   — Admin only (src/lib/approvalRevoke.ts): withdraws an APPROVED comp-off
 *     request.
 *
 * What the last approver's approve wrote, and how it is undone:
 *   CompOffRequest.status 'approved' → 'revoked' (final); rejectionReason →
 *     "Revoked by Admin: <reason>". approvedByUserId / approvedAt stay; the
 *     revoke itself is in the AuditLog.
 *   The credited days (CompOffTransaction CREDIT, sourceType
 *     COMP_OFF_REQUEST, sourceId = the request) are taken back with a
 *     reversing DEBIT row and CompOffBalance moved back (src/lib/otRevoke.ts).
 *     The approve route never touched the COMPOFF LeaveBalance, so neither
 *     does this. Refused (409) when those days are already used — the
 *     message names the comp-off leave / cash request to cancel first.
 *   Approver edits (ApprovalEdit, creditDays) are the trail and stay.
 *   Attendance was not written by the approval, so nothing to put back there.
 *
 * Refused: the worked day's month frozen / Ready for Payroll / paid (the
 * approve route checks the same month); the Admin's own request.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import { REVOKED_STATUS, logRevoke, notApprovedError, refuseSelfRevoke, revokeGate, revokeLockError, revokeNote } from '@/lib/approvalRevoke';
import { REVOKE_TX_OPTS, RevokeRefused, findCompOffCredit, reverseCompOffCredit } from '@/lib/otRevoke';
import { daysLabel } from '@/lib/otRevokeRules';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await revokeGate(request);
  if (!gate.ok) return gate.response;
  const { userId, companyId, reason } = gate;

  const { id } = await params;
  const reqId = Number(id);
  if (!Number.isInteger(reqId) || reqId <= 0) {
    return NextResponse.json({ error: 'Request not found' }, { status: 404 });
  }
  const req = await prisma.compOffRequest.findFirst({ where: { id: reqId, employee: { companyId } } });
  if (!req) {
    return NextResponse.json({ error: 'Request not found' }, { status: 404 });
  }

  const selfErr = await refuseSelfRevoke(request, req.employeeId);
  if (selfErr) return selfErr;

  if (req.status !== 'approved') return notApprovedError(req.status);

  const lockErr = await revokeLockError(req.employeeId, req.workedDate);
  if (lockErr) return lockErr;

  const credit = await findCompOffCredit(prisma, req.employeeId, 'COMP_OFF_REQUEST', reqId);
  const note = revokeNote(reason);

  let done: boolean;
  try {
    done = await prisma.$transaction(async (tx) => {
      const flipped = await tx.compOffRequest.updateMany({
        where: { id: reqId, status: 'approved' },
        data: { status: REVOKED_STATUS, rejectionReason: note },
      });
      if (flipped.count === 0) return false;

      if (credit) {
        await reverseCompOffCredit(tx, {
          employeeId: req.employeeId,
          days: credit.days,
          creditTxnId: credit.id,
          sourceType: 'COMP_OFF_REQUEST',
          sourceId: reqId,
          reason: `${note} — comp-off request #${reqId} (worked ${req.workedDate.toISOString().slice(0, 10)}) taken back`,
          leaveYear: null,
        });
      }

      await logRevoke(
        {
          companyId,
          entityType: 'CompOffRequest',
          entityId: reqId,
          userId,
          reason,
          before: {
            status: req.status,
            employeeId: req.employeeId,
            workedDate: req.workedDate.toISOString().slice(0, 10),
            requestedDate: req.requestedDate.toISOString().slice(0, 10),
            approvedByUserId: req.approvedByUserId,
          },
          after: { status: REVOKED_STATUS, compOffDaysTakenBack: credit?.days ?? 0, compOffCreditTxnId: credit?.id ?? null },
        },
        tx
      );
      return true;
    }, REVOKE_TX_OPTS);
  } catch (err) {
    if (err instanceof RevokeRefused) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  if (!done) {
    return NextResponse.json({ error: 'This request was changed by someone else just now — reload and try again.' }, { status: 409 });
  }

  await notifyEssRequest({
    companyId,
    kind: 'COMP_OFF',
    action: 'REVOKED',
    employeeId: req.employeeId,
    requestId: reqId,
    period: formatPeriod(req.requestedDate),
    reason,
    linkPath: `/ess/comp-off?open=${reqId}`,
  });

  return NextResponse.json({
    message: credit ? `Comp-off request revoked — ${daysLabel(credit.days)} taken back from the balance.` : 'Comp-off request revoked — no comp-off had been credited.',
    id: reqId,
    status: REVOKED_STATUS,
    compOffDaysTakenBack: credit?.days ?? 0,
  });
}
