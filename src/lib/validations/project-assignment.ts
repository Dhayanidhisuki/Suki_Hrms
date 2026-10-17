/**
 * Zod schema for an effective-dated employee ↔ project assignment
 * (ProjectAssignment). One source of truth for both entry points:
 *   - Masters → Projects → Assign   (projectId comes from the URL)
 *   - Employee profile → Projects   (employeeId comes from the URL)
 * Each route omits the id its URL already supplies.
 */

import { z } from 'zod';

const optionalText = (max: number) =>
  z.preprocess((v) => (v === '' || v === undefined ? null : v), z.string().trim().max(max).nullable());

const optionalDate = z.preprocess(
  (v) => (v === '' || v === undefined ? null : v),
  z.coerce.date().nullable()
);

const assignmentFields = {
  contributionPercent: z.coerce
    .number()
    .gt(0, 'Contribution must be more than 0%')
    .max(100, 'Contribution cannot exceed 100%'),
  effectiveFrom: z.coerce.date(),
  effectiveTo: optionalDate,
  batchName: optionalText(100),
  remarks: optionalText(500),
};

const dateOrder = {
  check: (v: { effectiveFrom: Date; effectiveTo: Date | null }) => v.effectiveTo === null || v.effectiveTo >= v.effectiveFrom,
  opts: { message: 'Effective To must be on or after Effective From', path: ['effectiveTo'] },
};

const employeeId = z.coerce.number().int().positive();
const projectId = z.coerce.number().int().positive();

/** Full record (both ids) — for unit tests and any caller that has both. */
export const projectAssignmentSchema = z
  .object({ employeeId, projectId, ...assignmentFields })
  .refine(dateOrder.check, dateOrder.opts);

/** Body accepted by /api/masters/projects/[id]/assignments — project is the URL. */
export const projectSideAssignmentSchema = z
  .object({ employeeId, ...assignmentFields })
  .refine(dateOrder.check, dateOrder.opts);

/** Body accepted by /api/employees/[id]/projects — employee is the URL. */
export const employeeSideAssignmentSchema = z
  .object({ projectId, ...assignmentFields })
  .refine(dateOrder.check, dateOrder.opts);

export type ProjectAssignmentInput = z.infer<typeof projectAssignmentSchema>;
