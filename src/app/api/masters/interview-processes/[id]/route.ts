/**
 * Interview Process [id] — GET, PUT (with level sync), DELETE.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { interviewProcessSchema } from '@/lib/validations/recruitment';
import { z } from 'zod';
import { resolveLevelId } from '@/lib/recruitment/process-levels';
import { AUTO_CODE_PREFIX, nextAutoCode } from '@/lib/recruitment/auto-code';

const processLevelSchema = z.object({
  id: z.coerce.number().int().positive().optional(),
  // A row names either an existing Level record or just its number (Level 1 … N).
  interviewLevelId: z.coerce.number().int().positive().optional(),
  levelNo: z.coerce.number().int().min(1).max(20).optional(),
  interviewTypeId: z.coerce.number().int().positive(),
  sequence: z.coerce.number().int().min(0),
  mandatory: z.boolean().default(true),
  weightage: z.coerce.number().min(0).max(100).default(0),
  salaryNegotiationAllowed: z.boolean().default(false),
});

const updateProcessSchema = interviewProcessSchema
  .extend({ levels: z.array(processLevelSchema).default([]) })
  .refine((v) => v.levels.every((l) => l.interviewLevelId || l.levelNo), { message: 'Each level needs a level number', path: ['levels'] });

const includeLevels = { levels: { include: { interviewLevel: true, interviewType: true } } };

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const record = await prisma.interviewProcess.findFirst({
    where: { id: parseInt(id), deletedAt: null },
    include: { department: true, designation: true, ...includeLevels },
  });
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(record);
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const body = await request.json();
  const parsed = updateProcessSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const { levels, ...processData } = parsed.data;
  const processId = parseInt(id);

  // Process ID: generated once and then fixed. Older processes have none until they are saved,
  // so one is generated now; a code passed in by another caller must still be unique.
  const current = await prisma.interviewProcess.findFirst({ where: { id: processId, deletedAt: null }, select: { processCode: true } });
  if (!current) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!processData.processCode && !current.processCode) {
    processData.processCode = await nextAutoCode('interviewProcess', 'processCode', AUTO_CODE_PREFIX.interviewProcess);
  } else if (!processData.processCode) {
    delete processData.processCode; // keep the existing code
  }
  if (processData.processCode && processData.processCode !== current.processCode) {
    const taken = await prisma.interviewProcess.findFirst({ where: { processCode: processData.processCode, deletedAt: null, NOT: { id: processId } }, select: { id: true } });
    if (taken) return NextResponse.json({ error: `Process ID "${processData.processCode}" already exists.` }, { status: 409 });
  }

  const total = levels.reduce((s, l) => s + l.weightage, 0);
  if (levels.length && Math.round(total) !== 100) {
    return NextResponse.json(
      { error: `Round weightages must add up to 100% (currently ${Math.round(total)}%).` },
      { status: 400 }
    );
  }

  // Sync child levels: delete removed, update existing, create new
  const existingLevels = await prisma.interviewProcessLevel.findMany({ where: { processId } });
  const incomingIds = new Set(levels.filter((l) => l.id).map((l) => l.id!));
  const toDelete = existingLevels.filter((l) => !incomingIds.has(l.id));

  await prisma.$transaction(async (tx) => {
    // Delete removed levels
    if (toDelete.length) {
      await tx.interviewProcessLevel.deleteMany({ where: { id: { in: toDelete.map((l) => l.id) } } });
    }
    // Update existing + create new
    for (const level of levels) {
      const interviewLevelId = await resolveLevelId(tx, level);
      if (level.id) {
        await tx.interviewProcessLevel.update({
          where: { id: level.id },
          data: {
            interviewLevelId,
            interviewTypeId: level.interviewTypeId,
            sequence: level.sequence,
            mandatory: level.mandatory,
            weightage: level.weightage,
            passScore: 100 - level.weightage,
            salaryNegotiationAllowed: level.salaryNegotiationAllowed,
          },
        });
      } else {
        await tx.interviewProcessLevel.create({
          data: {
            processId,
            interviewLevelId,
            interviewTypeId: level.interviewTypeId,
            sequence: level.sequence,
            mandatory: level.mandatory,
            weightage: level.weightage,
            passScore: 100 - level.weightage,
            salaryNegotiationAllowed: level.salaryNegotiationAllowed,
          },
        });
      }
    }
    // Update process itself
    await tx.interviewProcess.update({ where: { id: processId }, data: processData });
  });

  const record = await prisma.interviewProcess.findUnique({ where: { id: processId }, include: includeLevels });
  return NextResponse.json(record);
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  await prisma.interviewProcess.update({
    where: { id: parseInt(id) },
    data: { deletedAt: new Date(), isActive: false },
  });
  return NextResponse.json({ message: 'Soft-deleted' }, { status: 200 });
}
