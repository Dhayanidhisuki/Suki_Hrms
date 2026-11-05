/**
 * Server half of the Recruitment role table: works out the caller's role from
 * the headers the proxy sets, and refuses a request the role may not make.
 */

import { NextRequest, NextResponse } from 'next/server';
import { hasPermission } from '@/lib/rbac';
import { CAN, resolveRecruitmentRole, type RecruitmentCan, type RecruitmentRole } from './access-rules';

/** Can this role change Recruitment data at all? Also used by the proxy. */
export async function roleCanEditRecruitment(roleId: number): Promise<boolean> {
  const [employeeEdit, employeeCreate, mastersEdit] = await Promise.all([
    hasPermission(roleId, { module: 'employee', action: 'edit' }),
    hasPermission(roleId, { module: 'employee', action: 'create' }),
    hasPermission(roleId, { module: 'masters', action: 'edit' }),
  ]);
  return employeeEdit || employeeCreate || mastersEdit;
}

export async function recruitmentRole(request: NextRequest): Promise<RecruitmentRole> {
  const isSuperAdmin = request.headers.get('x-is-superadmin') === 'true';
  const roleCode = request.headers.get('x-role-code');
  const roleId = Number(request.headers.get('x-role-id')) || null;
  const interviewerOnly = request.headers.get('x-interviewer-only') === '1';
  const canEdit = !isSuperAdmin && !interviewerOnly && roleId ? await roleCanEditRecruitment(roleId) : false;
  return resolveRecruitmentRole({ isSuperAdmin, roleCode, canEdit, interviewerOnly });
}

/** Returns a 403 response when the caller lacks `need`, otherwise null. */
export async function requireRecruitment(request: NextRequest, need: keyof RecruitmentCan, message: string): Promise<NextResponse | null> {
  const role = await recruitmentRole(request);
  return CAN[role][need] ? null : NextResponse.json({ error: message }, { status: 403 });
}
