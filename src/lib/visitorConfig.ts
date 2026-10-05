/**
 * Shared reader for VisitorGateConfig — creates the row with defaults on
 * first access so callers never handle a missing config.
 */

import { prisma } from '@/lib/prisma';

export function loadVisitorGateConfig(companyId: number) {
  return prisma.visitorGateConfig.upsert({
    where: { companyId },
    create: { companyId },
    update: {},
  });
}
