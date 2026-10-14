/**
 * Zod validation schemas for the User master (Administration > User & Access).
 */

import { z } from 'zod';

// Security gate logins only — which VisitorGate this login works at. The
// route decides whether it is required (role = security) or dropped (any
// other role); "" from an empty select counts as "not chosen".
const gateIdField = z.preprocess(
  (v) => (v === '' || v === undefined ? null : v),
  z.coerce.number().int().positive().nullable()
).optional();

export const userCreateSchema = z.object({
  email: z.string().email().max(100),
  password: z.string().min(6).max(72),
  roleId: z.number().int().positive(),
  isActive: z.boolean().default(true),
  // Optional — links this account to an Employee (Admin > Users > Add
  // User's Employee ID picker). The server derives loginId from the
  // employee's own employeeCode; it never trusts a client-supplied loginId.
  employeeId: z.coerce.number().int().positive().optional(),
  gateId: gateIdField,
});

export const userUpdateSchema = z.object({
  email: z.string().email().max(100),
  roleId: z.number().int().positive(),
  isActive: z.boolean().default(true),
  // Non-empty only when the caller wants to change the password.
  password: z.string().min(6).max(72).optional().or(z.literal('')),
  gateId: gateIdField,
});
