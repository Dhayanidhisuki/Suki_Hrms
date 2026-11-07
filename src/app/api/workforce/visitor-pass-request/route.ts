import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { generateGatePassNo, generateQrToken } from '@/lib/visitor-helpers';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import { z } from 'zod';
import { findActiveGate } from '@/lib/visitor-gate';
import { purposeProblem } from '@/lib/visitor-purpose';
import { loadVisitorGateConfig } from '@/lib/visitorConfig';
import { flowOnHoldResponse } from '@/lib/approvalFlowAccess';
import { safeErrorMessage } from '@/lib/safeError';

const requestSchema = z.object({
  // Required — the gate the visitor will come through (admin's Directory list).
  gateId: z.coerce.number().int().positive('Select a gate'),
  visitorName: z.string().min(1).max(100),
  mobileNo: z.string().regex(/^\d{10}$/, 'Must be 10 digits'),
  // Required — the QR pass, mini pass and checkout reminder all go to the
  // visitor's mailbox. Normalise '' to undefined before validating so a
  // blank field reports "required" rather than "invalid email".
  email: z.preprocess((v) => (v === '' ? undefined : v), z.string().email('Enter a valid visitor email')),
  address: z.string().max(500).optional(),
  partyName: z.string().max(200).optional().nullable(),
  visitorTypeValue: z.string().min(1),
  purposeValue: z.string().min(1),
  passType: z.enum(['GATE_PASS', 'WORK_PERMIT']).optional().default('GATE_PASS'),
  // GATE_PASS → single-day visit: visitDate + planned in/out times, window is
  // derived from them. WORK_PERMIT → a date range: validFrom → validTo.
  visitDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  validTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  plannedInTime: z.string().optional().nullable(),
  plannedOutTime: z.string().optional().nullable(),
  noOfPersons: z.number().int().min(1).optional().default(1),
  qrValidHours: z.number().min(1).optional().default(24),
  foodRequired: z.boolean().optional().default(false),
  foodCategory: z.string().optional().nullable(),
  foodType: z.string().optional().nullable(),
  gadgets: z.string().optional().nullable(),
});

