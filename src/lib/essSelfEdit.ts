/**
 * ESS self-edit — server helper. Every /api/ess/my-profile write route starts
 * with requireSelfEdit(): it resolves the caller's OWN employee from the
 * session (an employeeId is never read from the client) and checks the
 * company-level switch (Company.essSelfEditEnabled, default off).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { z, type ZodType } from 'zod';
import { findBlockedFields } from '@/lib/essSelfEditFields';

export interface SelfEditContext {
  employeeId: number;
  companyId: number;
  userId: number;
}

/**
 * Reads the switch defensively: until the column exists in the live DB the
 * query throws, and that must read as "off", not as a 500.
 */
export async function isSelfEditEnabled(companyId: number): Promise<boolean> {
  try {
    const c = await prisma.company.findUnique({ where: { id: companyId }, select: { essSelfEditEnabled: true } });
    return c?.essSelfEditEnabled === true;
  } catch {
    return false;
  }
}

/** Identity only (no switch check) — for the read-only GET. */
export async function resolveSelf(request: NextRequest): Promise<SelfEditContext | { error: NextResponse }> {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return { error: NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 }) };
  }
  const employeeId = await resolveOwnEmployeeId(userId);
  if (!employeeId) {
    return { error: NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 }) };
  }
  const companyId = Number(request.headers.get('x-company-id'));
  if (!companyId) {
    return { error: NextResponse.json({ error: 'Unauthorized — no company in session' }, { status: 401 }) };
  }
  return { employeeId, companyId, userId };
}

export async function requireSelfEdit(request: NextRequest): Promise<SelfEditContext | { error: NextResponse }> {
  const self = await resolveSelf(request);
  if ('error' in self) return self;
  if (!(await isSelfEditEnabled(self.companyId))) {
    return {
      error: NextResponse.json(
        { error: 'Profile editing is turned off by HR. Contact HR to update your details.' },
        { status: 403 },
      ),
    };
  }
  return self;
}

/**
 * Parses the JSON body: rejects HR-controlled fields (400), then validates
 * against `schema`. `raw` is returned so callers can use onlyPresent() and
 * avoid zod defaults overwriting fields the form never sent.
 */
export async function parseSelfEditBody<S extends ZodType>(
  request: NextRequest,
  schema: S,
): Promise<{ data: z.infer<S>; raw: Record<string, unknown> } | { error: NextResponse }> {
  const raw = await request.json().catch(() => null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: NextResponse.json({ error: 'Invalid request body' }, { status: 400 }) };
  }
  const blocked = findBlockedFields(raw);
  if (blocked.length > 0) {
    return {
      error: NextResponse.json(
        { error: `These fields can only be changed by HR: ${blocked.join(', ')}`, blocked },
        { status: 400 },
      ),
    };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return { error: NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 }) };
  }
  return { data: parsed.data, raw: raw as Record<string, unknown> };
}
