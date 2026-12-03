/**
 * Shared fetch of GET /api/auth/me.
 *
 * The sidebar and the topbar both need the signed-in user, and each used to
 * call the endpoint itself — two identical round trips on every page load.
 * The in-flight promise is cached at module scope so the second caller joins
 * the first request instead of starting another.
 *
 * Deliberately not a React context: the callers are far apart in the tree and
 * a provider would mean re-rendering the whole shell to share one object.
 *
 * Unauthenticated (null) results are NOT kept in the cache — otherwise a
 * /api/auth/me call that ran before login (or while the cookie was not yet
 * visible) would stick as "Not signed in" until a full page reload.
 */

export interface CurrentUser {
  userId: number;
  email: string | null;
  isSuperAdmin: boolean;
  roleId: number | null;
  roleCode: string | null;
  companyId: number | null;
  companyName: string | null;
  hasAdminAccess: boolean;
  hasHrAccess: boolean;
  hasEmployeeAccess: boolean;
  isManager: boolean;
  /** Role is "Reporting Manager": the dashboard is My Dashboard, not the HR overviews. */
  isReportingManagerRole?: boolean;
  /** Has been assigned at least one recruitment interview. */
  isInterviewer?: boolean;
  employeeId: number | null;
  employeeCode: string | null;
  employeeName: string | null;
  /** Security gate login only: the gate this login works at. */
  gateId?: number | null;
  gateName?: string | null;
  /** Admin > Roles: is the ESS Services menu switched on for this login's role? */
  essServicesEnabled?: boolean;
  /** ESS Services items (hrefs) hidden for this login's role. */
  essServicesHidden?: string[];
  /** Module catalog keys disabled for this company by the superadmin. */
  disabledModules?: string[];
  /** Top-level permission modules the role holds (masters, payroll, ...). */
  permissionModules?: string[];
  /** Superadmin per-company opt-in for the in-app GPS + camera-liveness attendance punch. */
  hrmsAttendancePunchEnabled?: boolean;
  /** The role's per-page list (Admin > Roles); null = follow module permissions. */
  pageAccess?: Record<string, 'NONE' | 'VIEW' | 'EDIT'> | null;
  /** On Masters > Asset Masters → Asset managers: the ESS Asset Desk is theirs. */
  assetDesk?: boolean;
}

let inFlight: Promise<CurrentUser | null> | null = null;

export function fetchCurrentUser(): Promise<CurrentUser | null> {
  if (!inFlight) {
    inFlight = fetch('/api/auth/me')
      .then((res) => (res.ok ? (res.json() as Promise<CurrentUser>) : null))
      .catch(() => null)
      .then((data) => {
        if (!data) inFlight = null;
        return data;
      });
  }
  return inFlight;
}

/** Drop the cache — call after sign-in or sign-out changes who is logged in. */
export function clearCurrentUser() {
  inFlight = null;
}
