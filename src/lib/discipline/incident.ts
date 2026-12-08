/**
 * Discipline register (2026-12-08) — shared types and input validation for
 * /api/employees/discipline. Incidents count in the appraisal's Attendance &
 * Conduct part (src/lib/performance/attendanceConduct.ts) by severity.
 */

import { z } from 'zod';

export const INCIDENT_TYPES = [
  { value: 'LATE_HABIT', label: 'Habitual late coming' },
  { value: 'ABSENCE_WITHOUT_NOTICE', label: 'Absence without notice' },
  { value: 'MISCONDUCT', label: 'Misconduct / behaviour' },
  { value: 'SAFETY_BREACH', label: 'Safety rule breach' },
  { value: 'INSUBORDINATION', label: 'Insubordination' },
  { value: 'QUALITY_NEGLIGENCE', label: 'Quality negligence' },
  { value: 'OTHER', label: 'Other' },
] as const;

export const SEVERITY_OPTIONS = [
  { value: 'MINOR', label: 'Minor' },
  { value: 'MAJOR', label: 'Major' },
  { value: 'SEVERE', label: 'Severe' },
] as const;

export const ACTIONS = [
  { value: 'NONE', label: 'No action yet' },
  { value: 'VERBAL', label: 'Verbal warning' },
  { value: 'WARNING', label: 'Warning letter' },
  { value: 'SHOW_CAUSE', label: 'Show cause notice' },
  { value: 'SUSPENSION', label: 'Suspension' },
  { value: 'OTHER', label: 'Other' },
] as const;

export const INCIDENT_STATUSES = ['OPEN', 'CLOSED', 'WITHDRAWN'] as const;

const values = <T extends readonly { value: string }[]>(a: T) => a.map((x) => x.value) as [T[number]['value'], ...T[number]['value'][]];

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date');

export const incidentCreateSchema = z.object({
  employeeId: z.coerce.number().int().positive(),
  incidentDate: dateStr,
  incidentType: z.enum(values(INCIDENT_TYPES)),
  severity: z.enum(values(SEVERITY_OPTIONS)),
  description: z.string().trim().min(3, 'Describe what happened').max(1000),
  actionTaken: z.enum(values(ACTIONS)).default('NONE'),
  letterId: z.coerce.number().int().positive().nullable().optional(),
});

export const incidentUpdateSchema = incidentCreateSchema.omit({ employeeId: true }).partial().extend({
  status: z.enum(INCIDENT_STATUSES).optional(),
  closingNote: z.string().trim().max(500).nullable().optional(),
});

/** A date-only string stored as UTC midnight (the column is @db.Date). */
export const toDateOnly = (s: string) => new Date(`${s}T00:00:00.000Z`);
