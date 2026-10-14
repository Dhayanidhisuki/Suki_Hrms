/**
 * Zod validation schema for the Role master (Administration > User & Access).
 * Same shape as the simple masters (code + name + description + isActive).
 */

import { z } from 'zod';

export const roleSchema = z.object({
  code: z.string().min(1).max(20),
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional().nullable(),
  isActive: z.boolean().default(true),
  // Admin > Roles: show the ESS Services menu for logins on this role.
  // Optional with no default: editing a role's name must not flip the switch.
  essServicesEnabled: z.boolean().optional(),
  // /ess/... hrefs hidden inside the Services menu for this role.
  essServicesHidden: z.array(z.string().max(100)).max(100).optional(),
});

export const rolePermissionsSchema = z.object({
  permissionIds: z.array(z.number().int().positive()),
});
