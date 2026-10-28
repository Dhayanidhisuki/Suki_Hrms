/**
 * Which dashboard a role gets. The Reporting Manager role carries HR
 * permissions (it approves leave/OT, views employees) but its dashboard is
 * the manager's own My Dashboard with their team — never the company-wide
 * HR / Admin / Payroll overviews. Matched on the role's code or name, since
 * role codes are per company.
 */

import { prisma } from '@/lib/prisma';
import { looksLikeReportingManager } from '@/lib/dashboardRoleMatch';

export { looksLikeReportingManager };

export async function isReportingManagerRole(roleId: number | undefined | null): Promise<boolean> {
  if (!roleId) return false;
  const role = await prisma.role.findUnique({ where: { id: Number(roleId) }, select: { code: true, name: true } });
  return looksLikeReportingManager(role);
}
