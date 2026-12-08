/**
 * Mail to each colleague asked for 360 feedback (event PMS_FEEDBACK_REQUESTED,
 * wording in Masters → Mail Templates, seeded by
 * scripts/seed-performance-learning-mail.mjs). Fire-and-forget.
 */

import { prisma } from '@/lib/prisma';
import { emitPlatformEvent } from '@/lib/platform/events';
import { PERFORMANCE_MODULE_CODE } from './notify';

export function notifyFeedbackRequested(companyId: number, requestIds: number[]): void {
  void (async () => {
    const reqs = await prisma.feedbackRequest.findMany({ where: { companyId, id: { in: requestIds } } });
    for (const r of reqs) {
      const [rater, set] = await Promise.all([
        prisma.employee.findFirst({ where: { id: r.raterEmployeeId, companyId }, select: { employeeCode: true } }),
        prisma.employeeGoalSet.findFirst({ where: { id: r.goalSetId }, select: { cycle: { select: { name: true } } } }),
      ]);
      if (!rater?.employeeCode) continue;
      await emitPlatformEvent(companyId, 'PMS_FEEDBACK_REQUESTED', {
        moduleCode: PERFORMANCE_MODULE_CODE,
        sourceEntityType: 'FeedbackRequest',
        sourceEntityId: r.id,
        subjectEmpId: r.employeeId,
        recipients: [`EMPLOYEE:${rater.employeeCode}`],
        linkPath: '/performance/give-feedback',
        data: { Goal: { Cycle: set?.cycle.name ?? null, DueDate: r.dueDate } },
      }).catch((err) => console.warn(`[performance/feedback] request ${r.id} mail failed:`, (err as Error).message));
    }
  })().catch((err) => console.warn('[performance/feedback] notify failed:', (err as Error).message));
}
