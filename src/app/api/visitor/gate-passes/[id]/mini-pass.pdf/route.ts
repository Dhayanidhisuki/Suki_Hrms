import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { generateVisitorMiniPassPdf } from '@/lib/visitor-pdf';
import { logVisitorAudit } from '@/lib/visitor-audit';

/**
 * GET /api/visitor/gate-passes/[id]/mini-pass.pdf — the gate badge (CR80-ish,
 * photo + QR) for printing at the security desk after check-in.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const permErr = await checkVisitorPermission(request, 'checkin');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const passId = Number(id);
  if (isNaN(passId)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });

  const pass = await prisma.visitorGatePass.findFirst({
    where: { id: passId, companyId: scope.companyId, deletedAt: null },
    include: {
      company: { select: { name: true } },
      personToMeet: { select: { firstName: true, lastName: true, employeeCode: true, oldEmployeeCode: true } },
    },
  });
  if (!pass) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  logVisitorAudit(scope.companyId, 'VISITOR', pass.id, 'PASS_DOWNLOADED',
    Number(request.headers.get('x-user-id')) || null, `Mini pass ${pass.gatePassNo}`);

  const pdf = await generateVisitorMiniPassPdf(pass);
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      // inline, not attachment — the desk prints straight from the viewer
      'Content-Disposition': `inline; filename="mini-pass-${pass.gatePassNo.replace(/\//g, '-')}.pdf"`,
    },
  });
}
