import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { logVisitorScan } from '@/lib/visitor-audit';
import { gateMismatch, gateNameMap, getGateScope } from '@/lib/visitor-gate';

/**
 * QR token lookup — returns pass summary + validity flag.
 * Used by the gate scan box and QR verification.
 * Access is the same as view permission (any logged-in company user at the gate).
 *
 * Every call is a scan event: it is counted on the pass (qrScanCount), logged
 * to VisitorScanLog (success AND denial — the denied-scan audit the BRD asks
 * for), and blocked once the per-pass scan cap (qrMaxScans) is exceeded.
 */
export async function GET(request: NextRequest) {
  // The documented rule was never enforced (security audit 2026-11-07).
  const viewErr = await checkVisitorPermission(request, 'view');
  if (viewErr) return viewErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const token = request.nextUrl.searchParams.get('token');
  if (!token) return NextResponse.json({ error: 'Missing token' }, { status: 400 });

  const gateScope = await getGateScope(request, scope.companyId);
  // A gate login scans at its own gate; the lead/admin may name one.
  let gate = gateScope.kind === 'gate' ? gateScope.gateName : request.nextUrl.searchParams.get('gate') ?? null;
  const scannedBy = Number(request.headers.get('x-user-id')) || null;
  const deny = (reason: string, passId?: number | null) => {
    logVisitorScan(scope.companyId, 'DENIED', { visitorGatePassId: passId ?? null, token, reason, gateLocation: gate, scannedBy });
    return NextResponse.json({ error: reason }, { status: 400 });
  };

  const pass = await prisma.visitorGatePass.findFirst({
    where: { qrToken: token, companyId: scope.companyId, deletedAt: null },
    include: {
      company: { select: { name: true } },
      personToMeet: { select: { firstName: true, lastName: true } },
    },
  });

  if (!pass) return deny('Invalid QR');

  // Gate rule: a pass is only valid at the gate it was issued for. Checked
  // before the scan is counted so a wrong-gate scan doesn't burn the cap.
  const gateNames = await gateNameMap(scope.companyId);
  const wrongGate = gateMismatch(gateScope, pass, gateNames);
  if (wrongGate) return deny(wrongGate, pass.id);
  if (gateScope.kind === 'all' && !gate && pass.gateId) gate = gateNames.get(pass.gateId) ?? null;

  // Count this scan attempt and enforce the pass-level scan cap.
  const counted = await prisma.visitorGatePass.update({
    where: { id: pass.id },
    data: { qrScanCount: { increment: 1 } },
    select: { qrScanCount: true, qrMaxScans: true },
  });
  if (counted.qrScanCount > counted.qrMaxScans) {
    return deny(`Scan limit exceeded (${counted.qrMaxScans})`, pass.id);
  }

  if (pass.status !== 'APPROVED' && pass.status !== 'CHECKED_IN') {
    return deny(`Pass status is ${pass.status}; not valid at the gate`, pass.id);
  }

  const now = new Date();
  // Early check-in grace: the pass reads valid earlyCheckInGraceMinutes before
  // validFrom so a slightly-early visitor doesn't show as a denial.
  const { loadVisitorGateConfig } = await import('@/lib/visitorConfig');
  const cfg = await loadVisitorGateConfig(scope.companyId);
  const earliestIn = new Date(pass.validFrom.getTime() - cfg.earlyCheckInGraceMinutes * 60 * 1000);
  // A visitor already inside may still be checked out up to checkOutGraceMinutes
  // past the window's end (same rule the check-out route enforces).
  const latestOut = new Date(pass.validTo.getTime() + cfg.checkOutGraceMinutes * 60 * 1000);
  const windowOk = pass.status === 'CHECKED_IN' ? now <= latestOut : now >= earliestIn && now <= pass.validTo;
  const qrStart = pass.approvedAt ?? pass.createdAt;
  const qrExpiresAt = new Date(qrStart.getTime() + pass.qrValidMinutes * 60 * 1000);
  const qrOk = now <= qrExpiresAt;

  // Watchlist flag — a scanned visitor that matches an active watchlist row is
  // still shown but flagged so Security can deny at the gate.
  const watchHit = await prisma.visitorWatchlist.findFirst({
    where: {
      companyId: scope.companyId, isActive: true, deletedAt: null,
      OR: [
        ...(pass.mobileNo ? [{ mobileNo: pass.mobileNo }] : []),
        ...(pass.identityProofNumber ? [{ identityProofNumber: pass.identityProofNumber }] : []),
      ],
    },
    select: { reason: true },
  });

  const ok = windowOk && qrOk;
  const reason = !windowOk ? 'pass not within validity window' : !qrOk ? 'qr expired' : undefined;
  logVisitorScan(scope.companyId, ok ? 'SUCCESS' : 'DENIED', {
    visitorGatePassId: pass.id, token, reason: reason ?? null, gateLocation: gate, scannedBy,
  });

  return NextResponse.json({
    ok,
    reason,
    photoRequired: cfg.photoRequiredOnCheckIn,
    watchlist: watchHit ? watchHit.reason : null,
    pass: {
      id: pass.id,
      gatePassNo: pass.gatePassNo,
      visitorName: pass.visitorName,
      mobileNo: pass.mobileNo,
      visitorTypeValue: pass.visitorTypeValue,
      purposeValue: pass.purposeValue,
      personToMeet: `${pass.personToMeet.firstName} ${pass.personToMeet.lastName}`,
      status: pass.status,
      gateId: pass.gateId,
      gateName: pass.gateId ? gateNames.get(pass.gateId) ?? null : null,
      isWalkIn: pass.isWalkIn,
      photoUrl: pass.photoUrl,
      validFrom: pass.validFrom,
      validTo: pass.validTo,
      plannedInTime: pass.plannedInTime,
      plannedOutTime: pass.plannedOutTime,
      checkInTime: pass.checkInTime,
      checkOutTime: pass.checkOutTime,
      scansLeft: Math.max(0, counted.qrMaxScans - counted.qrScanCount),
      qrExtensionPending: pass.qrExtensionPending,
      qrExpired: !qrOk,
    },
  });
}
