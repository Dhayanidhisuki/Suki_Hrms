/**
 * GET /api/payroll/runs/[id]/bank-file?templateId=X
 *
 * Generates a bank transfer file for a payroll run using the specified
 * BankFileTemplate. Returns CSV/TXT content directly (or JSON with the
 * file content for XLSX/FIXED_WIDTH — Phase 3 stub). Only includes lines
 * with status OK and net salary > 0. Employees without bank details are
 * flagged in the response so HR can follow up.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { buildBankFile } from '@/lib/payroll/bank-mail-data';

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
  const templateId = searchParams.get('templateId');

  const run = await prisma.payrollRun.findFirst({
    where: { id: runId, companyId: scope.companyId },
  });
  if (!run) return NextResponse.json({ error: 'Payroll run not found' }, { status: 404 });

  const file = await buildBankFile(scope.companyId, run, { templateId: templateId ? parseInt(templateId) : null });
  if (!file.ok) return NextResponse.json({ error: file.error }, { status: file.status });
  const { content, template } = file;

  // Return as downloadable file for CSV/TXT, JSON for others.
  if (template.fileFormat === 'CSV' || template.fileFormat === 'TXT' || template.fileFormat === 'FIXED_WIDTH') {
    const filename = `bank-file-${run.year}-${String(run.month).padStart(2, '0')}-${template.code}.csv`;
    return new NextResponse(content, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  }

  return NextResponse.json({
    content,
    template,
    summary: {
      totalEmployees: file.withBank,
      missingBankDetails: file.missingBank.length,
      missingBankEmployees: file.missingBank,
      totalAmount: file.totalAmount,
    },
  });
}
