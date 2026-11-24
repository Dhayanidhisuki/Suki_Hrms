/**
 * GET  /api/month-close?year=2026&month=11 — where each part of a salary month
 *      is, what is still open at its desk, and the history.
 * POST /api/month-close { year, month, unitKey, deskId, version, action, note }
 *      action FORWARD hands the part to the next desk (a note is required when
 *      something is still open), RETURN sends it back one desk.
 *
 * Moving a month changes nothing in attendance or payroll — the desks do that
 * with the usual buttons (lib/monthClose/rules.ts).
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { cycleLabel, cycleOf, salaryCycle } from '@/lib/salaryCycle';
import { cycleRuleForCompany } from '@/lib/salaryCycleDb';
import { activeDesks, checklist, currentDesk, dueDate, nextDesk, openItems, previousDesk, worksAt } from '@/lib/monthClose/rules';
import { loadDesks, loadParts, loadSettings, loadStats, personOf } from '@/lib/monthClose/server';

const todayIst = () => new Date(`${new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)}T00:00:00.000Z`);
const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Anyone who sees attendance or salary, or works at a desk. */
async function mayOpen(request: NextRequest, companyId: number): Promise<NextResponse | null> {
  if (!(await checkSpecificPermission(request, 'workforce.attendance.view'))) return null;
  const denied = await checkSpecificPermission(request, 'payroll.processing.view');
  if (!denied) return null;
  const me = personOf(request);
  const named = activeDesks(await loadDesks(companyId)).some((d) => (d.userId != null || d.roleId != null) && worksAt(d, me));
  return named ? null : denied;
}

export async function GET(request: NextRequest) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;
  const denied = await mayOpen(request, companyId);
  if (denied) return denied;

  const sp = request.nextUrl.searchParams;
  const cutoff = await cycleRuleForCompany(companyId);
  const now = cycleOf(todayIst(), cutoff);
  const year = Number(sp.get('year')) || now.year;
  const month = Number(sp.get('month')) || now.month;
  if (month < 1 || month > 12 || year < 2000 || year > 2100) return NextResponse.json({ error: 'year and month (1-12) are required' }, { status: 400 });
  const cycle = salaryCycle(year, month, cutoff);
  const cycleInfo = { year, month, from: isoDate(cycle.start), to: isoDate(cycle.end), days: cycle.days, label: cycleLabel(cycle) };

  const [desks, settings] = await Promise.all([loadDesks(companyId), loadSettings(companyId)]);
  const active = activeDesks(desks);
  if (!active.length) return NextResponse.json({ cycle: cycleInfo, desks: [], parts: [], events: [], ...settings });

  const me = personOf(request);
  const parts = await loadParts(companyId, settings.handOver);
  const [stats, saved, events] = await Promise.all([
    loadStats(companyId, cycle, parts),
    prisma.monthClosePart.findMany({ where: { companyId, year, month } }),
    prisma.monthCloseEvent.findMany({ where: { companyId, year, month }, orderBy: { id: 'desc' }, take: 100 }),
  ]);
  const userIds = [...new Set([...events.map((e) => e.userId), ...active.map((d) => d.userId)].filter((x): x is number => x != null))];
  const roleIds = [...new Set(active.map((d) => d.roleId).filter((x): x is number => x != null))];
  const [users, roles] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } }),
    prisma.role.findMany({ where: { id: { in: roleIds } }, select: { id: true, name: true } }),
  ]);
  const userName = new Map(users.map((u) => [u.id, u.employee ? `${u.employee.firstName} ${u.employee.lastName}`.trim() : u.email]));
  const roleName = new Map(roles.map((r) => [r.id, r.name]));
  const partName = new Map(parts.map((p) => [p.unitKey, p.name]));
  const savedOf = new Map(saved.map((p) => [p.unitKey, p]));

  return NextResponse.json({
    cycle: cycleInfo,
    ...settings,
    desks: active.map((d) => ({
      id: d.id,
      name: d.name,
      kind: d.kind,
      buttonLabel: d.buttonLabel,
      who: d.userId != null ? userName.get(d.userId) ?? 'Removed login' : d.roleId != null ? roleName.get(d.roleId) ?? 'Removed role' : 'Anyone with access',
      due: isoDate(dueDate(d.dueDay, year, month, cycle.end)),
      mine: worksAt(d, me),
    })),
    parts: parts.map((p) => {
      const position = savedOf.get(p.unitKey) ?? null;
      const desk = currentDesk(desks, position);
      const s = stats.get(p.unitKey)!;
      const lastMove = events.find((e) => e.unitKey === p.unitKey);
      return {
        unitKey: p.unitKey,
        name: p.name,
        employees: s.employees,
        version: position?.version ?? 0,
        deskId: desk?.id ?? null,
        closed: !!position?.closed,
        openItems: desk ? openItems(desk.kind, s) : [],
        checklist: desk ? checklist(desk.kind, s) : [],
        canMove: !!desk && worksAt(desk, me),
        canReturn: !!desk && worksAt(desk, me) && previousDesk(desks, desk) !== null,
        returnedNote: lastMove?.action === 'RETURN' ? lastMove.note || 'no reason given' : null,
        returnedBy: lastMove?.action === 'RETURN' && lastMove.userId ? userName.get(lastMove.userId) ?? null : null,
      };
    }),
    events: events.map((e) => ({
      id: e.id,
      part: partName.get(e.unitKey) ?? '',
      action: e.action,
      fromDesk: e.fromDesk,
      toDesk: e.toDesk,
      note: e.note,
      by: e.userId ? userName.get(e.userId) ?? '' : '',
      at: e.createdAt,
    })),
  });
}

