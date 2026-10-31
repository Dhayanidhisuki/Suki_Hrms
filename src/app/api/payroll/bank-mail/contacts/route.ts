/**
 * /api/payroll/bank-mail/contacts — the bank's mail recipients used by the
 * "Send to Bank" flow (one row per bank name per company).
 *
 *   GET            list (payroll.processing.view)
 *   POST           create, or update when `id` is given (payroll.processing.edit)
 *   DELETE ?id=X   remove (payroll.processing.edit) — plain config, hard delete
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { parseEmailList } from '@/lib/payroll/bank-mail';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const data = await prisma.bankMailContact.findMany({
    where: { companyId: scope.companyId },
    orderBy: { bankName: 'asc' },
  });
  return NextResponse.json({ data });
}

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Invalid request' }, { status: 400 });

  const bankName = typeof body.bankName === 'string' ? body.bankName.trim() : '';
  if (!bankName) return NextResponse.json({ error: 'Bank name is required' }, { status: 400 });
  if (bankName.length > 100) return NextResponse.json({ error: 'Bank name is too long (max 100)' }, { status: 400 });

  const to = parseEmailList(body.toEmails, { required: true, label: 'To' });
  if (!to.ok) return NextResponse.json({ error: to.error }, { status: 400 });
  const cc = parseEmailList(body.ccEmails, { label: 'Cc' });
  if (!cc.ok) return NextResponse.json({ error: cc.error }, { status: 400 });

  const contactName = typeof body.contactName === 'string' ? body.contactName.trim() : '';
  if (contactName.length > 100) return NextResponse.json({ error: 'Contact name is too long (max 100)' }, { status: 400 });

  const data = {
    bankName,
    toEmails: to.emails.join(', '),
    ccEmails: cc.emails.length ? cc.emails.join(', ') : null,
    contactName: contactName || null,
    isActive: body.isActive === false ? false : true,
  };

  // Case-insensitive duplicate guard on top of the unique (company, bankName) index.
  const clash = await prisma.bankMailContact.findFirst({
    where: { companyId: scope.companyId, bankName: { equals: bankName } },
    select: { id: true },
  });

  if (body.id !== undefined && body.id !== null) {
    const id = Number(body.id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });
    const existing = await prisma.bankMailContact.findFirst({ where: { id, companyId: scope.companyId }, select: { id: true } });
    if (!existing) return NextResponse.json({ error: 'Contact not found' }, { status: 404 });
    if (clash && clash.id !== id) return NextResponse.json({ error: `A contact for ${bankName} already exists` }, { status: 409 });
    const updated = await prisma.bankMailContact.update({ where: { id }, data });
    return NextResponse.json(updated);
  }

  if (clash) return NextResponse.json({ error: `A contact for ${bankName} already exists` }, { status: 409 });
  const created = await prisma.bankMailContact.create({ data: { ...data, companyId: scope.companyId } });
  return NextResponse.json(created, { status: 201 });
}

export async function DELETE(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const id = Number(new URL(request.url).searchParams.get('id'));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'id is required' }, { status: 400 });

  const res = await prisma.bankMailContact.deleteMany({ where: { id, companyId: scope.companyId } });
  if (res.count === 0) return NextResponse.json({ error: 'Contact not found' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
