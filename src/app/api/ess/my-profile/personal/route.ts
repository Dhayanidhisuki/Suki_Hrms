/**
 * PUT /api/ess/my-profile/personal
 *   The logged-in employee edits their own name parts and personal details.
 *   Applies to Employee Master immediately. HR-only flags (issued mobile,
 *   deduction/allowance switches, NDA, fitness) and everything on the job
 *   record are rejected — see HR_CONTROLLED_FIELDS.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { personalDetailsSchema } from '@/lib/validations/employee';
import { logActivity } from '@/lib/activity-log';
import { parseSelfEditBody, requireSelfEdit } from '@/lib/essSelfEdit';
import { diffForLog, ESS_ACTIVITY, onlyPresent } from '@/lib/essSelfEditFields';

const namesSchema = z.object({
  firstName: z.string().trim().min(1).max(100),
  middleName: z.string().trim().max(100).optional().nullable(),
  lastName: z.string().trim().max(100).nullish().transform((v) => v ?? ''),
  fatherName: z.string().trim().max(100).optional().nullable(),
});

const essPersonalSchema = personalDetailsSchema
  .pick({
    dateOfBirth: true, gender: true, bloodGroup: true, maritalStatus: true, marriageDate: true,
    numberOfChildren: true, nationality: true, religion: true, category: true,
    physicallyChallenged: true, physicallyChallengedCategory: true, internationalWorker: true,
    heightCm: true, weightKg: true, shirtSize: true, pantSize: true, shoeSize: true, personalEmail: true,
  })
  .extend(namesSchema.partial().shape);

const NAME_KEYS = ['firstName', 'middleName', 'lastName', 'fatherName'];

export async function PUT(request: NextRequest) {
  const self = await requireSelfEdit(request);
  if ('error' in self) return self.error;
  const parsed = await parseSelfEditBody(request, essPersonalSchema);
  if ('error' in parsed) return parsed.error;

  const sent = onlyPresent(parsed.data as Record<string, unknown>, parsed.raw);
  const nameData: Record<string, unknown> = {};
  const detailData: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(sent)) (NAME_KEYS.includes(k) ? nameData : detailData)[k] = v;
  if ('firstName' in nameData && !nameData.firstName) {
    return NextResponse.json({ error: 'First name is required' }, { status: 400 });
  }
  if ('lastName' in nameData && !nameData.lastName) {
    return NextResponse.json({ error: 'Last name is required' }, { status: 400 });
  }

  const changed = await prisma.$transaction(async (tx) => {
    const before = await tx.employee.findUnique({
      where: { id: self.employeeId },
      select: { firstName: true, middleName: true, lastName: true, fatherName: true, personalDetails: true },
    });
    const beforePd = (before?.personalDetails ?? null) as Record<string, unknown> | null;

    if (Object.keys(nameData).length > 0) {
      await tx.employee.update({ where: { id: self.employeeId }, data: nameData });
    }
    if (Object.keys(detailData).length > 0) {
      await tx.personalDetails.upsert({
        where: { employeeId: self.employeeId },
        update: detailData,
        create: { employeeId: self.employeeId, ...detailData },
      });
    }

    const nameDiff = diffForLog(before as Record<string, unknown> | null, nameData);
    const pdDiff = diffForLog(beforePd, detailData);
    const all = [...nameDiff.changed, ...pdDiff.changed];
    if (all.length > 0) {
      await logActivity(tx, {
        employeeId: self.employeeId,
        activityType: ESS_ACTIVITY.personal,
        module: 'ess.personal',
        performedByUserId: self.userId,
        oldValue: { ...nameDiff.oldValue, ...pdDiff.oldValue },
        newValue: { ...nameDiff.newValue, ...pdDiff.newValue },
        remarks: `Self Service: updated ${all.join(', ')}`,
        source: 'ess',
      });
    }
    return all;
  });

  return NextResponse.json({ ok: true, changed });
}
