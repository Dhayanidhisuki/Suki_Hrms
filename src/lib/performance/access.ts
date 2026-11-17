/**
 * Who may touch whose goals — BRD §29 role matrix, narrowed to the goal
 * setting phase.
 *
 *   HR/Admin        — anyone in the company (holds employee.edit)
 *   Reporting mgr   — their own direct reports
 *   Employee        — their own goal set, view + accept/return only
 *
 * Employee.userId is unique, so the acting employee resolves straight from
 * the x-user-id header the proxy injects off the verified JWT.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { hasPermission } from '@/lib/rbac';

export type GoalActor = {
  userId: number;
  /** The acting user's own employee row, if their login is linked to one. */
  employeeId: number | null;
  isHr: boolean;
};

export async function resolveActor(request: NextRequest, companyId: number): Promise<GoalActor | null> {
  const rawUser = request.headers.get('x-user-id');
  const rawRole = request.headers.get('x-role-id');
  if (!rawUser || !rawRole) return null;

  const userId = Number(rawUser);
  const self = await prisma.employee.findFirst({
    where: { userId, companyId },
    select: { id: true },
  });
  const isHr = await hasPermission(Number(rawRole), { module: 'employee', action: 'edit' });

  return { userId, employeeId: self?.id ?? null, isHr };
}

/**
 * True when the actor may build/edit/submit goals for this employee.
 * Managers are matched on either reporting line — BRD §20's two-level
 * appraisal makes the second manager a legitimate goal owner too.
 */
export async function canManageGoalsFor(actor: GoalActor, companyId: number, employeeId: number): Promise<boolean> {
  if (actor.isHr) return true;
  if (actor.employeeId == null) return false;

  const report = await prisma.employee.findFirst({
    where: {
      id: employeeId,
      companyId,
      OR: [{ reportingManagerId: actor.employeeId }, { secondReportingManagerId: actor.employeeId }],
    },
    select: { id: true },
  });
  return report != null;
}

/** True when the actor is the employee the goal set belongs to. */
export function isGoalOwner(actor: GoalActor, employeeId: number): boolean {
  return actor.employeeId != null && actor.employeeId === employeeId;
}

/**
 * Assessment-stage actors (BRD §20 two-level appraisal): the Manager stage
 * is the employee's direct (Level 1) reporting manager or HR; the Reviewer
 * stage — only reached on the SELF_MANAGER_REVIEWER_HR chain — is
 * specifically the Level 2 manager, not "any manager", so the same person
 * cannot rate a report twice under two different hats.
 */
export async function isLevel1ManagerFor(actor: GoalActor, companyId: number, employeeId: number): Promise<boolean> {
  if (actor.isHr) return true;
  if (actor.employeeId == null) return false;
  const report = await prisma.employee.findFirst({
    where: { id: employeeId, companyId, reportingManagerId: actor.employeeId },
    select: { id: true },
  });
  return report != null;
}

export async function isLevel2ManagerFor(actor: GoalActor, companyId: number, employeeId: number): Promise<boolean> {
  if (actor.isHr) return true;
  if (actor.employeeId == null) return false;
  const report = await prisma.employee.findFirst({
    where: { id: employeeId, companyId, secondReportingManagerId: actor.employeeId },
    select: { id: true },
  });
  return report != null;
}

/**
 * Employee ids a non-HR actor may see goal data for: themselves plus anyone
 * reporting to them on either line. `null` means no filter is needed — HR
 * sees the whole company. Shared by every route that lists or summarizes
 * goal data across employees, so they all apply identical scoping.
 */
export async function scopedEmployeeIds(actor: GoalActor, companyId: number): Promise<number[] | null> {
  if (actor.isHr) return null;

  const reports = await prisma.employee.findMany({
    where: {
      companyId,
      OR: [{ reportingManagerId: actor.employeeId }, { secondReportingManagerId: actor.employeeId }],
    },
    select: { id: true },
  });
  return [...reports.map((r) => r.id), actor.employeeId ?? -1];
}

/**
 * Route guard for HR-only Performance writes (setup screens, KPI library,
 * calibration). Returns a 401/403 response to send back, or null when the
 * caller's role holds employee.edit — the same rule `GoalActor.isHr` uses.
 * Named check…Permission so tests/security/route-coverage.test.ts sees an
 * explicit check in every route that calls it.
 */
export async function checkPerformanceHrPermission(request: NextRequest): Promise<NextResponse | null> {
  const rawUser = request.headers.get('x-user-id');
  const rawRole = request.headers.get('x-role-id');
  if (!rawUser || !rawRole) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  const ok = await hasPermission(Number(rawRole), { module: 'employee', action: 'edit' });
  return ok ? null : NextResponse.json({ error: 'Forbidden — HR only' }, { status: 403 });
}

/**
 * Route guard for Performance screens any signed-in employee / manager may
 * call (KPI tracking): only checks the request is authenticated. Each route
 * then scopes rows to the caller with canManageGoalsFor / scopedEmployeeIds.
 */
export async function checkPerformanceUserPermission(request: NextRequest): Promise<NextResponse | null> {
  if (!request.headers.get('x-user-id') || !request.headers.get('x-role-id')) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }
  return null;
}