const moveSchema = z.object({
  year: z.number().int().min(2000).max(2100),
  month: z.number().int().min(1).max(12),
  unitKey: z.number().int(),
  deskId: z.number().int(),
  version: z.number().int().min(0),
  action: z.enum(['FORWARD', 'RETURN']),
  note: z.string().trim().max(1000).optional().nullable(),
});

export async function POST(request: NextRequest) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;
  const denied = await mayOpen(request, companyId);
  if (denied) return denied;

  const parsed = moveSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  const d = parsed.data;
  const note = d.note || null;
  const me = personOf(request);

  const [desks, settings] = await Promise.all([loadDesks(companyId), loadSettings(companyId)]);
  const parts = await loadParts(companyId, settings.handOver);
  const part = parts.find((p) => p.unitKey === d.unitKey);
  if (!part) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const cycle = salaryCycle(d.year, d.month, await cycleRuleForCompany(companyId));
  if (cycle.start > todayIst()) return NextResponse.json({ error: 'This salary month has not started yet' }, { status: 400 });

  const key = { companyId, year: d.year, month: d.month, unitKey: d.unitKey };
  const position = await prisma.monthClosePart.findUnique({ where: { companyId_year_month_unitKey: key } });
  const desk = currentDesk(desks, position);
  if (!desk || desk.id !== d.deskId || (position?.version ?? 0) !== d.version) {
    return NextResponse.json({ error: 'This was moved by someone else — reload the page' }, { status: 409 });
  }
  if (!worksAt(desk, me)) return NextResponse.json({ error: `It is with the ${desk.name} desk` }, { status: 403 });

  const target = d.action === 'FORWARD' ? nextDesk(desks, desk) : previousDesk(desks, desk);
  if (d.action === 'RETURN') {
    if (!target) return NextResponse.json({ error: 'This is the first desk' }, { status: 400 });
    if (settings.returnNeedsReason && !note) return NextResponse.json({ error: 'Enter the reason for returning it' }, { status: 400 });
  } else {
    const open = openItems(desk.kind, (await loadStats(companyId, cycle, [part])).get(part.unitKey)!);
    if (open.length && !note) {
      return NextResponse.json({ error: `Still open: ${open.join(', ')}. Enter a note to hand it over anyway.`, openItems: open }, { status: 409 });
    }
    if (!settings.allowSamePerson) {
      const before = await prisma.monthCloseEvent.findFirst({ where: { ...key }, orderBy: { id: 'desc' } });
      if (before?.action === 'FORWARD' && before.userId === me.userId) {
        return NextResponse.json({ error: 'You handed it over from the desk before — another person must do this step' }, { status: 403 });
      }
    }
  }

  const to = target ? { deskId: target.id, stageOrder: target.stageOrder, closed: false } : { deskId: desk.id, stageOrder: desk.stageOrder, closed: true };
  try {
    await prisma.$transaction(async (tx) => {
      if (position) {
        const moved = await tx.monthClosePart.updateMany({ where: { id: position.id, version: d.version }, data: { ...to, version: { increment: 1 } } });
        if (moved.count !== 1) throw new MovedError();
      } else {
        await tx.monthClosePart.create({ data: { ...key, ...to, version: 1 } });
      }
      await tx.monthCloseEvent.create({
        data: { ...key, action: d.action, fromDesk: desk.name, fromDeskId: desk.id, toDesk: target?.name ?? null, note, userId: me.userId || null },
      });
    });
  } catch (err) {
    const raced = err instanceof MovedError || (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002');
    if (raced) return NextResponse.json({ error: 'This was moved by someone else — reload the page' }, { status: 409 });
    throw err;
  }
  return NextResponse.json({ ok: true, closed: to.closed, desk: target?.name ?? null });
}

class MovedError extends Error {}
