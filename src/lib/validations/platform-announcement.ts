/**
 * Zod schemas for Announcements (employee-portal circulars).
 *
 * `status` is deliberately absent from both schemas: an announcement moves
 * DRAFT → PUBLISHED → ARCHIVED through its own endpoints, never by a client
 * posting a status string.
 */

import { z } from 'zod';

export const ANNOUNCEMENT_CATEGORIES = [
  'POLICY',
  'CIRCULAR',
  'GENERAL',
  'BIRTHDAY',
  'ASSET',
  'CAMPAIGN',
  'ANNIVERSARY',
  'HOLIDAY',
  'WELCOME',
  'URGENT',
] as const;
export const ANNOUNCEMENT_PRIORITIES = ['NORMAL', 'IMPORTANT'] as const;
export const ANNOUNCEMENT_AUDIENCE_SCOPES = ['DEPARTMENT', 'SUB_DEPARTMENT', 'DESIGNATION', 'EMPLOYEE_TYPE', 'UNIT'] as const;
/** NONE | REQUESTED (banner + reminders) | REQUIRED (full screen at login until agreed). */
export const ANNOUNCEMENT_ACK_MODES = ['NONE', 'REQUESTED', 'REQUIRED'] as const;

const translation = z.object({
  title: z.string().trim().max(200).optional(),
  body: z.string().trim().max(20000).optional(),
  ackText: z.string().trim().max(1000).optional(),
});

const announcementBaseObject = z.object({
  title: z.string().trim().min(3).max(200),
  body: z.string().trim().min(1),
  category: z.enum(ANNOUNCEMENT_CATEGORIES).default('GENERAL'),
  priority: z.enum(ANNOUNCEMENT_PRIORITIES).default('NORMAL'),
  // ISO date-time; null clears an existing expiry.
  expiresAt: z.string().datetime().nullable().optional(),
  // ISO date-time; when set, the announcement scheduler auto-publishes this
  // DRAFT at that moment instead of waiting for a manual Publish click.
  // null/omitted clears scheduling (publish manually, whenever).
  scheduledAt: z.string().datetime().nullable().optional(),
  // null/omitted = every active employee of the company (today's behavior).
  audienceScopeType: z.enum(ANNOUNCEMENT_AUDIENCE_SCOPES).nullable().optional(),
  // Master `code` values the scope targets; required (non-empty) whenever
  // audienceScopeType is set.
  audienceScopeValues: z.array(z.string().trim().min(1)).optional(),
  // Acknowledgement (2026-12-12).
  ackMode: z.enum(ANNOUNCEMENT_ACK_MODES).default('NONE'),
  // The line the employee ticks; blank = "I have read and understood <title> and agree to follow it."
  ackText: z.string().trim().max(1000).nullable().optional(),
  // ISO date-time; null clears it.
  ackDueAt: z.string().datetime().nullable().optional(),
  // Other languages, keyed by code (ta, hi).
  translations: z.object({ ta: translation.optional(), hi: translation.optional() }).optional(),
});

const audienceRefine = (data: { audienceScopeType?: string | null; audienceScopeValues?: string[] }) =>
  !data.audienceScopeType || (data.audienceScopeValues != null && data.audienceScopeValues.length > 0);
const audienceRefineOpts = {
  message: 'Select at least one value for the chosen audience scope',
  path: ['audienceScopeValues'] as PropertyKey[],
};

const scheduledAtRefine = (data: { scheduledAt?: string | null }) =>
  !data.scheduledAt || new Date(data.scheduledAt).getTime() > Date.now();
const scheduledAtRefineOpts = {
  message: 'Schedule a time in the future',
  path: ['scheduledAt'] as PropertyKey[],
};

export const announcementCreateSchema = announcementBaseObject
  .refine(audienceRefine, audienceRefineOpts)
  .refine(scheduledAtRefine, scheduledAtRefineOpts);
export const announcementUpdateSchema = announcementBaseObject
  .partial()
  .refine(audienceRefine, audienceRefineOpts)
  .refine(scheduledAtRefine, scheduledAtRefineOpts);
