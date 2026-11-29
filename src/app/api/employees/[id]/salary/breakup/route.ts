/**
 * GET /api/employees/[id]/salary/breakup[?revisionId=]
 *
 * The CTC Break-Up document for one salary revision (default: current),
 * filled into the company's "CTC Break-Up (Annexure)" template from
 * Admin > Document Templates. Figures are the ones the Salary Details tab
 * shows — see src/lib/ctcBreakup.ts.
 *
 * No own designed PDF → the built-in layout (title, labels, hidden rows and
 * notes from that document's settings on Masters > Document Templates).
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkEmployeePermission } from '@/lib/rbac-employee';
import { generateCtcBreakupPdf } from '@/lib/payroll/ctc-breakup-pdf';
import { ctcBreakupData } from '@/lib/ctcBreakup';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const employeeId = parseInt(id);
  const revisionId = Number(request.nextUrl.searchParams.get('revisionId')) || null;

  const doc = await ctcBreakupData(employeeId, revisionId);
  if ('error' in doc) return NextResponse.json({ error: doc.error }, { status: 404 });

  const pdf = await generateCtcBreakupPdf(doc.fields);

  return new NextResponse(Buffer.from(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${doc.fileName}"`,
      'Cache-Control': 'no-store',
    },
  });
}
