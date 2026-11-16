/**
 * Shared guards for the Document Templates API (Masters → Communication →
 * Document Templates). Permission: masters.definition.view / .edit — the same
 * as Mail Templates. Routes that show a real person's data (preview with an
 * employee / candidate, "check for a person", the people search) also need
 * employee.edit — what the letter screen needs to see the same data.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { isEditableDocType } from './content';

export type Scoped = { companyId: number; userId: number | null };

async function finish(request: NextRequest, permErr: NextResponse | null): Promise<Scoped | { error: NextResponse }> {
  if (permErr) return { error: permErr };
  const scope = getCompanyId(request);
  if ('error' in scope) return { error: scope.error };
  return { companyId: scope.companyId, userId: Number(request.headers.get('x-user-id')) || null };
}

/** GET → view, POST / PUT / DELETE → edit (masters.definition). */
export async function scopedRequest(request: NextRequest): Promise<Scoped | { error: NextResponse }> {
  return finish(request, await checkMasterPermission(request));
}

/** A POST that only reads (previews, checks) — view permission is enough. */
export async function scopedReadRequest(request: NextRequest): Promise<Scoped | { error: NextResponse }> {
  return finish(request, await checkSpecificPermission(request, 'masters.definition.view'));
}

/** The person's own data is shown: employee.edit, as on the letter screen. */
export async function requirePersonAccess(request: NextRequest): Promise<NextResponse | null> {
  return checkSpecificPermission(request, 'employee.edit');
}

async function withDocType<T extends Scoped>(s: T | { error: NextResponse }, params: Promise<{ docType: string }>) {
  if ('error' in s) return s;
  const { docType } = await params;
  if (!isEditableDocType(docType)) return { error: NextResponse.json({ error: 'Unknown document type' }, { status: 404 }) };
  return { ...s, docType };
}

export async function scopedDocType(request: NextRequest, params: Promise<{ docType: string }>) {
  return withDocType(await scopedRequest(request), params);
}

export async function scopedReadDocType(request: NextRequest, params: Promise<{ docType: string }>) {
  return withDocType(await scopedReadRequest(request), params);
}
