/**
 * GET /api/payroll/runs/[id]/bank-file?templateId=X
 *     &bank=<name> | &exceptBank=<name>   — one bank's employees, or everyone else's
 *     &paymentDate=YYYY-MM-DD             — for the template's payment date column
 *
 * The bank transfer file of an approved payroll run, in the template's own
 * format (CSV, TXT, fixed width or a real .xlsx). Payable employees only.
 *
 * ?info=1 — who the file would hold, as JSON: employees and total, the banks in
 * the run, and the employees left out because they have no account number.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { buildBankFile, encodeBankFileAttachment, loadRunBankRows } from '@/lib/payroll/bank-mail-data';
import { MISSING_BANK, SENDABLE_RUN_STATUSES } from '@/lib/payroll/bank-mail';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { id } = await params;
  const runId = parseInt(id);
  const { searchParams } = new URL(request.url);
  const templateId = parseInt(searchParams.get('templateId') ?? '');
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(searchParams.get('paymentDate') ?? '');

  const run = await prisma.payrollRun.findFirst({
    where: { id: runId, companyId: scope.companyId },
  });
  if (!run) return NextResponse.json({ error: 'Payroll run not found' }, { status: 404 });
  // The bank pays from this file: the figures must be final.
  if (!SENDABLE_RUN_STATUSES.includes(run.status)) {
    return NextResponse.json({ error: `The payroll run is ${run.status}. Approve it before making the bank file.` }, { status: 409 });
  }

  const file = await buildBankFile(scope.companyId, run, {
    templateId: Number.isInteger(templateId) ? templateId : null,
    onlyBank: searchParams.get('bank') || undefined,
    exceptBank: searchParams.get('exceptBank') || undefined,
    paymentDate: date ? `${date[3]}/${date[2]}/${date[1]}` : undefined,
  });
  if (!file.ok) return NextResponse.json({ error: file.error }, { status: file.status });

  if (searchParams.get('info')) {
    const { rows } = await loadRunBankRows(run.id);
    return NextResponse.json({
      employees: file.withBank,
      totalAmount: file.totalAmount,
      missing: file.missingBank,
      banks: rows.filter((b) => b.bank !== MISSING_BANK).map((b) => ({ bank: b.bank, count: b.count, totalNet: b.totalNet })),
    });
  }

  const enc = await encodeBankFileAttachment(file);
  const filename = `bank-file-${run.year}-${String(run.month).padStart(2, '0')}-${file.template.code}.${enc.ext}`;
  return new NextResponse(new Uint8Array(enc.content), {
    status: 200,
    headers: {
      'Content-Type': enc.contentType,
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
}
