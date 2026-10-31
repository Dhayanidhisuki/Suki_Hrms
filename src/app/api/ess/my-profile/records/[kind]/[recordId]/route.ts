/**
 * PUT    /api/ess/my-profile/records/[kind]/[recordId]   update one of the caller's own records
 * DELETE /api/ess/my-profile/records/[kind]/[recordId]   remove it
 *   The record must belong to the caller's own employee — another employee's
 *   id simply 404s.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity-log';
import { parseSelfEditBody, requireSelfEdit } from '@/lib/essSelfEdit';
import { recordConfig } from '@/lib/essSelfEditRecords';
import { diffForLog, ESS_ACTIVITY } from '@/lib/essSelfEditFields';

type Ctx = { params: Promise<{ kind: string; recordId: string }> };

export async function PUT(request: NextRequest, { params }: Ctx) {
  const { kind, recordId } = await params;
  const cfg = recordConfig(kind);
  const rid = Number(recordId);
  if (!cfg || !Number.isInteger(rid)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const self = await requireSelfEdit(request);
  if ('error' in self) return self.error;
  const parsed = await parseSelfEditBody(request, cfg.schema);
  if ('error' in parsed) return parsed.error;
  const data = parsed.data as Record<string, unknown>;

  const result = await prisma.$transaction(async (tx) => {
    const delegate = cfg.delegate(tx);
    const existing = await delegate.findFirst({ where: { id: rid, employeeId: self.employeeId } });
    if (!existing) return null;
    const updated = await delegate.update({ where: { id: existing.id }, data });
    const diff = diffForLog(existing, data);
    await logActivity(tx, {
      employeeId: self.employeeId,
      activityType: ESS_ACTIVITY.record(kind, 'updated'),
      module: `ess.${kind}`,
      performedByUserId: self.userId,
      oldValue: { [cfg.label]: existing[cfg.label], ...diff.oldValue },
      newValue: { [cfg.label]: data[cfg.label], ...diff.newValue },
      relatedRecordId: existing.id,
      remarks: 'Updated by employee via Self Service',
      source: 'ess',
    });
    return updated;
  });

  if (!result) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(result);
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const { kind, recordId } = await params;
  const cfg = recordConfig(kind);
  const rid = Number(recordId);
  if (!cfg || !Number.isInteger(rid)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const self = await requireSelfEdit(request);
  if ('error' in self) return self.error;

  const found = await prisma.$transaction(async (tx) => {
    const delegate = cfg.delegate(tx);
    const existing = await delegate.findFirst({ where: { id: rid, employeeId: self.employeeId } });
    if (!existing) return false;
    await delegate.delete({ where: { id: existing.id } });
    await logActivity(tx, {
      employeeId: self.employeeId,
      activityType: ESS_ACTIVITY.record(kind, 'deleted'),
      module: `ess.${kind}`,
      performedByUserId: self.userId,
      oldValue: { [cfg.label]: existing[cfg.label] },
      relatedRecordId: existing.id,
      remarks: 'Removed by employee via Self Service',
      source: 'ess',
    });
    return true;
  });

  if (!found) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({ message: 'Deleted' });
}