export async function GET(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const employeeId = await resolveOwnEmployeeId(userId);
  if (!employeeId) {
    return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
  }

  try {
    const emp = await prisma.employee.findUnique({ where: { id: employeeId }, select: { companyId: true } });
    const data = await prisma.visitorGatePass.findMany({
      where: { personToMeetId: employeeId },
      select: {
        id: true,
        gatePassNo: true,
        visitorName: true,
        mobileNo: true,
        visitorTypeValue: true,
        purposeValue: true,
        visitDate: true,
        status: true,
        createdAt: true,
        validFrom: true,
        validTo: true,
        gateId: true,
        // Who actually came and when — the host's own record of their visitors.
        checkInTime: true,
        checkOutTime: true,
        photoUrl: true,
        noOfPersons: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    // Same dropdown sources the admin "Add Visitor Details" form uses, so
    // the ESS request collects identical fields instead of hardcoding them.
    // Directory = admin-maintained name lists per visitor type — when the
    // requester picks Supplier/Customer, the party field offers these names.
    const [visitorTypes, purposes, directoryRows, gateRows] = await Promise.all([
      prisma.dropdownMaster.findMany({ where: { category: 'visitor_type', isActive: true, deletedAt: null }, orderBy: { sortOrder: 'asc' }, select: { label: true, value: true } }),
      prisma.visitorTypePurpose.findMany({ where: { companyId: emp?.companyId ?? -1, isActive: true, deletedAt: null }, orderBy: { label: 'asc' }, select: { visitorType: true, label: true, value: true } }),
      prisma.visitorDirectoryEntry.findMany({ where: { companyId: emp?.companyId ?? -1, isActive: true, deletedAt: null }, orderBy: { name: 'asc' }, select: { visitorType: true, name: true } }),
      prisma.visitorGate.findMany({ where: { companyId: emp?.companyId ?? -1, deletedAt: null }, orderBy: { name: 'asc' }, select: { id: true, name: true, isActive: true } }),
    ]);
    const gateName = new Map(gateRows.map((g) => [g.id, g.name]));
    const directory: Record<string, string[]> = {};
    for (const d of directoryRows) {
      (directory[d.visitorType] ??= []).push(d.name);
    }
    return NextResponse.json({
      // The photo itself is served by .../[id]/photo (host-only), so only
      // whether one exists goes out here.
      data: data.map(({ photoUrl, gateId, ...p }) => ({ ...p, hasPhoto: !!photoUrl, gateName: gateId ? gateName.get(gateId) ?? null : null })),
      options: { visitorTypes, purposes, directory, gates: gateRows.filter((g) => g.isActive).map((g) => ({ id: g.id, name: g.name })) },
    });
  } catch (err) {
    return NextResponse.json(
      { error: safeErrorMessage(err, 'Failed to fetch visitor passes') },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  // Masters > Approval Chain: no new requests while this flow is on Hold.
  const flowHold = await flowOnHoldResponse(Number(request.headers.get('x-company-id')) || 0, 'VISITOR_PASS');
  if (flowHold) return flowHold;
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const employeeId = await resolveOwnEmployeeId(userId);
  if (!employeeId) {
    return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      select: { companyId: true },
    });

    if (!employee) {
      return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
    }

    const data = parsed.data;
    const purposeErr = await purposeProblem(employee.companyId, data.visitorTypeValue, data.purposeValue);
    if (purposeErr) return NextResponse.json({ error: purposeErr }, { status: 400 });
    const gate = await findActiveGate(employee.companyId, data.gateId);
    if (!gate) {
      return NextResponse.json({ error: 'Select a valid gate for this visit' }, { status: 400 });
    }
    // QR validity and the scan cap are company settings (Visitor → Directory →
    // QR & Gate Rules) — an employee's request can't override them.
    const gateConfig = await loadVisitorGateConfig(employee.companyId);
    const qrValidMinutes = gateConfig.defaultQrValidMinutes;

    // Work permit → explicit date range. Gate pass → the visit day carries
    // the planned times; fall back to the whole day when they're missing.
    const isPermit = data.passType === 'WORK_PERMIT';
    const anchor = isPermit ? data.validFrom : data.visitDate;
    if (!anchor) {
      return NextResponse.json(
        { error: isPermit ? 'Valid From is required for a permit' : 'Visit Date is required for a pass' },
        { status: 400 }
      );
    }
    // No backdated requests — passes can only start from today/now
    // (5-min buffer so a "now" entry is not rejected).
    const todayIso = new Date().toISOString().slice(0, 10);
    if (anchor < todayIso) {
      return NextResponse.json({ error: 'Visitor pass can only be requested from the current date and time' }, { status: 400 });
    }
    if (isPermit && !data.validTo) {
      return NextResponse.json({ error: 'Valid To is required for a permit' }, { status: 400 });
    }
    const atTime = (time: string | null | undefined, fallback: string) =>
      new Date(`${anchor}T${time ?? fallback}:00`);
    const validFrom = data.validFrom
      ? new Date(`${data.validFrom}T00:00:00`)
      : atTime(data.plannedInTime, '00:00');
    if (validFrom.getTime() < Date.now() - 5 * 60 * 1000) {
      return NextResponse.json({ error: 'Visitor pass can only be requested from the current date and time' }, { status: 400 });
    }
    const validTo = data.validTo
      ? new Date(`${data.validTo}T23:59:59`)
      : atTime(data.plannedOutTime, '23:59');
    if (validTo.getTime() <= validFrom.getTime()) {
      return NextResponse.json({ error: 'Check-out time must be after check-in time' }, { status: 400 });
    }
    const visitDate = data.visitDate ? new Date(data.visitDate) : validFrom;

    const pass = await prisma.$transaction(async (tx) => {
      const gatePassNo = await generateGatePassNo(tx, employee.companyId, data.visitorTypeValue);
      const qrToken = generateQrToken();

      return await tx.visitorGatePass.create({
        data: {
          companyId: employee.companyId,
          gatePassNo,
          qrToken,
          passType: data.passType,
          status: 'PENDING_APPROVAL',
          visitorName: data.visitorName,
          mobileNo: data.mobileNo,
          email: data.email || null,
          address: data.address || null,
          visitorTypeValue: data.visitorTypeValue,
          partyName: data.partyName || null,
          purposeValue: data.purposeValue,
          visitDate,
          validFrom,
          validTo,
          plannedInTime: data.plannedInTime || null,
          plannedOutTime: data.plannedOutTime || null,
          noOfPersons: data.noOfPersons,
          foodRequired: data.foodRequired,
          foodCategory: data.foodCategory || null,
          foodType: data.foodType || null,
          gadgets: data.gadgets || null,
          qrValidMinutes,
          qrMaxScans: gateConfig.defaultQrMaxScans,
          gateId: gate.id,
          personToMeetId: employeeId,
          createdBy: userId,
        },
      });
    });

    await notifyEssRequest({
      kind: 'VISITOR_PASS',
      action: 'SUBMITTED',
      companyId: employee.companyId,
      employeeId,
      requestId: pass.id,
      period: formatPeriod(pass.visitDate),
      reason: `${data.visitorName} — ${data.purposeValue}`,
      linkPath: '/ess/visitor-approval',
    });

    return NextResponse.json(pass, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: safeErrorMessage(err, 'Failed to create visitor pass request') },
      { status: 500 }
    );
  }
}
