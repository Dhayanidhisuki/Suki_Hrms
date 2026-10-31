/**
 * PUT /api/ess/my-profile/passport
 *   The logged-in employee edits their own passport record. A real change
 *   resets verificationStatus to 'pending' for HR; the number is masked in the log.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { passportSchema } from '@/lib/validations/employee';
import { logActivity } from '@/lib/activity-log';
import { parseSelfEditBody, requireSelfEdit } from '@/lib/essSelfEdit';
import { diffForLog, ESS_ACTIVITY, ESS_NEEDS_HR_REVIEW, onlyPresent } from '@/lib/essSelfEditFields';

export async function PUT(request: NextRequest) {
  const self = await requireSelfEdit(request);
  if ('error' in self) return self.error;
  // verificationStatus is rejected by parseSelfEditBody; filePath is blocked here
  // (the passport copy goes through Documents).
  const parsed = await parseSelfEditBody(request, passportSchema);
  if ('error' in parsed) return parsed.error;
  if ('filePath' in parsed.raw) {
    return NextResponse.json({ error: 'Upload the passport copy under Documents instead' }, { status: 400 });
  }

  const data = onlyPresent(parsed.data as Record<string, unknown>, parsed.raw) as Record<string, unknown>;
  const changed = await prisma.$transaction(async (tx) => {
    const before = await tx.employeePassport.findUnique({ where: { employeeId: self.employeeId } });
    const diff = diffForLog(before as Record<string, unknown> | null, data, ['passportNumber']);
    if (diff.changed.length === 0) return [] as string[];
    const write = { ...data, verificationStatus: 'pending' };
    await tx.employeePassport.upsert({
      where: { employeeId: self.employeeId },
      update: write,
      create: { employeeId: self.employeeId, ...write },
    });
    await logActivity(tx, {
      employeeId: self.employeeId,
      activityType: ESS_ACTIVITY.passport,
      module: 'ess.passport',
      performedByUserId: self.userId,
      oldValue: diff.oldValue,
      newValue: diff.newValue,
      remarks: `${ESS_NEEDS_HR_REVIEW}: employee changed own passport details (${diff.changed.join(', ')})`,
      source: 'ess',
    });
    return diff.changed;
  });

  return NextResponse.json({ ok: true, changed });
}
