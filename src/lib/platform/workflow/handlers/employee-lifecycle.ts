/**
 * Employee lifecycle request handlers (Employees > Lifecycle > Transfer /
 * Promotion / Designation Change) — module wiring for the generic workflow
 * engine (BRD Part A §6-§11).
 *
 * A lifecycle request carries the intended JobChange fields in payloadJson.
 * On final approval the handler applies it through the same changeJob() the
 * direct POST /api/employees/[id]/lifecycle/job-change route uses, so the
 * dated job row lands identically whether HR applies it directly or it goes
 * through manager → HR approval. changeReference is set to the requestNo so
 * the JobInfo row points back to the request that created it.
 *
 * Registration is import-time — engine.ts imports this module so the
 * handlers exist whenever a request type resolves one of these handlerKeys.
 */

import { prisma } from '@/lib/prisma';
import { registerWorkflowHandler } from '../registry';
import type { WorkflowRequestView } from '../types';
import { jobChangeSchema, type JobChangeReason } from '@/lib/validations/employee-master';
import { changeJob, JobChangeError, type JobChangeFields } from '@/lib/employee/resolveJob';
import { gradeMatchesDesignation } from '@/lib/masters/gradeDesignation';

/** The fields a request of each lifecycle type is allowed to touch. */
const TYPE_FIELDS: Record<string, readonly string[]> = {
  transfer: [
    'departmentId', 'subDepartmentId', 'unitId', 'locationId', 'costCentreId',
    'shiftMasterId', 'reportingManagerId', 'secondReportingManagerId',
  ],
  promotion: ['designationId', 'gradeId', 'levelId'],
  'designation-change': ['designationId', 'gradeId', 'levelId'],
};

const CHANGE_REASON: Record<string, JobChangeReason> = {
  transfer: 'TRANSFER',
  promotion: 'PROMOTION',
  'designation-change': 'DESIGNATION_CHANGE',
};

function lastApproverUserId(req: WorkflowRequestView): number | null {
  const last = [...(req.actions ?? [])].reverse().find((a) => a.verb === 'Approve');
  return last?.actorUserId ?? null;
}

/** Mirrors the existence checks in the direct job-change route. */
async function validateRefs(payload: Record<string, unknown>, companyId: number): Promise<string[]> {
  const errors: string[] = [];
  if (payload.locationId) {
    const loc = await prisma.location.findFirst({ where: { id: Number(payload.locationId), companyId, deletedAt: null, isActive: true }, select: { id: true } });
    if (!loc) errors.push('Location not found or inactive');
  }
  if (payload.costCentreId) {
    const cc = await prisma.costCentre.findFirst({ where: { id: Number(payload.costCentreId), companyId, deletedAt: null, isActive: true }, select: { id: true } });
    if (!cc) errors.push('Cost centre not found or inactive');
  }
  if (payload.unitId) {
    const unit = await prisma.unit.findFirst({ where: { id: Number(payload.unitId), companyId, deletedAt: null }, select: { id: true } });
    if (!unit) errors.push('Unit not found');
  }
  if (payload.gradeId && payload.designationId) {
    const ok = await gradeMatchesDesignation(Number(payload.gradeId), Number(payload.designationId));
    if (!ok) errors.push('Grade does not belong to the selected designation');
  }
  if (payload.levelId && payload.gradeId) {
    const level = await prisma.level.findFirst({ where: { id: Number(payload.levelId), deletedAt: null }, select: { gradeId: true } });
    if (level?.gradeId && level.gradeId !== Number(payload.gradeId)) {
      errors.push('Level does not belong to the selected grade');
    }
  }
  return errors;
}

function makeLifecycleHandler(type: keyof typeof TYPE_FIELDS) {
  const allowed = TYPE_FIELDS[type];
  const reason = CHANGE_REASON[type];
  return {
    async validate(req: WorkflowRequestView) {
      const raw = (req.payload ?? {}) as Record<string, unknown>;
      const parsed = jobChangeSchema.safeParse({ ...raw, changeReason: reason });
      if (!parsed.success) {
        return { ok: false as const, errors: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) };
      }
      const body = parsed.data;
      const touched = allowed.filter((k) => body[k as keyof typeof body] !== undefined && body[k as keyof typeof body] !== null);
      if (touched.length === 0) {
        return { ok: false as const, errors: [`A ${type} request must change at least one of: ${allowed.join(', ')}`] };
      }
      const errors = await validateRefs(body as Record<string, unknown>, req.companyId);
      return errors.length ? { ok: false as const, errors } : { ok: true as const };
    },

    async onApproved(req: WorkflowRequestView) {
      const body = jobChangeSchema.parse({ ...(req.payload as Record<string, unknown>), changeReason: reason });
      const employeeId = req.subjectEmpId ?? req.sourceEntityId;

      const changes: JobChangeFields = {};
      for (const key of allowed) {
        const v = body[key as keyof typeof body];
        if (v !== undefined && v !== null && key !== 'reportingManagerId' && key !== 'secondReportingManagerId') {
          (changes as Record<string, unknown>)[key] = v;
        }
      }
      const reporting =
        body.reportingManagerId !== undefined || body.secondReportingManagerId !== undefined
          ? {
              ...(body.reportingManagerId !== undefined ? { primaryManagerId: body.reportingManagerId } : {}),
              ...(body.secondReportingManagerId !== undefined ? { secondaryManagerId: body.secondReportingManagerId } : {}),
            }
          : undefined;

      try {
        await changeJob({
          companyId: req.companyId,
          employeeId,
          effectiveFrom: body.effectiveFrom,
          changeReason: reason,
          changeReference: req.requestNo,
          changes,
          reporting,
          // The workflow already carried manager + HR approval — treat the
          // apply as an admin action so the §15.1 back-dating allowance
          // matches what the direct HR route permits.
          actor: { userId: lastApproverUserId(req), source: 'user' },
          isAdmin: true,
          remarks: body.remarks ?? null,
        });
      } catch (err) {
        if (err instanceof JobChangeError) throw new Error(err.message);
        throw err;
      }
    },
  };
}

registerWorkflowHandler('employee.lifecycle.transfer', makeLifecycleHandler('transfer'));
registerWorkflowHandler('employee.lifecycle.promotion', makeLifecycleHandler('promotion'));
registerWorkflowHandler('employee.lifecycle.designation-change', makeLifecycleHandler('designation-change'));
