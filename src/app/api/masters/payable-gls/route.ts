/**
 * GET /api/masters/payable-gls — this company's Salary JV ledger mapping:
 *      fixed-key → GL code/name rows (CompanyPayableGl), merged over the full
 *      key vocabulary so unmapped keys render as blank rows to fill in.
 * PUT { rows: [{ key, glCode, glName }] } — upsert the mapping (blank glCode
 *      deletes the row so a key can be un-mapped).
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { audit } from '@/lib/platform/audit/service';

// Fixed key vocabulary — the JV export maps each computed bucket to one of
// these. Labels mirror the KUN COPY-TABLE sheet's GL names.
export const PAYABLE_GL_KEYS = [
  { key: 'SALARY_EXPENSE', label: 'Salary expense (default Dr)' },
  { key: 'EMPLOYER_PF', label: 'Employer PF expense (Dr)' },
  { key: 'EMPLOYER_ESI', label: 'Employer ESI expense (Dr)' },
  { key: 'PF_PAYABLE', label: 'PF payable (Cr)' },
  { key: 'ESI_PAYABLE', label: 'ESI payable (Cr)' },
  { key: 'PT_PAYABLE', label: 'Professional tax payable (Cr)' },
  { key: 'TDS_PAYABLE', label: 'TDS on salary payable (Cr)' },
  { key: 'OTHER_DEDUCTIONS', label: 'Other deductions payable (Cr)' },
  { key: 'NET_SALARY', label: 'Net salaries & wages payable (Cr)' },
  { key: 'ROUND_OFF', label: 'Round off' },
] as const;
export type PayableGlKey = (typeof PAYABLE_GL_KEYS)[number]['key'];

const putSchema = z.object({
  rows: z.array(z.object({
    key: z.string().trim().min(1).max(40),
    glCode: z.string().trim().max(30),
    glName: z.string().trim().max(150),
  })).max(PAYABLE_GL_KEYS.length),
});

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const rows = await prisma.companyPayableGl.findMany({ where: { companyId: scope.companyId } });
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return NextResponse.json({
    data: PAYABLE_GL_KEYS.map((k) => ({
      key: k.key,
      label: k.label,
      glCode: byKey.get(k.key)?.glCode ?? '',
      glName: byKey.get(k.key)?.glName ?? '',
    })),
  });
}

export async function PUT(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = putSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const validKeys = new Set<string>(PAYABLE_GL_KEYS.map((k) => k.key));
  const bad = parsed.data.rows.filter((r) => !validKeys.has(r.key));
  if (bad.length) {
    return NextResponse.json({ error: `Unknown keys: ${bad.map((b) => b.key).join(', ')}` }, { status: 400 });
  }

  await prisma.$transaction(async (tx) => {
    for (const r of parsed.data.rows) {
      if (!r.glCode) {
        await tx.companyPayableGl.deleteMany({ where: { companyId: scope.companyId, key: r.key } });
      } else {
        await tx.companyPayableGl.upsert({
          where: { companyId_key: { companyId: scope.companyId, key: r.key } },
          create: { companyId: scope.companyId, key: r.key, glCode: r.glCode, glName: r.glName || r.key },
          update: { glCode: r.glCode, glName: r.glName || r.key },
        });
      }
    }
  });
  await audit({
    companyId: scope.companyId,
    entityType: 'CompanyPayableGl',
    entityId: 0,
    entityRef: 'salary-jv-mapping',
    action: 'UPDATE',
    actor: { userId: Number(request.headers.get('x-user-id')) || null },
    after: parsed.data.rows,
  });
  return NextResponse.json({ saved: parsed.data.rows.length });
}
