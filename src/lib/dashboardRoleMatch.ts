/**
 * Is this the Reporting Manager role? Matched on the role's code or name,
 * since role codes are per company. Kept free of server imports so client
 * code (Administration > Role Permissions) can apply the same rule as
 * dashboardRole.ts.
 */
export function looksLikeReportingManager(role: { code?: string | null; name?: string | null } | null | undefined): boolean {
  if (!role) return false;
  return /^rep-?emp$/i.test(role.code ?? '') || /reporting\s*manager/i.test(role.name ?? '');
}
