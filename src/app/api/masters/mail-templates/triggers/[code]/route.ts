/**
 * GET    /api/masters/mail-templates/triggers/:code — one trigger: its wording
 *        in force, placeholders, locked blocks, the mails sent with it, history.
 * PUT    — save the company's wording { subject, heading, body, cc?, bcc?,
 *          ccEmployeeIds?, bccEmployeeIds? } — employees are copied in at
 *          their official email, read when each mail is sent.
 * PATCH  — switch the mail on or off { enabled }.
 * DELETE — go back to the ready-made wording (the on/off choice is kept).
 *
 * Masters → Mail Templates. Permission: masters.definition.view / .edit.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { getTrigger, resetTrigger, saveTrigger, setTriggerEnabled } from '@/lib/email/mail-triggers';
import { clearMailBrandCache } from '@/lib/email/branding';

type Ctx = { params: Promise<{ code: string }> };

const CODE = /^[A-Z][A-Z0-9_]{1,59}$/;

async function scoped(request: NextRequest, params: Ctx['params']) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return { error: permErr };
  const scope = getCompanyId(request);
  if ('error' in scope) return { error: scope.error };
  const { code } = await params;
  if (!CODE.test(code)) return { error: NextResponse.json({ error: 'Unknown mail trigger' }, { status: 404 }) };
  return { companyId: scope.companyId, code, userId: Number(request.headers.get('x-user-id')) || null };
}

export async function GET(request: NextRequest, { params }: Ctx) {
  const s = await scoped(request, params);
  if ('error' in s) return s.error;
  const t = await getTrigger(s.companyId, s.code);
  if (!t) return NextResponse.json({ error: 'Unknown mail trigger' }, { status: 404 });
  return NextResponse.json(t);
}

export async function PUT(request: NextRequest, { params }: Ctx) {
  const s = await scoped(request, params);
  if ('error' in s) return s.error;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Nothing to save' }, { status: 400 });
  const res = await saveTrigger(s.companyId, s.code, {
    subject: String(body.subject ?? ''), heading: String(body.heading ?? ''), body: String(body.body ?? ''),
    cc: body.cc == null ? '' : String(body.cc), bcc: body.bcc == null ? '' : String(body.bcc),
    ccEmployeeIds: Array.isArray(body.ccEmployeeIds) ? body.ccEmployeeIds.map(Number) : [],
    bccEmployeeIds: Array.isArray(body.bccEmployeeIds) ? body.bccEmployeeIds.map(Number) : [],
  }, s.userId);
  if ('error' in res) return NextResponse.json(res, { status: 400 });
  clearMailBrandCache(s.companyId);
  return NextResponse.json(res);
}

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const s = await scoped(request, params);
  if ('error' in s) return s.error;
  const body = await request.json().catch(() => null);
  if (typeof body?.enabled !== 'boolean') return NextResponse.json({ error: 'enabled must be true or false' }, { status: 400 });
  const res = await setTriggerEnabled(s.companyId, s.code, body.enabled, s.userId);
  if ('error' in res) return NextResponse.json(res, { status: 400 });
  return NextResponse.json(res);
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const s = await scoped(request, params);
  if ('error' in s) return s.error;
  const res = await resetTrigger(s.companyId, s.code, s.userId);
  if ('error' in res) return NextResponse.json(res, { status: 400 });
  return NextResponse.json(res);
}
