/**
 * POST /api/platform/announcement/[id]/remind — sends the announcement again
 * (bell + the usual channels) to everyone in its audience who has not
 * acknowledged it yet and has a login. Reuses the ANNOUNCEMENT_PUBLISHED event.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { notify } from '@/lib/platform/notification/service';
import { audienceEmployees } from '@/lib/platform/announcement/acknowledgement';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'platform.announcement.admin');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const id = Number((await params).id);
  const a = await prisma.announcement.findFirst({
    where: { id, companyId: scope.companyId, status: 'PUBLISHED', deletedAt: null },
    select: { id: true, title: true, category: true, ackMode: true, audienceScopeType: true, audienceScopeValues: true },
  });
  if (!a) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (a.ackMode === 'NONE') return NextResponse.json({ error: 'This announcement does not ask for acknowledgement' }, { status: 409 });

  const [audience, acks] = await Promise.all([
    audienceEmployees(scope.companyId, a),
    prisma.announcementAcknowledgement.findMany({ where: { announcementId: id }, select: { employeeId: true } }),
  ]);
  const done = new Set(acks.map((x) => x.employeeId));
  const pending = audience.filter((e) => !done.has(e.id));
  const reachable = pending.filter((e) => e.userId != null);
  if (!reachable.length) return NextResponse.json({ reminded: 0, pending: pending.length, withoutLogin: pending.length });

  const link = `/ess/announcements?id=${id}`;
  const result = await notify(scope.companyId, 'ANNOUNCEMENT_PUBLISHED', {
    moduleCode: 'PLAT',
    sourceEntityType: 'Announcement',
    sourceEntityId: id,
    priority: 'URGENT',
    linkPath: link,
    recipients: reachable.map((e) => `EMPLOYEE:${e.employeeCode}`),
    data: { Announcement: { Title: `Reminder to acknowledge: ${a.title}`, Category: a.category }, Link: { Announcement: link } },
  });
  return NextResponse.json({ reminded: result.deliveryIds.length, pending: pending.length, withoutLogin: pending.length - reachable.length });
}
