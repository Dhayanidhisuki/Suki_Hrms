/**
 * GET  /api/visitor/gate-passes — list all passes for the company
 * POST /api/visitor/gate-passes — create a new gate pass
 */

import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { gatePassSchema, generateGatePassNo, generateQrToken } from '@/lib/visitor-helpers';
import { logVisitorAudit } from '@/lib/visitor-audit';
import { notifyVisitorEvent } from '@/lib/visitor-notifications';
import { notifyVisitorPass } from '@/lib/ess/notifyVisitorPass';
import { loadVisitorGateConfig } from '@/lib/visitorConfig';
import { findActiveGate, gateNameMap, gateWhere, getGateScope } from '@/lib/visitor-gate';
import { purposeProblem } from '@/lib/visitor-purpose';
import { safeErrorMessage } from '@/lib/safeError';

export async function GET(request: NextRequest) {
  const permErr = await checkVisitorPermission(request, 'view');
  if (permErr) return permErr;

  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;

  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = parseInt(searchParams.get('limit') ?? '20');
  const search = searchParams.get('search') ?? '';
  const status = searchParams.get('status') ?? '';
  const passType = searchParams.get('passType') ?? '';
  const personToMeetId = searchParams.get('personToMeetId') ?? '';
  const dateFrom = searchParams.get('dateFrom') ?? '';
  const dateTo = searchParams.get('dateTo') ?? '';

  // A gate login only ever sees its own gate's passes; the lead/admin/HR
  // see all, optionally narrowed by ?gateId=.
  const gateScope = await getGateScope(request, companyId);
  const gateParam = parseInt(searchParams.get('gateId') ?? '') || null;
  const where: Prisma.VisitorGatePassWhereInput = { companyId, deletedAt: null, ...gateWhere(gateScope, gateParam) };
  if (status) where.status = status;
  if (passType) where.passType = passType;
  if (personToMeetId) where.personToMeetId = parseInt(personToMeetId);
  if (dateFrom || dateTo) {
    // Built in one assignment: a typed where cannot be mutated field by field.
    where.visitDate = {
      ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
      ...(dateTo ? { lte: new Date(dateTo) } : {}),
    };
  }
  if (search) {
    where.OR = [
      { visitorName: { contains: search } },
      { gatePassNo: { contains: search } },
      { mobileNo: { contains: search } },
      { purposeValue: { contains: search } },
      { visitorTypeValue: { contains: search } },
    ];
  }

  if (searchParams.get('stats') === '1') {
    const [byStatus, rows] = await Promise.all([
      prisma.visitorGatePass.groupBy({ by: ['status'], where, _count: { status: true } }),
      prisma.visitorGatePass.findMany({ where, select: { visitDate: true } }),
    ]);
    const byDay = new Map<string, number>();
    for (const r of rows) {
      const key = r.visitDate.toISOString().slice(0, 10);
      byDay.set(key, (byDay.get(key) ?? 0) + 1);
    }
    return NextResponse.json({
      byStatus: byStatus.map((s) => ({ status: s.status, count: s._count.status })),
      byDay: Array.from(byDay.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([date, count]) => ({ date, count })),
    });
  }

  const [data, total] = await Promise.all([
    prisma.visitorGatePass.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        company: { select: { name: true } },
        personToMeet: { select: { id: true, firstName: true, lastName: true, employeeCode: true, oldEmployeeCode: true } },
      },
    }),
    prisma.visitorGatePass.count({ where }),
  ]);

  const gateNames = await gateNameMap(companyId);
  return NextResponse.json({
    data: data.map((p) => ({ ...p, gateName: p.gateId ? gateNames.get(p.gateId) ?? null : null })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
}

export async function POST(request: NextRequest) {
  const permErr = await checkVisitorPermission(request, 'create');
  if (permErr) return permErr;

  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;

  const body = await request.json();
  const parsed = gatePassSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const userId = Number(request.headers.get('x-user-id')) || null;

  // No backdated passes — a request can only start from the current
  // date/time (5-min clock-skew buffer so a "now" entry isn't rejected).
  const todayIso = new Date().toISOString().slice(0, 10);
  if (data.visitDate < todayIso || new Date(data.validFrom).getTime() < Date.now() - 5 * 60 * 1000) {
    return NextResponse.json(
      { error: 'Visitor pass can only be requested from the current date and time' },
      { status: 400 }
    );
  }
  if (new Date(data.validTo).getTime() <= new Date(data.validFrom).getTime()) {
    return NextResponse.json({ error: 'Valid To must be after Valid From' }, { status: 400 });
  }

  // Verify the employee belongs to this company
  const employee = await prisma.employee.findFirst({
    where: { id: data.personToMeetId, companyId, deletedAt: null },
    select: {
      id: true, firstName: true, lastName: true,
      user: { select: { email: true } },
      // Department lives on JobInfo — take the latest assignment.
      jobInfos: { select: { departmentId: true }, orderBy: { id: 'desc' }, take: 1 },
    },
  });
  if (!employee) {
    return NextResponse.json({ error: 'Person to meet not found in this company' }, { status: 400 });
  }

  const purposeErr = await purposeProblem(companyId, data.visitorTypeValue, data.purposeValue);
  if (purposeErr) return NextResponse.json({ error: purposeErr }, { status: 400 });

  // Gate: a gate login's walk-in is always for its own gate; everyone else
  // must pick one from the Directory's gate list.
  const gateScope = await getGateScope(request, companyId);
  if (gateScope.kind === 'unassigned') {
    return NextResponse.json({ error: 'No gate is assigned to this login — ask the admin to set one' }, { status: 403 });
  }
  const chosenGate = await findActiveGate(companyId, gateScope.kind === 'gate' ? gateScope.gateId : data.gateId);
  if (!chosenGate) {
    return NextResponse.json({ error: 'Select the gate this pass is for' }, { status: 400 });
  }

  // Walk-in exception requires a recorded reason (BRD §4).
  if (data.isWalkIn && !data.walkInReason?.trim()) {
    return NextResponse.json({ error: 'Walk-in passes require a reason' }, { status: 400 });
  }

  // Company-level config: pass-validity defaults + the emergency walk-in
  // exception policy (walk-in still needs approval unless this is enabled).
  const gateConfig = await loadVisitorGateConfig(companyId);
  const emergencyWalkIn = (data.isWalkIn ?? false) && gateConfig.allowEmergencyWalkIn;

  // Watchlist / blacklist rule — an active match on mobile or ID proof blocks
  // the request outright (BRD §3 step 2).
  const watchHit = await prisma.visitorWatchlist.findFirst({
    where: {
      companyId, isActive: true, deletedAt: null,
      OR: [
        ...(data.mobileNo ? [{ mobileNo: data.mobileNo }] : []),
        ...(data.identityProofNumber ? [{ identityProofNumber: data.identityProofNumber }] : []),
      ],
    },
    select: { id: true, reason: true },
  });
  if (watchHit) {
    return NextResponse.json({ error: `Visitor is on the watchlist — ${watchHit.reason}` }, { status: 403 });
  }

  // Duplicate active request: same visitor mobile on the same visit date with
  // a live pass must not be double-registered (BRD §3 step 2).
  const visitDate = new Date(data.visitDate);
  const duplicate = await prisma.visitorGatePass.findFirst({
    where: {
      companyId, deletedAt: null, mobileNo: data.mobileNo, visitDate,
      status: { in: ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'CHECKED_IN'] },
    },
    select: { id: true, gatePassNo: true, status: true },
  });
  if (duplicate) {
    return NextResponse.json(
      { error: `An active request already exists for this visitor on that date (${duplicate.gatePassNo})` },
      { status: 409 }
    );
  }

  // Configurable approval routing (BRD §2): first matching active rule — most
  // specific (host) wins, then visitor category, then host's department.
  const rule = await prisma.visitorApprovalRule.findFirst({
    where: { companyId, isActive: true, deletedAt: null, hostEmployeeId: data.personToMeetId },
    select: { approverEmpId: true },
  }) ?? await prisma.visitorApprovalRule.findFirst({
    where: { companyId, isActive: true, deletedAt: null, hostEmployeeId: null, visitorTypeValue: data.visitorTypeValue },
    select: { approverEmpId: true },
  }) ?? await prisma.visitorApprovalRule.findFirst({
    where: { companyId, isActive: true, deletedAt: null, hostEmployeeId: null, visitorTypeValue: null, departmentId: employee.jobInfos[0]?.departmentId ?? -1 },
    select: { approverEmpId: true },
  });

  try {
    const pass = await prisma.$transaction(async (tx) => {
      const gatePassNo = await generateGatePassNo(tx, companyId, data.visitorTypeValue);
      const qrToken = generateQrToken();

      return tx.visitorGatePass.create({
        data: {
          companyId,
          gatePassNo,
          passType: data.passType,
          // Walk-ins go straight to PENDING_APPROVAL — security can't let them
          // in until an approver acts — unless the company enabled the
          // emergency exception, which admits them as APPROVED immediately.
          status: emergencyWalkIn ? 'APPROVED' : data.isWalkIn ? 'PENDING_APPROVAL' : 'DRAFT',
          visitorName: data.visitorName,
          mobileNo: data.mobileNo,
          mobilePrefix: data.mobilePrefix,
          visitorTypeValue: data.visitorTypeValue,
          partyName: data.partyName || null,
          email: data.email || null,
          address: data.address || null,
          identityProofType: data.identityProofType || null,
          identityProofNumber: data.identityProofNumber || null,
          gateId: chosenGate.id,
          visitDate: new Date(data.visitDate),
          validFrom: new Date(data.validFrom),
          validTo: new Date(data.validTo),
          plannedInTime: data.plannedInTime || null,
          plannedOutTime: data.plannedOutTime || null,
          personToMeetId: data.personToMeetId,
          noOfPersons: data.noOfPersons,
          purposeValue: data.purposeValue,
          remarks: data.remarks || null,
          vehicleNumber: data.vehicleNumber || null,
          vehicleType: data.vehicleType || null,
          driverName: data.driverName || null,
          driverMobile: data.driverMobile || null,
          foodRequired: data.foodRequired,
          foodCategory: data.foodCategory || null,
          foodType: data.foodType || null,
          gadgets: data.gadgets || null,
          qrToken,
          qrValidMinutes: data.qrValidMinutes || gateConfig.defaultQrValidMinutes,
          qrMaxScans: data.qrMaxScans || gateConfig.defaultQrMaxScans,
          isWalkIn: data.isWalkIn ?? false,
          walkInReason: data.walkInReason || null,
          ...(emergencyWalkIn ? { approvedBy: userId, approvedAt: new Date() } : {}),
          pendingApproverEmpId: rule?.approverEmpId ?? null,
          createdBy: userId,
        },
      });
    });

    logVisitorAudit(
      companyId, 'VISITOR', pass.id,
      data.isWalkIn ? 'WALK_IN_CREATED' : 'CREATED',
      userId,
      data.isWalkIn ? `Walk-in: ${data.walkInReason}` : `Pass ${pass.gatePassNo} created`
    );

    // Walk-in: notify the host/approver immediately. Under the emergency
    // policy the pass lands APPROVED, so the host hears "approved + inbound"
    // instead of "awaiting approval".
    if (data.isWalkIn && emergencyWalkIn) {
      notifyVisitorEvent({
        companyId,
        event: 'VISITOR_APPROVED',
        recipients: [
          ...(employee.user?.email ? [{ channel: 'IN_APP' as const, address: employee.user.email }] : []),
        ],
        subject: `Emergency walk-in admitted — ${pass.gatePassNo}`,
        body: `Walk-in visitor ${pass.visitorName} was admitted under the emergency exception policy. Reason: ${data.walkInReason}`,
        visitorGatePassId: pass.id,
      });
      await notifyVisitorPass({
        companyId, action: 'APPROVED', pass,
        hostName: `${employee.firstName} ${employee.lastName}`,
      });
    } else if (data.isWalkIn) {
      const approver = rule?.approverEmpId
        ? await prisma.employee.findFirst({ where: { id: rule.approverEmpId }, select: { user: { select: { email: true } } } })
        : null;
      notifyVisitorEvent({
        companyId,
        event: 'VISITOR_SUBMITTED',
        recipients: [
          ...(employee.user?.email ? [{ channel: 'IN_APP' as const, address: employee.user.email }] : []),
          ...(approver?.user?.email ? [{ channel: 'IN_APP' as const, address: approver.user.email }] : []),
        ],
        body: `Walk-in visitor ${pass.visitorName} at the gate needs approval. Reason: ${data.walkInReason}`,
        visitorGatePassId: pass.id,
      });
      await notifyVisitorPass({
        companyId, action: 'SUBMITTED', pass,
        hostName: `${employee.firstName} ${employee.lastName}`,
      });
    } else if (rule?.approverEmpId) {
      // A configured approver is assigned — tell them a pass exists in draft.
      const approver = await prisma.employee.findFirst({ where: { id: rule.approverEmpId }, select: { user: { select: { email: true } } } });
      if (approver?.user?.email) {
        notifyVisitorEvent({
          companyId, event: 'VISITOR_SUBMITTED',
          recipients: [{ channel: 'IN_APP', address: approver.user.email }],
          body: `Visitor request ${pass.gatePassNo} for ${pass.visitorName} is assigned to you for approval once submitted.`,
          visitorGatePassId: pass.id,
        });
      }
    }

    return NextResponse.json(pass, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: safeErrorMessage(err, 'Failed to create gate pass') },
      { status: 400 }
    );
  }
}
