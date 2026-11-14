/**
 * Interview Process API — custom (not using crud-factory) because it has
 * child InterviewProcessLevel rows that need to be managed together.
 *
 * GET  /api/masters/interview-processes        — list (paginated + search)
 * POST /api/masters/interview-processes        — create process (with levels)
 * GET  /api/masters/interview-processes/:id    — get process (with levels)
 * PUT  /api/masters/interview-processes/:id    — update process (with levels)
 * DELETE /api/masters/interview-processes/:id  — soft-delete process
 */

import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { interviewProcessSchema } from '@/lib/validations/recruitment';
import { z } from 'zod';
import { resolveLevelId } from '@/lib/recruitment/process-levels';
import { AUTO_CODE_PREFIX, nextAutoCode } from '@/lib/recruitment/auto-code';

const processLevelSchema = z.object({
  // A row names either an existing Level record or just its number (Level 1 … N).
  interviewLevelId: z.coerce.number().int().positive().optional(),
  levelNo: z.coerce.number().int().min(1).max(20).optional(),
  interviewTypeId: z.coerce.number().int().positive(),
  sequence: z.coerce.number().int().min(0),
  mandatory: z.boolean().default(true),
  weightage: z.coerce.number().min(0).max(100).default(0),
  salaryNegotiationAllowed: z.boolean().default(false),
});

const createProcessSchema = interviewProcessSchema
  .extend({ levels: z.array(processLevelSchema).default([]) })
  .refine((v) => v.levels.every((l) => l.interviewLevelId || l.levelNo), { message: 'Each level needs a level number', path: ['levels'] });

const includeLevels = { levels: { include: { interviewLevel: true, interviewType: true } } };

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = parseInt(searchParams.get('limit') ?? '20');
  const search = searchParams.get('search') ?? '';
  // 'active' | 'inactive'; anything else (including absent) means no filter,
  // so an existing caller that never sends it keeps seeing every row.
  const status = searchParams.get('status');

  const where: Prisma.InterviewProcessWhereInput = {
    deletedAt: null,
    ...(status === 'active' ? { isActive: true } : status === 'inactive' ? { isActive: false } : {}),
    ...(search ? { OR: [{ processName: { contains: search } }, { processCode: { contains: search } }] } : {}),
  };

  const [data, total] = await Promise.all([
    prisma.interviewProcess.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: { department: true, designation: true, ...includeLevels },
    }),
    prisma.interviewProcess.count({ where }),
  ]);

  return NextResponse.json({ data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

export async function POST(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const body = await request.json();
  const parsed = createProcessSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const { levels, ...processData } = parsed.data;

  // A Process ID the admin typed is kept, but must be unique among live processes; a blank one
  // is generated (PRC001, PRC002 …).
  if (!processData.processCode) {
    processData.processCode = await nextAutoCode('interviewProcess', 'processCode', AUTO_CODE_PREFIX.interviewProcess);
  } else {
    const taken = await prisma.interviewProcess.findFirst({ where: { processCode: processData.processCode, deletedAt: null }, select: { id: true } });
    if (taken) return NextResponse.json({ error: `Code "${processData.processCode}" is already in use` }, { status: 409 });
  }

  const total = levels.reduce((s, l) => s + l.weightage, 0);
  if (levels.length && Math.round(total) !== 100) {
    return NextResponse.json(
      { error: `Round weightages must add up to 100% (currently ${Math.round(total)}%).` },
      { status: 400 }
    );
  }

  const record = await prisma.$transaction(async (tx) => {
    const rows = [];
    for (const l of levels) {
      rows.push({
        interviewLevelId: await resolveLevelId(tx, l),
        interviewTypeId: l.interviewTypeId,
        sequence: l.sequence,
        mandatory: l.mandatory,
        weightage: l.weightage,
        passScore: 100 - l.weightage,
        salaryNegotiationAllowed: l.salaryNegotiationAllowed,
      });
    }
    return tx.interviewProcess.create({
      data: { ...processData, levels: { create: rows } },
      include: includeLevels,
    });
  });
  return NextResponse.json(record, { status: 201 });
}
