/**
 * Zod validation schemas for the User master (Administration > User & Access).
 */

import { z } from 'zod';
import { passwordPolicyError } from '@/lib/passwordPolicy';
import { LOGIN_CHANNELS } from '@/lib/loginChannel';

// Login access (2026-11-23): Web and App / Web only / App only.
const loginChannelField = z.enum(LOGIN_CHANNELS).optional();

// One password rule everywhere (security audit 2026-11-07, L1).
const strongPassword = z.string().superRefine((v, ctx) => {
  const err = passwordPolicyError(v);
  if (err) ctx.addIssue({ code: 'custom', message: err });
});

// Security gate logins only — which VisitorGate this login works at. The
// route decides whether it is required (role = security) or dropped (any
// other role); "" from an empty select counts as "not chosen".
const gateIdField = z.preprocess(
  (v) => (v === '' || v === undefined ? null : v),
  z.coerce.number().int().positive().nullable()
).optional();

export const userCreateSchema = z.object({
  email: z.string().email().max(100),
  password: strongPassword,
  roleId: z.number().int().positive(),
  isActive: z.boolean().default(true),
  // Optional — links this account to an Employee (Admin > Users > Add
  // User's Employee ID picker). The server derives loginId from the
  // employee's own employeeCode; it never trusts a client-supplied loginId.
  employeeId: z.coerce.number().int().positive().optional(),
  gateId: gateIdField,
  loginChannel: loginChannelField,
});

export const userUpdateSchema = z.object({
  // Not format-checked here: logins created with an Emp ID as their email
  // (e.g. "NHB954") must stay editable. The route requires a valid email
  // only when the value is changed (isEmailFormat below).
  email: z.string().trim().min(1, 'Email is required').max(100),
  roleId: z.number().int().positive(),
  isActive: z.boolean().default(true),
  // Non-empty only when the caller wants to change the password.
  password: strongPassword.optional().or(z.literal('')),
  gateId: gateIdField,
  loginChannel: loginChannelField,
});

/** Same check as z.string().email(), for the route's "changed email" rule. */
export function isEmailFormat(v: string): boolean {
  return z.string().email().safeParse(v).success;
}

/** First readable message of a failed parse, e.g. "password: At least 8 characters". */
export function firstIssueMessage(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return 'Validation failed';
  const field = issue.path.join('.');
  return field ? `${field}: ${issue.message}` : issue.message;
}
