/**
 * POST /api/platform/announcement/[id]/acknowledge-for — HR records an
 * employee's acknowledgement given in person (assisted): a worker without a
 * phone or login has it read out by a supervisor, and HR records who
 * explained it and who witnessed it. Channel ASSISTED; the HR login is kept.
 *
 * Body: { employeeId, language?, listenedInFull?, assistedByName, witnessName?, remarks? }
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { audit } from '@/lib/platform/audit/service';
import { clientIp, inAudience, isAckLanguage, recordAcknowledgement } from '@/lib/platform/announcement/acknowledgement';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'platform.announcement.admin');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const userId = Number(request.headers.get('x-user-id')) || null;

  const id = Number((await params).id);
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const employeeId = Number(body.employeeId);
  const assistedByName = typeof body.assistedByName === 'string' ? body.assistedByName.trim() : '';
  if (!Number.isInteger(employeeId) || employeeId <= 0) return NextResponse.json({ error: 'Choose the employee' }, { status: 400 });
  if (!assistedByName) return NextResponse.json({ error: 'Enter who explained it to the employee' }, { status: 400 });

  const a = await prisma.announcement.findFirst({
    where: { id, companyId: scope.companyId, status: 'PUBLISHED', deletedAt: null },
    select: {
      id: true, title: true, body: true, ackMode: true, ackText: true, translationsJson: true, voiceNotesJson: true,
      attachmentPath: true, audienceScopeType: true, audienceScopeValues: true,
    },
  });
  if (!a) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (a.ackMode === 'NONE') return NextResponse.json({ error: 'This announcement does not ask for acknowledgement' }, { status: 409 });
  if (!(await inAudience(scope.companyId, employeeId, a))) return NextResponse.json({ error: 'This employee is not in the announcement\'s audience' }, { status: 400 });

  const { record, created } = await recordAcknowledgement(scope.companyId, employeeId, a, {
    language: isAckLanguage(body.language) ? body.language : 'en',
    listenedInFull: body.listenedInFull === true,
    listenSource: null,
    openedAt: null,
    secondsSpent: null,
    channel: 'ASSISTED',
    userAgent: request.headers.get('user-agent'),
    ipAddress: clientIp(request),
    userId,
    assistedByName,
    witnessName: typeof body.witnessName === 'string' ? body.witnessName.trim() : null,
    remarks: typeof body.remarks === 'string' ? body.remarks.trim() : null,
  });
  if (!created) return NextResponse.json({ error: 'This employee has already acknowledged it', acknowledgement: record }, { status: 409 });

  await audit({
    companyId: scope.companyId, entityType: 'AnnouncementAcknowledgement', entityId: record.id, entityRef: a.title,
    action: 'CREATE', actor: { userId }, after: record,
  });
  return NextResponse.json({ acknowledgement: record }, { status: 201 });
}
