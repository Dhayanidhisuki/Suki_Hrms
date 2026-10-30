/**
 * ESS self-edit — the four list-type sections (education, experience,
 * dependents, skills) share one route pair; this maps the URL `kind` to the
 * Prisma delegate, the same validation schema the admin routes use, and the
 * label field written to the activity log.
 */

import type { Prisma } from '@prisma/client';
import type { ZodType } from 'zod';
import { dependentSchema, educationSchema, experienceSchema, skillSchema } from '@/lib/validations/employee';

export type RecordKind = 'education' | 'experience' | 'dependents' | 'skills';

export interface RecordDelegate {
  findFirst(args: { where: { id: number; employeeId: number } }): Promise<({ id: number } & Record<string, unknown>) | null>;
  create(args: { data: Record<string, unknown> }): Promise<{ id: number } & Record<string, unknown>>;
  update(args: { where: { id: number }; data: Record<string, unknown> }): Promise<unknown>;
  delete(args: { where: { id: number } }): Promise<unknown>;
}

export interface RecordConfig {
  schema: ZodType;
  /** Field shown in the activity log. */
  label: string;
  delegate(tx: Prisma.TransactionClient): RecordDelegate;
}

// evaluatedBy on a skill is an assessor's entry, not the employee's.
const essSkillSchema = skillSchema.omit({ evaluatedBy: true });

export const RECORD_KINDS: Record<RecordKind, RecordConfig> = {
  education: { schema: educationSchema, label: 'qualification', delegate: (tx) => tx.employeeEducation as unknown as RecordDelegate },
  experience: { schema: experienceSchema, label: 'companyName', delegate: (tx) => tx.employeeExperience as unknown as RecordDelegate },
  dependents: { schema: dependentSchema, label: 'name', delegate: (tx) => tx.employeeDependent as unknown as RecordDelegate },
  skills: { schema: essSkillSchema, label: 'skillName', delegate: (tx) => tx.employeeSkill as unknown as RecordDelegate },
};

export function recordConfig(kind: string): RecordConfig | null {
  return Object.prototype.hasOwnProperty.call(RECORD_KINDS, kind) ? RECORD_KINDS[kind as RecordKind] : null;
}
