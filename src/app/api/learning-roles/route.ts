/**
 * Learning Roles master (Masters → Learning): who may ASSIGN training, REVIEW test
 * results and SIGN_OFF practicals — a login role (all employees), the reporting
 * manager (own team) or the department head (own department).
 * GET → { rules, roles, isDefault }   (no saved rules → the defaults, isDefault true)
 * PUT { rules: [{ action, who, roleId? }] } replaces the company's rules. HR / admin only.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, isLearningHrOrAdmin, auditLearning } from '@/lib/learning/shared';
import { cleanRoleRules, DEFAULT_ROLE_RULES } from '@/lib/learning/skillRules';
import { safeErrorMessage } from '@/lib/safeError';

async function companyRoles(companyId: number) {
  return prisma.role.findMany({ where: { companyId, isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, code: true } });
}

export async function GET(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const [rules, roles] = await Promise.all([
    prisma.learningRoleRule.findMany({ where: { companyId: auth.companyId }, select: { action: true, who: true, roleId: true } }),
    companyRoles(auth.companyId),
  ]);
  // HR-side roles (company-admin, hr-admin) keep every action unless a company narrows it.
  const hrRoles = roles.filter((r) => /admin/i.test(r.code) || /hr|admin/i.test(r.name));
  const isDefault = rules.length === 0;
  const effective = isDefault
    ? [
        ...['ASSIGN', 'REVIEW', 'SIGN_OFF'].flatMap((action) => hrRoles.map((r) => ({ action, who: 'ROLE', roleId: r.id }))),
        ...DEFAULT_ROLE_RULES.map((r) => ({ ...r, roleId: null })),
      ]
    : rules;
  return NextResponse.json({ rules: effective, roles, isDefault });
}

export async function PUT(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    if (!(await isLearningHrOrAdmin(request))) return NextResponse.json({ error: 'HR / admin only' }, { status: 403 });
    const body = (await request.json().catch(() => ({}))) as { rules?: unknown };
    const roles = await companyRoles(auth.companyId);
    const clean = cleanRoleRules(body.rules ?? [], new Set(roles.map((r) => r.id)));
    if ('error' in clean) return NextResponse.json({ error: clean.error }, { status: 400 });
    for (const action of ['ASSIGN', 'REVIEW', 'SIGN_OFF'] as const) {
      if (!clean.rules.some((r) => r.action === action)) {
        return NextResponse.json({ error: `Someone must be able to ${action === 'ASSIGN' ? 'assign training' : action === 'REVIEW' ? 'review results' : 'sign off practicals'}` }, { status: 400 });
      }
    }
    const before = await prisma.learningRoleRule.findMany({ where: { companyId: auth.companyId } });
    await prisma.$transaction([
      prisma.learningRoleRule.deleteMany({ where: { companyId: auth.companyId } }),
      prisma.learningRoleRule.createMany({ data: clean.rules.map((r) => ({ ...r, companyId: auth.companyId })) }),
    ]);
    await auditLearning(auth.companyId, auth.actor, 'LearningRoleRule', null, 'REPLACE', before, clean.rules);
    return NextResponse.json({ rules: clean.rules, isDefault: false });
  } catch (err) {
    console.error('[learning-roles] PUT failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not save') }, { status: 500 });
  }
}
