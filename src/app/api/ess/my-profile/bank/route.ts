/**
 * PUT /api/ess/my-profile/bank
 *   The logged-in employee updates their own bank account. Applies at once;
 *   the schema has no review flag for bank, so the change is logged as
 *   ess_bank_updated with "Needs HR review" in the remarks — HR filters on that.
 *   An empty/absent accountNumber keeps the stored one (GET only shows it masked).
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity-log';
import { parseSelfEditBody, requireSelfEdit } from '@/lib/essSelfEdit';
import { diffForLog, ESS_ACTIVITY, ESS_NEEDS_HR_REVIEW, IFSC_RE, onlyPresent } from '@/lib/essSelfEditFields';

const bankSchema = z.object({
  bankName: z.string().trim().max(100).optional().nullable(),
  branchName: z.string().trim().max(100).optional().nullable(),
  accountNumber: z.string().trim().regex(/^[0-9A-Za-z]{6,30}$/, 'Enter a valid account number').or(z.literal('')).optional().nullable(),
  ifscCode: z.string().trim().toUpperCase().regex(IFSC_RE, 'Invalid IFSC format').or(z.literal('')).optional().nullable(),
  accountType: z.string().trim().max(20).optional().nullable(),
});

export async function PUT(request: NextRequest) {
  const self = await requireSelfEdit(request);
  if ('error' in self) return self.error;
  const parsed = await parseSelfEditBody(request, bankSchema);
  if ('error' in parsed) return parsed.error;

  const data = onlyPresent(parsed.data as Record<string, unknown>, parsed.raw) as Record<string, unknown>;
  if (!data.accountNumber) delete data.accountNumber;
  if (Object.keys(data).length === 0) return NextResponse.json({ ok: true, changed: [] });

  const changed = await prisma.$transaction(async (tx) => {
    const before = await tx.employeeBankDetail.findUnique({ where: { employeeId: self.employeeId } });
    const diff = diffForLog(before as Record<string, unknown> | null, data, ['accountNumber']);
    if (diff.changed.length === 0) return [] as string[];
    await tx.employeeBankDetail.upsert({
      where: { employeeId: self.employeeId },
      update: data,
      create: { employeeId: self.employeeId, ...data },
    });
    await logActivity(tx, {
      employeeId: self.employeeId,
      activityType: ESS_ACTIVITY.bank,
      module: 'ess.bank',
      performedByUserId: self.userId,
      oldValue: diff.oldValue,
      newValue: diff.newValue,
      remarks: `${ESS_NEEDS_HR_REVIEW}: employee changed own bank details (${diff.changed.join(', ')})`,
      source: 'ess',
    });
    return diff.changed;
  });

  return NextResponse.json({ ok: true, changed });
}
