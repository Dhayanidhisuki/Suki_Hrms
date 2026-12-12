/**
 * GET /api/platform/announcement-acknowledgements/[id]/pdf — the
 * acknowledgement record as a PDF. HR (platform.announcement.view), or the
 * employee it belongs to.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { empId } from '@/lib/employeeId';
import { defaultAckText } from '@/lib/platform/announcement/acknowledgement';
import { generateAcknowledgementPdf } from '@/lib/platform/announcement/acknowledgementPdf';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const id = Number((await params).id);
  const ack = await prisma.announcementAcknowledgement.findFirst({
    where: { id, companyId: scope.companyId },
    include: {
      announcement: { select: { title: true, body: true, category: true, publishedAt: true, attachmentFileName: true, ackText: true } },
      employee: {
        select: {
          employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
          jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } }, designation: { select: { name: true } } } },
        },
      },
    },
  });
  if (!ack) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  // The employee may download their own; anyone else needs the HR view permission.
  const own = (await resolveOwnEmployeeId(userId)) === ack.employeeId;
  if (!own) {
    const permErr = await checkSpecificPermission(request, 'platform.announcement.view');
    if (permErr) return permErr;
  }

  const company = await prisma.company.findUnique({ where: { id: scope.companyId }, select: { name: true } });
  const job = ack.employee.jobInfos[0];
  const code = empId(ack.employee);
  const pdf = await generateAcknowledgementPdf({
    companyId: scope.companyId,
    companyName: company?.name ?? '',
    employee: { name: `${ack.employee.firstName} ${ack.employee.lastName}`.trim(), empId: code, department: job?.department?.name ?? null, designation: job?.designation?.name ?? null },
    announcement: { ...ack.announcement, ackTextEnglish: ack.announcement.ackText?.trim() || defaultAckText(ack.announcement.title) },
    ack,
  });
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="Acknowledgement-${code.replace(/[^A-Za-z0-9_-]+/g, '-')}-${ack.announcementId}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
