/**
 * GET  /api/salary-announcements?from=&to=&status=pending|announced|all&search=
 *      Salary revisions starting in [from, to] (default: 90 days back to a year
 *      ahead) with their CTC and whether they were announced — the bulk page
 *      (Employees > Lifecycle > Increment > Announce Revisions).
 *      → { rows, mailActive }
 * POST /api/salary-announcements
 *      { revisionIds: number[], documents: ('INCREMENT_LETTER'|'CTC_BREAKUP')[],
 *        sendNotification: boolean, notifyManager: boolean }
 *      Announces each revision (src/lib/salaryAnnounce.ts) → { results }
 *
 * Permission: employee.salary.view (GET) / employee.salary.edit (POST).
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { resolveActor } from '@/lib/platform/workflow/http';
import { empId } from '@/lib/employeeId';
import { ANNOUNCE_DOCS, announceRevision, announcementsFor, salaryRevisedMailActive } from '@/lib/salaryAnnounce';

const DAY = (d: Date) => d.toISOString().slice(0, 10);

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'employee.salary.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const sp = request.nextUrl.searchParams;
  // ?meta=1 → only whether the "Salary revised" mail is set up (Announce dialog).
  if (sp.get('meta')) return NextResponse.json({ mailActive: await salaryRevisedMailActive(scope.companyId) });
  const today = new Date();
  const from = sp.get('from') ? new Date(`${sp.get('from')}T00:00:00Z`) : new Date(today.getTime() - 90 * 86400000);
  const to = sp.get('to') ? new Date(`${sp.get('to')}T23:59:59Z`) : new Date(today.getTime() + 365 * 86400000);
  const status = sp.get('status') ?? 'pending';
  const search = (sp.get('search') ?? '').trim();

  const revisions = await prisma.employeeSalaryRevision.findMany({
    where: {
      effectiveFrom: { gte: from, lte: to },
      employee: {
        companyId: scope.companyId,
        deletedAt: null,
        ...(search
          ? { OR: [{ firstName: { contains: search } }, { lastName: { contains: search } }, { employeeCode: { contains: search } }, { oldEmployeeCode: { contains: search } }] }
          : {}),
      },
    },
    orderBy: [{ effectiveFrom: 'desc' }, { employeeId: 'asc' }],
    take: 1000,
    select: {
      id: true,
      employeeId: true,
      effectiveFrom: true,
      effectiveTo: true,
      grossSalary: true,
      financialYear: true,
      employee: {
        select: {
          firstName: true,
          lastName: true,
          employeeCode: true,
          oldEmployeeCode: true,
          jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } }, designation: { select: { name: true } } } },
        },
      },
    },
  });

  const employeeIds = [...new Set(revisions.map((r) => r.employeeId))];
  const [ctcRows, announced, mailActive] = await Promise.all([
    prisma.employeeCtc.findMany({ where: { employeeId: { in: employeeIds } }, select: { employeeId: true, effectiveFrom: true, effectiveTo: true, annualCtc: true, monthlyCtc: true } }),
    announcementsFor(revisions.map((r) => r.id)),
    salaryRevisedMailActive(scope.companyId),
  ]);

  const rows = revisions
    .map((r) => {
      const mine = ctcRows.filter((c) => c.employeeId === r.employeeId);
      // Only the CTC row saved with this revision (same start day) — an older stored row can be stale.
      const ctc = mine.find((c) => DAY(c.effectiveFrom) === DAY(r.effectiveFrom));
      const job = r.employee.jobInfos[0];
      return {
        revisionId: r.id,
        employeeId: r.employeeId,
        name: `${r.employee.firstName} ${r.employee.lastName ?? ''}`.trim(),
        code: empId(r.employee),
        department: job?.department?.name ?? '',
        designation: job?.designation?.name ?? '',
        effectiveFrom: DAY(r.effectiveFrom),
        current: r.effectiveTo === null,
        financialYear: r.financialYear,
        grossSalary: Number(r.grossSalary),
        monthlyCtc: ctc ? Number(ctc.monthlyCtc) : null,
        annualCtc: ctc ? Number(ctc.annualCtc) : null,
        announcedAt: announced[r.id]?.at ?? null,
        announcedSummary: announced[r.id]?.summary ?? null,
      };
    })
    .filter((r) => (status === 'pending' ? !r.announcedAt : status === 'announced' ? Boolean(r.announcedAt) : true));

  return NextResponse.json({ rows, mailActive });
}

const postSchema = z.object({
  revisionIds: z.array(z.number().int().positive()).min(1).max(300),
  documents: z.array(z.enum(ANNOUNCE_DOCS)).max(2).default([]),
  sendNotification: z.boolean().default(true),
  notifyManager: z.boolean().default(false),
});

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'employee.salary.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const parsed = postSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  const { revisionIds, documents, sendNotification, notifyManager } = parsed.data;
  if (!documents.length && !sendNotification) {
    return NextResponse.json({ error: 'Choose a document to send or tick "Notify the employee".' }, { status: 400 });
  }

  const actor = await resolveActor(request);
  const results = [];
  // One at a time: each issues letters with their own reference numbers.
  for (const revisionId of [...new Set(revisionIds)]) {
    results.push(await announceRevision({ companyId: scope.companyId, revisionId, documents, sendNotification, notifyManager, actor }));
  }
  return NextResponse.json({ results });
}
