/**
 * PUT /api/ess/my-profile/kyc
 *   The logged-in employee edits their own ID numbers (PAN, Aadhaar, UAN, PF,
 *   ESI, driving licence, election/ration card). PAN/Aadhaar are encrypted the
 *   same way as the admin KYC route; an empty value keeps the stored one. Any
 *   real change resets verificationStatus to 'pending' (the "needs HR review"
 *   marker) and clears the verifier. Logged with masked values.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity-log';
import { encryptField, tryDecryptField } from '@/lib/crypto';
import { parseSelfEditBody, requireSelfEdit } from '@/lib/essSelfEdit';
import { AADHAAR_RE, diffForLog, ESS_ACTIVITY, ESS_NEEDS_HR_REVIEW, onlyPresent, PAN_RE } from '@/lib/essSelfEditFields';

const kycSchema = z.object({
  pfNumber: z.string().trim().max(30).optional().nullable(),
  uanNumber: z.string().trim().max(20).optional().nullable(),
  esiNumber: z.string().trim().max(20).optional().nullable(),
  panNumber: z.string().trim().toUpperCase().regex(PAN_RE, 'Invalid PAN format (e.g. ABCDE1234F)').or(z.literal('')).optional().nullable(),
  aadhaarNumber: z.string().trim().regex(AADHAAR_RE, 'Aadhaar must be 12 digits').or(z.literal('')).optional().nullable(),
  drivingLicenceNumber: z.string().trim().max(30).optional().nullable(),
  drivingLicenceExpiry: z.coerce.date().optional().nullable(),
  electionCardNumber: z.string().trim().max(30).optional().nullable(),
  rationCardNumber: z.string().trim().max(30).optional().nullable(),
});

const SENSITIVE = ['pfNumber', 'uanNumber', 'esiNumber', 'panNumber', 'aadhaarNumber', 'drivingLicenceNumber', 'electionCardNumber', 'rationCardNumber'];

export async function PUT(request: NextRequest) {
  const self = await requireSelfEdit(request);
  if ('error' in self) return self.error;
  const parsed = await parseSelfEditBody(request, kycSchema);
  if ('error' in parsed) return parsed.error;

  const sent = onlyPresent(parsed.data as Record<string, unknown>, parsed.raw);
  const { panNumber, aadhaarNumber, ...plain } = sent as Record<string, unknown> & {
    panNumber?: string | null;
    aadhaarNumber?: string | null;
  };

  const changed = await prisma.$transaction(async (tx) => {
    const existing = await tx.employeeKyc.findUnique({ where: { employeeId: self.employeeId } });
    const current: Record<string, unknown> = {
      ...(existing ?? {}),
      panNumber: tryDecryptField(existing?.panNumberEnc ?? null),
      aadhaarNumber: tryDecryptField(existing?.aadhaarNumberEnc ?? null),
    };

    const incoming: Record<string, unknown> = { ...plain };
    if (panNumber) incoming.panNumber = panNumber;
    if (aadhaarNumber) incoming.aadhaarNumber = aadhaarNumber;

    const diff = diffForLog(current, incoming, SENSITIVE);
    if (diff.changed.length === 0) return [] as string[];

    const data: Record<string, unknown> = { ...plain };
    if (panNumber) data.panNumberEnc = encryptField(panNumber);
    if (aadhaarNumber) data.aadhaarNumberEnc = encryptField(aadhaarNumber);
    // A self-edit voids any earlier HR verification.
    data.verificationStatus = 'pending';
    data.verifiedByUserId = null;
    data.verifiedDate = null;

    await tx.employeeKyc.upsert({
      where: { employeeId: self.employeeId },
      update: data,
      create: { employeeId: self.employeeId, ...data },
    });
    await logActivity(tx, {
      employeeId: self.employeeId,
      activityType: ESS_ACTIVITY.kyc,
      module: 'ess.kyc',
      performedByUserId: self.userId,
      oldValue: diff.oldValue,
      newValue: diff.newValue,
      remarks: `${ESS_NEEDS_HR_REVIEW}: employee changed own ID details (${diff.changed.join(', ')})`,
      source: 'ess',
    });
    return diff.changed;
  });

  return NextResponse.json({ ok: true, changed });
}
