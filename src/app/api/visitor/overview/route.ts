/**
 * GET /api/visitor/overview — every visitor of a period with what was entered
 * on the pass, gate, check-in/out times and photo. Admin / HR only: gate
 * Security logins and the Security Lead work from the Security Dashboard.
 *
 *   ?period=daily|weekly|monthly|yearly|all   (default daily)
 *   &date=YYYY-MM-DD                          anchor for the period
 *   &from=YYYY-MM-DD&to=YYYY-MM-DD            explicit range (overrides period)
 *   &gateId=<id>                              one gate; omit for all gates
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { gateNameMap } from '@/lib/visitor-gate';
import { empId } from '@/lib/employeeId';

type Period = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'all';

const MAX_ROWS = 2000;
const GATE_ROLES = new Set(['security', 'security-lead']);

function rangeFor(period: Period, date: Date): { from: Date; to: Date; label: string } | null {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const fmt = (x: Date, o: Intl.DateTimeFormatOptions) => x.toLocaleDateString('en-IN', o);
  if (period === 'all') return null;
  if (period === 'daily') {
    return { from: d, to: new Date(d.getTime() + 86400000), label: fmt(d, { day: '2-digit', month: 'short', year: 'numeric' }) };
  }
  if (period === 'weekly') {
    const day = (d.getDay() + 6) % 7; // Monday-start
    const from = new Date(d.getTime() - day * 86400000);
    const to = new Date(from.getTime() + 7 * 86400000);
    return { from, to, label: `${fmt(from, { day: '2-digit', month: 'short' })} – ${fmt(new Date(to.getTime() - 1), { day: '2-digit', month: 'short', year: 'numeric' })}` };
  }
  if (period === 'monthly') {
    const from = new Date(d.getFullYear(), d.getMonth(), 1);
    return { from, to: new Date(d.getFullYear(), d.getMonth() + 1, 1), label: fmt(from, { month: 'long', year: 'numeric' }) };
  }
  const from = new Date(d.getFullYear(), 0, 1);
  return { from, to: new Date(d.getFullYear() + 1, 0, 1), label: String(d.getFullYear()) };
}

export async function GET(request: NextRequest) {
  const viewErr = await checkVisitorPermission(request, 'view');
  if (viewErr) return viewErr;
  if (GATE_ROLES.has(request.headers.get('x-role-code') ?? '')) {
    return NextResponse.json({ error: 'Forbidden — the overview is for admin and HR' }, { status: 403 });
  }
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;

  const q = request.nextUrl.searchParams;
  const period = (['daily', 'weekly', 'monthly', 'yearly', 'all'].includes(q.get('period') ?? '') ? q.get('period') : 'daily') as Period;
  const dateParam = q.get('date');
  const anchor = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? new Date(`${dateParam}T00:00:00`) : new Date();
  let range = rangeFor(period, anchor);

  const pFrom = q.get('from');
  const pTo = q.get('to');
  if (pFrom && pTo && /^\d{4}-\d{2}-\d{2}$/.test(pFrom) && /^\d{4}-\d{2}-\d{2}$/.test(pTo)) {
    const to = new Date(`${pTo}T00:00:00`);
    to.setDate(to.getDate() + 1);
    range = { from: new Date(`${pFrom}T00:00:00`), to, label: `${pFrom} → ${pTo}` };
  }
  const gateId = parseInt(q.get('gateId') ?? '') || null;

  const where = {
    companyId,
    deletedAt: null,
    status: { notIn: ['DRAFT'] },
    ...(range ? { visitDate: { gte: range.from, lt: range.to } } : {}),
    ...(gateId ? { gateId } : {}),
  };

  const [passes, gateNames] = await Promise.all([
    prisma.visitorGatePass.findMany({
      where,
      orderBy: [{ visitDate: 'desc' }, { id: 'desc' }],
      take: MAX_ROWS + 1,
      select: {
        id: true, gatePassNo: true, passType: true, status: true,
        visitorName: true, mobileNo: true, email: true, address: true,
        visitorTypeValue: true, partyName: true, purposeValue: true, noOfPersons: true,
        visitDate: true, validFrom: true, validTo: true, plannedInTime: true, plannedOutTime: true,
        vehicleNumber: true, foodRequired: true, isWalkIn: true, gateId: true,
        checkInTime: true, checkOutTime: true, checkInGate: true, checkOutGate: true, photoUrl: true,
        personToMeet: { select: { firstName: true, lastName: true, oldEmployeeCode: true, employeeCode: true } },
      },
    }),
    gateNameMap(companyId),
  ]);

  const truncated = passes.length > MAX_ROWS;
  const rows = passes.slice(0, MAX_ROWS).map((p) => ({
    id: p.id,
    gatePassNo: p.gatePassNo,
    passType: p.passType,
    status: p.status,
    visitorName: p.visitorName,
    mobileNo: p.mobileNo,
    email: p.email,
    address: p.address,
    visitorType: p.visitorTypeValue,
    partyName: p.partyName,
    purpose: p.purposeValue,
    noOfPersons: p.noOfPersons,
    host: `${p.personToMeet.firstName} ${p.personToMeet.lastName}`.trim(),
    hostCode: empId(p.personToMeet),
    gateId: p.gateId,
    gateName: p.gateId ? gateNames.get(p.gateId) ?? null : null,
    visitDate: p.visitDate,
    validFrom: p.validFrom,
    validTo: p.validTo,
    plannedInTime: p.plannedInTime,
    plannedOutTime: p.plannedOutTime,
    vehicleNumber: p.vehicleNumber,
    foodRequired: p.foodRequired,
    isWalkIn: p.isWalkIn,
    checkInTime: p.checkInTime,
    checkOutTime: p.checkOutTime,
    photoUrl: p.photoUrl,
  }));

  // Gate-wise split of the period (always across all gates, so the table
  // doubles as the picker's context even when one gate is selected).
  const gateWhere = { ...where, gateId: undefined };
  const grouped = await prisma.visitorGatePass.groupBy({
    by: ['gateId', 'status'],
    where: gateWhere,
    _count: { _all: true },
  });
  const byGate = [...gateNames.entries()].map(([id, name]) => {
    const mine = grouped.filter((g) => g.gateId === id);
    const n = (statuses: string[]) => mine.filter((g) => statuses.includes(g.status)).reduce((s, g) => s + g._count._all, 0);
    return {
      id,
      name,
      passes: mine.reduce((s, g) => s + g._count._all, 0),
      inside: n(['CHECKED_IN']),
      visited: n(['CHECKED_IN', 'CHECKED_OUT', 'COMPLETED']),
      completed: n(['CHECKED_OUT', 'COMPLETED']),
    };
  });
  const unassigned = grouped.filter((g) => g.gateId == null).reduce((s, g) => s + g._count._all, 0);

  return NextResponse.json({
    label: range?.label ?? 'All time',
    total: rows.length,
    truncated,
    gates: [...gateNames.entries()].map(([id, name]) => ({ id, name })),
    byGate,
    unassigned,
    rows,
  });
}
