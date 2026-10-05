/**
 * Per-action audit trail for the visitor/gate module (BRD §7: every scan,
 * manual entry, update, exception, and status change must capture user,
 * timestamp, and action details).
 *
 * Fire-and-forget — a failed audit write must never break the gate action
 * it describes.
 */

import { prisma } from '@/lib/prisma';

export type VisitorAuditEntity = 'VISITOR' | 'GNR' | 'REPORT';

export function logVisitorAudit(
  companyId: number,
  entity: VisitorAuditEntity,
  entityId: number,
  action: string,
  actorUserId: number | null,
  detail?: string | null
) {
  prisma.visitorAuditLog
    .create({
      data: {
        companyId,
        entity,
        entityId,
        action,
        actorUserId,
        detail: detail ? detail.slice(0, 500) : null,
      },
    })
    .catch(() => {});
}

/** Every QR verify/scan attempt — success or denial — lands in VisitorScanLog. */
export function logVisitorScan(
  companyId: number,
  result: 'SUCCESS' | 'DENIED',
  opts: {
    visitorGatePassId?: number | null;
    token?: string | null;
    reason?: string | null;
    gateLocation?: string | null;
    scannedBy?: number | null;
  } = {}
) {
  prisma.visitorScanLog
    .create({
      data: {
        companyId,
        visitorGatePassId: opts.visitorGatePassId ?? null,
        token: opts.token ? opts.token.slice(0, 64) : null,
        result,
        reason: opts.reason ? opts.reason.slice(0, 300) : null,
        gateLocation: opts.gateLocation ? opts.gateLocation.slice(0, 50) : null,
        scannedBy: opts.scannedBy ?? null,
      },
    })
    .catch(() => {});
}
