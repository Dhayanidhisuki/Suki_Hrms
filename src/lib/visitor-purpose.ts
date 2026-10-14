/**
 * Purposes of visit per visitor type (VisitorTypePurpose). The admin adds them
 * at Visitor → Directory; the pass forms list only the purposes of the chosen
 * visitor type, and the create routes refuse a purpose that isn't one of them.
 */

import { prisma } from './prisma';

/** "Machine service / maintenance" → "MACHINE_SERVICE_MAINTENANCE" */
export function purposeValueOf(label: string): string {
  return label.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 100);
}

/** Null when `purposeValue` is a live purpose of `visitorType`, else the reason. */
export async function purposeProblem(companyId: number, visitorType: string | null | undefined, purposeValue: string): Promise<string | null> {
  if (!visitorType) return 'Select the visitor type first';
  const hit = await prisma.visitorTypePurpose.findFirst({
    where: { companyId, visitorType, value: purposeValue, isActive: true, deletedAt: null },
    select: { id: true },
  });
  if (hit) return null;
  const any = await prisma.visitorTypePurpose.count({ where: { companyId, visitorType, isActive: true, deletedAt: null } });
  return any === 0
    ? `No purposes are set up for ${visitorType.replace(/_/g, ' ').toLowerCase()} yet — ask the admin to add them at Visitor → Directory`
    : 'That purpose is not available for this visitor type';
}
