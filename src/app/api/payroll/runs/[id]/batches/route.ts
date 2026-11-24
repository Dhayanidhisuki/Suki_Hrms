/**
 * GET  /api/payroll/runs/[id]/batches — the run's batches with per-status counts.
 * POST /api/payroll/runs/[id]/batches — HR "Process": the selected Pending
 *      employees become the next batch (Batch 1, 2 …), In Progress, and appear
 *      in Reports > Payroll > Overall Salary Processing for finance to credit.
 *
 * Body (POST): { lineIds: number[] }
 * Permission: payroll.processing.edit (process), payroll.processing.view (list).
 * The run must be approved (Auto Payroll approves it). See src/lib/payroll/payFlow.ts.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { checkDesk } from '@/lib/monthClose/server';
import { processIntoBatch } from '@/lib/payroll/payFlow';
import { summariseBatch } from '@/lib/payroll/payStage';

const bodySchema = z.object({ lineIds: z.array(z.number().int().positive()).min(1).max(5000) });

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const runId = parseInt((await params).id, 10);

  const run = await prisma.payrollRun.findFirst({ where: { id: runId, companyId: scope.companyId }, select: { id: true } });
  if (!run) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const batches = await prisma.payrollBatch.findMany({
    where: { payrollRunId: runId },
    orderBy: { batchNo: 'asc' },
    include: { lines: { select: { status: true, payStatus: true, netSalary: true, circulatedAt: true } } },
  });
  return NextResponse.json({ data: batches.map(summariseBatch) });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const deskErr = await checkDesk(request, scope.companyId, 'batch');
  if (deskErr) return deskErr;
  const runId = parseInt((await params).id, 10);
  if (!Number.isInteger(runId)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const userId = Number(request.headers.get('x-user-id')) || null;
  const r = await processIntoBatch(scope.companyId, runId, parsed.data.lineIds, userId);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r);
}
