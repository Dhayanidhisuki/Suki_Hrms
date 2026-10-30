/**
 * Overdue-visitor scanner (BRD §4): a visitor still CHECKED_IN past the
 * approved departure time (validTo) is overdue — Security and the host are
 * alerted once per visit via VISITOR_OVERDUE.
 *
 * Runs in-process every OVERDUE_INTERVAL_MS, same pattern as the biometric /
 * notification schedulers started from instrumentation.ts.
 */

import { prisma } from '@/lib/prisma';
import { notifyVisitorEvent } from '@/lib/visitor-notifications';
import { logVisitorAudit } from '@/lib/visitor-audit';
import { istWallNow } from '@/lib/istClock';

const INTERVAL_MS = 15 * 60 * 1000; // 15 min

/**
 * A pass nobody checked in with by the end of its window (validTo) is no
 * longer usable: mark it EXPIRED so it leaves the Approved list and its QR is
 * refused at the gate. Covers approved passes and ones still waiting for approval.
 */
export async function runVisitorExpiryScan(): Promise<{ expired: number }> {
  const now = istWallNow();
  const stale = await prisma.visitorGatePass.findMany({
    where: {
      deletedAt: null,
      status: { in: ['APPROVED', 'PENDING_APPROVAL'] },
      checkInTime: null,
      validTo: { lt: now },
    },
    select: { id: true, companyId: true, gatePassNo: true, status: true, validTo: true },
    take: 500,
  });
  let expired = 0;
  for (const pass of stale) {
    // Claim the row by status so a concurrent scan or a late check-in can't be overwritten.
    const done = await prisma.visitorGatePass.updateMany({
      where: { id: pass.id, status: pass.status, checkInTime: null },
      data: { status: 'EXPIRED' },
    });
    if (done.count === 0) continue;
    expired += 1;
    logVisitorAudit(pass.companyId, 'VISITOR', pass.id, 'EXPIRED', null,
      `Not checked in by ${pass.validTo.toISOString()} (was ${pass.status})`);
  }
  return { expired };
}

export async function runVisitorOverdueScan(): Promise<{ flagged: number }> {
  const now = istWallNow();
  const overdue = await prisma.visitorGatePass.findMany({
    where: {
      deletedAt: null,
      status: 'CHECKED_IN',
      validTo: { lt: now },
      overdueNotifiedAt: null,
    },
    select: {
      id: true,
      companyId: true,
      gatePassNo: true,
      visitorName: true,
      validTo: true,
      checkInGate: true,
      gateId: true,
      personToMeet: { select: { user: { select: { email: true } } } },
    },
    take: 200,
  });

  // Security desk = company users whose role holds visitor.gate.checkin —
  // plus the per-company escalation contact from VisitorGateConfig.
  // Resolved once per affected company, cached per run.
  // A gate's overstay alert goes to that gate's login plus the all-gates users
  // (Security Lead, admin) — not to the other gates' logins.
  const securityCache = new Map<string, string[]>();
  const securityRecipients = async (companyId: number, gateId: number | null): Promise<string[]> => {
    const cacheKey = `${companyId}:${gateId ?? 'none'}`;
    const cached = securityCache.get(cacheKey);
    if (cached) return cached;
    const [users, cfg] = await Promise.all([
      prisma.user.findMany({
        where: {
          companyId, isActive: true,
          ...(gateId ? { OR: [{ gateId: null }, { gateId }] } : { gateId: null }),
          role: {
            isActive: true, deletedAt: null,
            rolePermissions: {
              some: {
                permission: {
                  module: 'visitor', action: 'checkin', isActive: true, deletedAt: null,
                  OR: [{ submodule: null }, { submodule: '*' }, { submodule: 'gate' }],
                },
              },
            },
          },
        },
        select: { email: true },
      }),
      prisma.visitorGateConfig.findUnique({ where: { companyId }, select: { overdueEscalationEmpId: true } }),
    ]);
    const addrs = users.map((u) => u.email);
    if (cfg?.overdueEscalationEmpId) {
      const esc = await prisma.employee.findFirst({
        where: { id: cfg.overdueEscalationEmpId, companyId, deletedAt: null },
        select: { user: { select: { email: true } } },
      });
      if (esc?.user?.email) addrs.push(esc.user.email);
    }
    const unique = [...new Set(addrs)];
    securityCache.set(cacheKey, unique);
    return unique;
  };

  for (const pass of overdue) {
    // Claim the row first so a concurrent scan can't double-notify.
    const claimed = await prisma.visitorGatePass.updateMany({
      where: { id: pass.id, overdueNotifiedAt: null },
      data: { overdueNotifiedAt: now },
    });
    if (claimed.count === 0) continue;

    const security = await securityRecipients(pass.companyId, pass.gateId).catch(() => [] as string[]);
    const hostEmail = pass.personToMeet?.user?.email ?? null;

    notifyVisitorEvent({
      companyId: pass.companyId,
      event: 'VISITOR_OVERDUE',
      recipients: [
        ...(hostEmail ? [{ channel: 'IN_APP' as const, address: hostEmail }] : []),
        ...security.filter((e) => e !== hostEmail).map((address) => ({ channel: 'IN_APP' as const, address })),
      ],
      subject: `Visitor overdue — ${pass.gatePassNo}`,
      body: `Visitor ${pass.visitorName} (pass ${pass.gatePassNo}) is still inside past the approved departure time ${pass.validTo.toLocaleString()}.`,
      visitorGatePassId: pass.id,
    });
    logVisitorAudit(pass.companyId, 'VISITOR', pass.id, 'OVERDUE_FLAGGED', null,
      `Still inside past ${pass.validTo.toISOString()} (gate: ${pass.checkInGate ?? 'n/a'})`);
  }

  return { flagged: overdue.length };
}

export function startVisitorOverdueScheduler() {
  const g = globalThis as unknown as { __visitorOverdueStarted?: boolean };
  if (g.__visitorOverdueStarted) return;
  g.__visitorOverdueStarted = true;

  const tick = () => {
    runVisitorExpiryScan().catch(() => {});
    runVisitorOverdueScan().catch(() => {});
  };
  setTimeout(tick, 60_000); // let the app settle before the first scan
  setInterval(tick, INTERVAL_MS);
  console.log('[visitor-overdue] scheduler started: every 15min (also expires unused passes)');
}
