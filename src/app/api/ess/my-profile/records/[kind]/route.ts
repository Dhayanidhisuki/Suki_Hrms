/**
 * POST /api/ess/my-profile/records/[kind]   kind = education | experience | dependents | skills
 *   The logged-in employee adds a record to their own profile. Same validation
 *   as the Employee Master tabs; the employee is always the caller.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity-log';
import { parseSelfEditBody, requireSelfEdit } from '@/lib/essSelfEdit';
import { recordConfig } from '@/lib/essSelfEditRecords';
import { ESS_ACTIVITY } from '@/lib/essSelfEditFields';

export async function POST(request: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  const cfg = recordConfig(kind);
  if (!cfg) return NextResponse.json({ error: 'Unknown section' }, { status: 404 });

  const self = await requireSelfEdit(request);
  if ('error' in self) return self.error;
  const parsed = await parseSelfEditBody(request, cfg.schema);
  if ('error' in parsed) return parsed.error;
  const data = parsed.data as Record<string, unknown>;

  const created = await prisma.$transaction(async (tx) => {
    const row = await cfg.delegate(tx).create({ data: { employeeId: self.employeeId, ...data } });
    await logActivity(tx, {
      employeeId: self.employeeId,
      activityType: ESS_ACTIVITY.record(kind, 'added'),
      module: `ess.${kind}`,
      performedByUserId: self.userId,
      newValue: { [cfg.label]: data[cfg.label] },
      relatedRecordId: row.id,
      remarks: 'Added by employee via Self Service',
      source: 'ess',
    });
    return row;
  });

  return NextResponse.json(created, { status: 201 });
}
