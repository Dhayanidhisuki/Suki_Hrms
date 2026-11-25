/**
 * Internship [id] — GET, PATCH (status), DELETE (BRD §6.2).
 *
 * Status moves follow the internship track (lib/recruitment/internship-track.ts):
 * Accepted is reached by issuing the acceptance letter (…/letter), then Active →
 * Completed → Converted / Closed. Converted hands the candidate back to the
 * normal Selection → Offer flow. Company-scoped through the candidate.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { internshipStatusSchema } from '@/lib/validations/recruitment';
import { getCompanyId } from '@/lib/companyScope';
import { allowedNextStatuses, internshipLetterDocs } from '@/lib/recruitment/internship-track';

const include = {
  candidate: { select: { id: true, applicationNo: true, firstName: true, lastName: true } },
  department: { select: { id: true, name: true } },
  mentor: { select: { id: true, firstName: true, lastName: true, employeeCode: true, oldEmployeeCode: true } },
  policy: { select: { id: true, policyName: true } },
} as const;

async function findOwned(request: NextRequest, params: Promise<{ id: string }>) {
  const scope = getCompanyId(request);
  if ('error' in scope) return { error: scope.error };
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return { error: NextResponse.json({ error: 'Not found' }, { status: 404 }) };
  const record = await prisma.internship.findFirst({
    where: { id, candidate: { deletedAt: null, OR: [{ companyId: scope.companyId }, { companyId: null }] } },
    include,
  });
  if (!record) return { error: NextResponse.json({ error: 'Not found' }, { status: 404 }) };
  return { record };
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const found = await findOwned(request, params);
  if ('error' in found) return found.error;
  return NextResponse.json({ ...found.record, nextStatuses: allowedNextStatuses(found.record.status) });
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const found = await findOwned(request, params);
  if ('error' in found) return found.error;
  const existing = found.record;
  const body = await request.json().catch(() => null);
  const parsed = internshipStatusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const next = parsed.data.status;
  if (next !== existing.status) {
    const allowed = allowedNextStatuses(existing.status);
    if (!allowed.includes(next as (typeof allowed)[number])) {
      const hint = existing.status === 'Applied' ? ' Issue the acceptance letter to accept the intern.' : '';
      return NextResponse.json(
        { error: `An internship that is ${existing.status} cannot be set to ${next}.${hint}${allowed.length ? ` Allowed: ${allowed.join(', ')}.` : ''}` },
        { status: 409 },
      );
    }
    if (next === 'Converted') {
      // Only a completed internship converts, and only once its certificate is issued.
      const letters = (await internshipLetterDocs([existing.candidateId])).get(existing.candidateId);
      if (!letters?.completion) {
        return NextResponse.json({ error: 'Issue the completion certificate before converting the intern to an employee.' }, { status: 409 });
      }
    }
  }

  const record = await prisma.internship.update({
    where: { id: existing.id },
    data: { status: next },
    include,
  });

  await prisma.candidateActivityLog.create({
    data: {
      candidateId: existing.candidateId,
      action:
        next === 'Converted'
          ? `Internship ${existing.internId} converted — continue with Selection and Offer`
          : `Internship ${next} — ${existing.internId}`,
      fromStatus: existing.status,
      toStatus: `INTERNSHIP_${next.toUpperCase()}`.slice(0, 40),
      remarks: parsed.data.remarks ?? null,
    },
  });

  return NextResponse.json({ ...record, nextStatuses: allowedNextStatuses(record.status) });
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const found = await findOwned(request, params);
  if ('error' in found) return found.error;
  // Once a letter is out the record is history: close it instead.
  if (found.record.status !== 'Applied') {
    return NextResponse.json({ error: `An internship that is ${found.record.status} cannot be deleted — set it to Closed instead.` }, { status: 409 });
  }
  await prisma.internship.delete({ where: { id: found.record.id } });
  return NextResponse.json({ message: 'Deleted' }, { status: 200 });
}
