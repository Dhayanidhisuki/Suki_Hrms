/** Request bodies of the Salary Revision bulk-upload routes (2026-11-26). */

import { z } from 'zod';
import { MAX_BULK_ROWS } from '@/lib/payroll/revisionBulkTypes';

export const bulkRowInputSchema = z.object({
  key: z.string().min(1).max(40),
  row: z.number().int().min(0),
  empId: z.string().max(40),
  name: z.string().max(200).optional(),
  fileCurrentGross: z.number().finite().nullable().optional(),
  revisionType: z.union([z.literal(''), z.enum(['ANNUAL_INCREMENT', 'PROMOTION', 'SPECIAL'])]),
  method: z.enum(['PERCENTAGE', 'FIXED_AMOUNT', 'REVISED_GROSS']).nullable(),
  value: z.number().finite().nullable(),
  effectiveFrom: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
  remarks: z.string().max(500),
  components: z.array(z.object({ salaryComponentId: z.number().int().positive(), revisedAmount: z.number().finite() })).max(100).optional(),
  readErrors: z.array(z.string().max(300)).max(10).optional(),
});

export const bulkCheckSchema = z.object({ rows: z.array(bulkRowInputSchema).min(1).max(MAX_BULK_ROWS) });
export const bulkCreateSchema = bulkCheckSchema.extend({ submit: z.boolean() });
export const bulkProblemsSchema = z.object({
  rows: z
    .array(
      bulkRowInputSchema.extend({
        employeeName: z.string().max(200).optional(),
        department: z.string().max(200).optional(),
        designation: z.string().max(200).optional(),
        currentGross: z.number().finite().nullable().optional(),
        problems: z.string().max(2000),
      }),
    )
    .min(1)
    .max(MAX_BULK_ROWS),
});
