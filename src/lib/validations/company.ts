/**
 * Zod validation schema for the Company master.
 * Same shape as the simple masters (code + name + description + isActive).
 */

import { z } from 'zod';

const loginLimitField = z.preprocess(
  (v) => (v === '' || v === null ? null : v),
  z.coerce.number().int().min(0).max(100000).nullable()
).optional();

export const companySchema = z.object({
  code: z.string().min(1).max(20),
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional().nullable(),
  // Registered address + contact — printed on the letterhead of every
  // generated document. Optional so existing companies stay valid.
  addressLine1: z.string().max(150).optional().nullable(),
  addressLine2: z.string().max(150).optional().nullable(),
  city: z.string().max(60).optional().nullable(),
  state: z.string().max(60).optional().nullable(),
  pincode: z.string().max(10).optional().nullable(),
  phone: z.string().max(30).optional().nullable(),
  email: z.string().max(120).optional().nullable(),
  isActive: z.boolean().default(true),
  // Which attendance capture methods this company allows to contribute.
  // Biometric/app default on (existing companies already run on one or
  // both today); hrms is a new capability, default off.
  biometricSyncEnabled: z.boolean().default(true),
  appSyncEnabled: z.boolean().default(true),
  hrmsAttendancePunchEnabled: z.boolean().default(false),
  // Login limits (2026-11-23): blank / null = no limit; left out = unchanged
  // (the status and attendance-source toggles don't send them).
  webLoginLimit: loginLimitField,
  appLoginLimit: loginLimitField,
});
