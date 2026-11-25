/**
 * POST /api/masters/cost-structure/assign
 *   { employeeIds[], effectiveFrom, costCentreId?, projects?: [{ projectId, contributionPercent }], effectiveTo? }
 *
 * Tags several employees to a cost centre and / or projects at once. Each
 * employee is its own transaction — all of their changes save, or none do —
 * and the response lists the outcome per employee.
 *
 * Same rules as the one-by-one screens: the cost centre goes through
 * changeJob (dated job history, back-dating limits), the projects through
 * assertAssignmentAllowed (no overlap, never above 100%). No notification is
 * raised: the per-employee "job changed" message would reach managers and HR
 * once for every person in the batch.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { scopeContextFromHeaders, visibleEmployeeWhere } from '@/lib/employee/scope';
import { changeJob, JobChangeError } from '@/lib/employee/resolveJob';
import { AssignmentRuleError, assertAssignmentAllowed } from '@/lib/project-assignments';
import { audit } from '@/lib/platform/audit/service';
import { safeErrorMessage } from '@/lib/safeError';

const ADMIN_ROLE_CODES = new Set(['company-admin', 'hr-admin', 'system-admin']);

const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD')
  .transform((s) => new Date(`${s}T00:00:00.000Z`))
  .refine((d) => !Number.isNaN(d.getTime()), 'Date is not valid');

const assignSchema = z
  .object({
    employeeIds: z.array(z.number().int().positive()).min(1, 'Select at least one employee').max(50),
    effectiveFrom: dateOnly,
    effectiveTo: dateOnly.nullish(),
    costCentreId: z.number().int().positive().nullish(),
    projects: z
      .array(z.object({ projectId: z.number().int().positive(), contributionPercent: z.number().gt(0).max(100) }))
      .max(20)
      .default([]),
  })
  .refine((v) => v.costCentreId != null || v.projects.length > 0, { message: 'Choose a cost centre or at least one project' })
  .refine((v) => new Set(v.projects.map((p) => p.projectId)).size === v.projects.length, { message: 'A project is listed twice' })
  .refine((v) => v.projects.reduce((s, p) => s + p.contributionPercent, 0) <= 100.005, { message: 'Projects cannot total more than 100%' })
  .refine((v) => !v.effectiveTo || v.effectiveTo >= v.effectiveFrom, { message: 'Project end date must be on or after the start date' });

export async function POST(request: NextRequest) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;

  const parsed = assignSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Validation failed' }, { status: 400 });
  }
  const { effectiveFrom, effectiveTo, costCentreId, projects } = parsed.data;
  const employeeIds = [...new Set(parsed.data.employeeIds)];

  // Each part needs the right its own screen needs: projects the Masters one…
  if (projects.length > 0) {
    const permErr = await checkMasterPermission(request);
    if (permErr) return permErr;
  }
  // …a cost centre the one Employee → Job History → Record Job Change needs.
  if (costCentreId != null) {
    const jobErr = await checkSpecificPermission(request, 'employee.edit');
    if (jobErr) return jobErr;
    const cc = await prisma.costCentre.findFirst({
      where: { id: costCentreId, companyId, deletedAt: null, isActive: true },
      select: { id: true },
    });
    if (!cc) return NextResponse.json({ error: 'Cost centre not found or inactive' }, { status: 400 });
  }

  const ctx = scopeContextFromHeaders(request.headers);
  const visible = await visibleEmployeeWhere(ctx.userId, companyId, { isSuperAdmin: ctx.isSuperAdmin });
  const employees = await prisma.employee.findMany({
    where: { AND: [{ id: { in: employeeIds }, companyId, deletedAt: null }, visible] },
    select: {
      id: true,
      isActive: true,
      jobInfos: { where: { effectiveTo: null }, orderBy: { effectiveFrom: 'desc' }, take: 1, select: { costCentreId: true } },
    },
  });
  const byId = new Map(employees.map((e) => [e.id, e]));

  const actorUserId = ctx.userId || null;
  const isAdmin = ctx.isSuperAdmin || ADMIN_ROLE_CODES.has(request.headers.get('x-role-code') ?? '');
  const results: { employeeId: number; ok: boolean; message: string | null }[] = [];

  for (const employeeId of employeeIds) {
    const employee = byId.get(employeeId);
    const alreadyThere = costCentreId != null && employee?.jobInfos[0]?.costCentreId === costCentreId;
    if (alreadyThere && projects.length === 0) {
      results.push({ employeeId, ok: true, message: 'Already in this cost centre' });
      continue;
    }
    if (!employee?.isActive) {
      results.push({ employeeId, ok: false, message: 'Employee not found or inactive' });
      continue;
    }
    try {
      await prisma.$transaction(async (tx) => {
        if (costCentreId != null && !alreadyThere) {
          await changeJob(
            {
              companyId,
              employeeId,
              effectiveFrom,
              changeReason: 'POLICY',
              changeReference: 'Cost centre',
              changes: { costCentreId },
              actor: { userId: actorUserId, source: 'user' },
              isAdmin,
              remarks: 'Assigned from Masters > Cost Centres & Projects',
            },
            tx
          );
        }
        for (const p of projects) {
          const row = {
            projectId: p.projectId,
            employeeId,
            contributionPercent: p.contributionPercent,
            effectiveFrom,
            effectiveTo: effectiveTo ?? null,
          };
          await assertAssignmentAllowed(tx, { companyId, ...row });
          const created = await tx.projectAssignment.create({ data: { companyId, ...row } });
          await audit(
            {
              companyId,
              entityType: 'ProjectAssignment',
              entityId: created.id,
              entityRef: `employee:${employeeId}`,
              action: 'CREATE',
              actor: { userId: actorUserId },
              after: created,
            },
            tx
          );
        }
      });
      results.push({ employeeId, ok: true, message: null });
    } catch (err) {
      const known = err instanceof JobChangeError || err instanceof AssignmentRuleError;
      results.push({ employeeId, ok: false, message: known ? err.message : safeErrorMessage(err, 'Could not save') });
    }
  }

  return NextResponse.json({ results });
}
