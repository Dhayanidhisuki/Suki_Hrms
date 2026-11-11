/**
 * GET /api/masters/mail-templates/triggers
 *   Every mail trigger of the company — system mails and notification events —
 *   with whether it is on and whether the company changed its wording, plus the
 *   page's counts and the last 24 hours of sending.
 *
 * Masters → Mail Templates. Permission: masters.definition.view.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { listTriggers } from '@/lib/email/mail-triggers';

const FAILED = ['FailedNoTemplate', 'FailedRetriesExhausted', 'FailedUnresolvedPlaceholder', 'HardBounced'];

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const since = new Date(Date.now() - 24 * 3600 * 1000);
  const [triggers, evSent, evFailed, recSent, recFailed] = await Promise.all([
    listTriggers(scope.companyId),
    prisma.notificationDelivery.count({ where: { companyId: scope.companyId, channel: 'EMAIL', status: 'Delivered', queuedAt: { gte: since } } }),
    prisma.notificationDelivery.count({ where: { companyId: scope.companyId, channel: 'EMAIL', status: { in: FAILED }, queuedAt: { gte: since } } }),
    prisma.communicationLog.count({ where: { status: 'Sent', sentAt: { gte: since }, candidate: { companyId: scope.companyId } } }),
    prisma.communicationLog.count({ where: { status: 'Failed', sentAt: { gte: since }, candidate: { companyId: scope.companyId } } }),
  ]);

  return NextResponse.json({
    triggers,
    stats: {
      total: triggers.length,
      groups: new Set(triggers.map((t) => t.group)).size,
      customised: triggers.filter((t) => t.customised).length,
      defaults: triggers.filter((t) => !t.customised).length,
      off: triggers.filter((t) => !t.enabled).length,
      sent24h: evSent + recSent,
      failed24h: evFailed + recFailed,
    },
  });
}
