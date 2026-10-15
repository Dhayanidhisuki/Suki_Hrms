/**
 * Per-company gates for the two automatic attendance feeds (biometric
 * device sync, mobile app sync) — Company.biometricSyncEnabled/appSyncEnabled,
 * both default true so no existing company's behavior changes until a
 * superadmin explicitly turns one off (src/app/superadmin/companies/page.tsx).
 *
 * The third source, in-app HRMS punch, has its own gate in
 * src/lib/attendancePunch.ts (isHrmsPunchEnabledForCompany) — kept separate
 * since that feature's helpers are otherwise unrelated to these sync jobs.
 *
 * Distinct on purpose from appAttendanceDb.ts's appSyncEnabled() — that one
 * is a global env-var switch for whether the app-DB integration is
 * configured/enabled AT ALL; this is a per-company "does this company want
 * the feed" decision, checked in addition to the global one.
 */

import { prisma } from './prisma';

export async function isBiometricSyncEnabledForCompany(companyId: number): Promise<boolean> {
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { biometricSyncEnabled: true } });
  return company?.biometricSyncEnabled ?? true;
}

export async function isAppSyncEnabledForCompany(companyId: number): Promise<boolean> {
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { appSyncEnabled: true } });
  return company?.appSyncEnabled ?? true;
}
