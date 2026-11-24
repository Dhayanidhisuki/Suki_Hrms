/**
 * POST /api/payroll/runs/[id]/circulate
 *
 * Circulate (announce) payslips to Credited employees only:
 *   - the payslip opens in their ESS portal (hidden until now on runs pushed
 *     from Monthly Attendance — PayrollRun.payslipOnCirculate);
 *   - an announcement "Salary credited — <Month Year>" on their portal;
 *   - when the company's mail is set up, a mail with the payslip PDF, sent
 *     after this response (per-employee result in PayrollLine.payslipMailedAt /
 *     payslipMailError).
 *
 * Body: { lineIds?: number[] } — omitted = every Credited, not yet circulated employee.
 * Permission: payroll.processing.approve.
 */

import { NextRequest, NextResponse, after } from 'next/server';
import { z } from 'zod';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { checkDesk } from '@/lib/monthClose/server';
import { circulate, mailPayslips } from '@/lib/payroll/payFlow';

const bodySchema = z.object({ lineIds: z.array(z.number().int().positive()).min(1).max(5000).optional() });

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.approve');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const deskErr = await checkDesk(request, scope.companyId, 'circulate');
  if (deskErr) return deskErr;
  const runId = parseInt((await params).id, 10);
  if (!Number.isInteger(runId)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const userId = Number(request.headers.get('x-user-id')) || null;
  const r = await circulate(scope.companyId, runId, parsed.data.lineIds ?? null, userId);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });

  if (r.mailLineIds.length) {
    const companyId = scope.companyId;
    const ids = r.mailLineIds;
    after(() =>
      mailPayslips(companyId, runId, ids).catch((err: unknown) =>
        console.error('[payroll circulate] payslip mail run failed:', err),
      ),
    );
  }
  return NextResponse.json(r);
}
