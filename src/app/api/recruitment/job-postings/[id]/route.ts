/**
 * Job Posting [id] — PATCH (status update for approval workflow), DELETE.
 * BRD §16.3.3 — Hiring Approval.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { z } from 'zod';
import { getCompanyId } from '@/lib/companyScope';
import { syncAutoOpenings } from '@/lib/recruitment/auto-openings';

const postingInclude = {
  department: { select: { id: true, name: true, code: true } },
  designation: { select: { id: true, name: true, code: true } },
  jobDescription: { select: { id: true, jdCode: true, title: true, status: true } },
  createdBy: { select: { id: true, email: true } },
  subDepartment: { select: { id: true, name: true, code: true, sanctionedHeadcount: true } },
  _count: { select: { candidates: true } },
};

const patchSchema = z.object({
  status: z.string().min(1).max(20).optional(),
  remarks: z.string().max(500).optional().nullable(),
  // Draft / On Hold openings: HR completes these before publishing.
  jdId: z.coerce.number().int().positive().nullable().optional(),
  subDepartmentId: z.coerce.number().int().positive().nullable().optional(),
  vacancies: z.coerce.number().int().min(1).max(9999).optional(),
  employmentType: z.string().trim().max(30).nullable().optional(),
  locationId: z.coerce.number().int().positive().nullable().optional(),
  closingDate: z.coerce.date().nullable().optional(),
});

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const record = await prisma.jobPosting.findUnique({ where: { id: parseInt(id) }, include: postingInclude });
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(record);
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;

  const { id } = await params;
  const body = await request.json();
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const existing = await prisma.jobPosting.findUnique({ where: { id: parseInt(id) } });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const updateData: Record<string, unknown> = {};
  if (parsed.data.status) updateData.status = parsed.data.status;
  const d = parsed.data;
  if (d.jdId !== undefined) {
    if (d.jdId === null) updateData.jdId = null;
    else {
      // A JD from JD Master: the opening takes its title and designation.
      const jd = await prisma.jobDescription.findFirst({ where: { id: d.jdId, deletedAt: null, status: 'Active' }, select: { id: true, title: true, designationId: true } });
      if (!jd) return NextResponse.json({ error: 'Attach only an Active JD from JD Master' }, { status: 400 });
      Object.assign(updateData, { jdId: jd.id, title: jd.title, designationId: jd.designationId });
    }
  }
  if (d.subDepartmentId !== undefined) {
    if (d.subDepartmentId === null) updateData.subDepartmentId = null;
    else {
      const sub = await prisma.subDepartment.findFirst({ where: { id: d.subDepartmentId, deletedAt: null }, select: { id: true, departmentId: true } });
      if (!sub) return NextResponse.json({ error: 'Sub-department not found' }, { status: 400 });
      Object.assign(updateData, { subDepartmentId: sub.id, departmentId: sub.departmentId });
    }
  }
  if (d.vacancies !== undefined) {
    const converted = await prisma.candidate.count({ where: { jobPostingId: existing.id, convertedEmployeeId: { not: null } } });
    if (d.vacancies < converted) return NextResponse.json({ error: `${converted} people have already joined against this opening — the count can't go below that.` }, { status: 400 });
    updateData.vacancies = d.vacancies;
  }
  if (d.employmentType !== undefined) updateData.employmentType = d.employmentType;
  if (d.locationId !== undefined) updateData.locationId = d.locationId;
  if (d.closingDate !== undefined) updateData.closingDate = d.closingDate;

  const record = await prisma.jobPosting.update({
    where: { id: parseInt(id) },
    data: updateData,
    include: postingInclude,
  });

  // A changed count or sub-department moves the vacancy — re-check the auto drafts now (a status
  // change is left to the daily check, so a cancelled Auto draft is not recreated the same second).
  const touched = d.vacancies !== undefined || d.subDepartmentId !== undefined;
  if (touched) {
    const scope = getCompanyId(request);
    const companyId = 'error' in scope ? existing.companyId : scope.companyId;
    const subs = new Set([existing.subDepartmentId, record.subDepartmentId].filter((x): x is number => x != null));
    if (companyId != null) {
      for (const sub of subs) await syncAutoOpenings(sub, { companyId }).catch((err) => console.error('[auto-openings] opening change', err));
    }
  }

  return NextResponse.json(record);
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;

  const { id } = await params;
  await prisma.jobPosting.update({ where: { id: parseInt(id) }, data: { deletedAt: new Date() } });
  return NextResponse.json({ message: 'Deleted' }, { status: 200 });
}
