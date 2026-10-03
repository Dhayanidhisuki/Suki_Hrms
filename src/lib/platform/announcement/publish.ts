/**
 * Publishes a DRAFT announcement: flips its status, raises
 * ANNOUNCEMENT_PUBLISHED for its audience, and records an audit entry.
 * Shared by the manual "Publish" button (POST .../publish) and the scheduled-
 * announcement background job (src/lib/platform/announcement/scheduler.ts),
 * so a scheduled item goes live identically to a manually published one.
 *
 * Claims the row with an atomic updateMany (status: DRAFT) before doing
 * anything else, so a manual click racing the scheduler's tick can never
 * publish — and notify — the same announcement twice.
 */

import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/platform/audit/service';
import { notify } from '@/lib/platform/notification/service';
import { announcementAudienceEmployeeWhere } from '@/lib/employee/scope';
import type { Announcement } from '@prisma/client';

export type PublishAnnouncementResult =
  | { ok: true; announcement: Announcement; notified: number }
  | { ok: false; error: string; status: number };

export async function publishAnnouncement(
  id: number,
  companyId: number,
  userId: number | null
): Promise<PublishAnnouncementResult> {
  const before = await prisma.announcement.findFirst({ where: { id, companyId, deletedAt: null } });
  if (!before) return { ok: false, error: 'Not found', status: 404 };
  if (before.status !== 'DRAFT') {
    return { ok: false, error: `Already ${before.status.toLowerCase()}`, status: 409 };
  }

  const claimed = await prisma.announcement.updateMany({
    where: { id, companyId, status: 'DRAFT' },
    data: { status: 'PUBLISHED', publishedAt: new Date(), publishedByUserId: userId, scheduledAt: null },
  });
  if (claimed.count === 0) {
    return { ok: false, error: 'Already published', status: 409 };
  }

  const published = await prisma.announcement.findUniqueOrThrow({ where: { id } });

  await audit({
    companyId,
    entityType: 'Announcement',
    entityId: id,
    entityRef: published.title,
    action: 'PUBLISH',
    actor: { userId },
    before,
    after: published,
  });

  // Audience: every active employee in the company (or, when this announcement
  // targets a specific department/designation/etc., just that subset) that has
  // a login to receive it. An employee with no user account has nowhere to
  // show a bell, so they are skipped here and simply see the item next time
  // they are given one.
  let notified = 0;
  try {
    const scopeWhere = announcementAudienceEmployeeWhere(published.audienceScopeType, published.audienceScopeValues);
    const audience = await prisma.employee.findMany({
      where: {
        companyId,
        deletedAt: null,
        isActive: true,
        userId: { not: null },
        ...(scopeWhere ?? {}),
      },
      // employeeCode, not id: the EMPLOYEE:<x> recipient expression resolves
      // by code, and an id silently matches nobody.
      select: { employeeCode: true },
    });

    if (audience.length) {
      const result = await notify(companyId, 'ANNOUNCEMENT_PUBLISHED', {
        moduleCode: 'PLAT',
        sourceEntityType: 'Announcement',
        sourceEntityId: id,
        priority: published.priority === 'IMPORTANT' ? 'URGENT' : 'NORMAL',
        linkPath: `/ess/announcements?id=${id}`,
        recipients: audience.map((e) => `EMPLOYEE:${e.employeeCode}`),
        data: {
          Announcement: {
            Title: published.title,
            Category: published.category,
          },
          Link: { Announcement: `/ess/announcements?id=${id}` },
        },
      });
      notified = result.deliveryIds.length;
    }
  } catch (error) {
    // The announcement IS published; only the fan-out failed.
    console.error('[announcement] publish notification failed:', error);
  }

  return { ok: true, announcement: published, notified };
}
