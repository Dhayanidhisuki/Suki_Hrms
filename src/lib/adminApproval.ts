/**
 * Admin acting on a reporting manager's behalf (user decision 2026-11-26): a
 * Company Admin / super admin may approve or reject at the Reporting Manager
 * stage of any approval flow. Stages given to HR, another role or a named person
 * are not opened by this. Every caller must also check the request belongs to the
 * caller's company and refuse self-approval (src/lib/selfApproval.ts).
 *
 * Same rule as isAdminCaller (approvalFlowAccess.ts), kept here without its
 * imports so the approval engine can use it.
 */
export const isAdminRequest = (request: { headers: Headers }): boolean =>
  request.headers.get('x-is-superadmin') === 'true' || request.headers.get('x-role-code') === 'company-admin';
