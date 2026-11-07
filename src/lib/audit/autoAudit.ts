/**
 * Automatic audit trail — runtime glue (see autoAuditCore.ts for the rules).
 *
 * Called from the Prisma query extension (src/lib/prisma.ts) after every
 * successful write. Only writes made during a signed-in request are recorded:
 * the proxy stamps each such request with x-user-id and a fresh x-request-id
 * (neither can be sent by the client). Background jobs, scripts and public
 * pages have neither and are skipped — their own logs cover them.
 *
 * Rows are buffered per request and written once, after the response
 * (`after()`), with the un-extended client: the business request is never
 * slowed down or held in a transaction by the audit, and a failure to audit
 * is logged, never thrown. Rows for a record created in a transaction that
 * then rolled back are dropped (the record does not exist at flush time).
 */

import { after } from 'next/server';
import { headers } from 'next/headers';
import type { PrismaClient } from '@prisma/client';
import { buildAuditRow, finaliseRows, isAuditedWrite, type AuditContext, type AuditRowData } from './autoAuditCore';

type Store = { sink: PrismaClient | null; pending: Map<string, AuditRowData[]> };
const g = globalThis as unknown as { __hrmsAutoAudit?: Store };
const store: Store = g.__hrmsAutoAudit ?? (g.__hrmsAutoAudit = { sink: null, pending: new Map() });

/** Safety valve: never hold more than this many open requests' rows in memory. */
const MAX_PENDING_REQUESTS = 500;

/** The client audit rows are written with — the base PrismaClient, without the query extension. */
export function initAutoAudit(sink: PrismaClient) {
  store.sink = sink;
}

function firstIp(h: Headers): string | null {
  const fwd = h.get('x-forwarded-for');
  const ip = (fwd ? fwd.split(',')[0] : h.get('x-real-ip'))?.trim();
  return ip ? ip.slice(0, 45) : null;
}

/** The signed-in request this code runs in, or null (background job, script, public page, build). */
export async function currentAuditContext(): Promise<AuditContext | null> {
  try {
    const h = await headers();
    const userId = Number(h.get('x-user-id'));
    const requestId = h.get('x-request-id');
    if (!userId || !requestId) return null;
    const companyId = Number(h.get('x-company-id'));
    return { requestId, userId, companyId: Number.isFinite(companyId) && companyId > 0 ? companyId : null, ipAddress: firstIp(h) };
  } catch {
    return null; // not inside a request
  }
}

/** This request's id, so a hand-written audit() row and the automatic rows share a correlation id. */
export async function currentRequestId(): Promise<string | null> {
  return (await currentAuditContext())?.requestId ?? null;
}

/** Record one successful Prisma write. Never throws. */
export async function recordWrite(model: string | undefined, operation: string, args: unknown, result: unknown): Promise<void> {
  try {
    if (!store.sink || !isAuditedWrite(model, operation)) return;
    const ctx = await currentAuditContext();
    if (!ctx) return;
    const row = buildAuditRow(model, operation, args, result, ctx);
    if (!row) return;
    const rows = store.pending.get(ctx.requestId);
    if (rows) {
      rows.push(row);
      return;
    }
    if (store.pending.size >= MAX_PENDING_REQUESTS) {
      const oldest = store.pending.keys().next().value;
      if (oldest) store.pending.delete(oldest);
    }
    store.pending.set(ctx.requestId, [row]);
    after(() => flush(ctx.requestId));
  } catch (err) {
    console.error('[auto-audit] could not record a write:', err);
  }
}

function lowerFirst(s: string) {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

/** Drop CREATE rows whose record is gone by now — the transaction that made it rolled back. */
async function dropRolledBack(sink: PrismaClient, rows: AuditRowData[]): Promise<AuditRowData[]> {
  const byModel = new Map<string, number[]>();
  for (const r of rows) {
    if (r.action === 'CREATE' && r.entityId != null) {
      const ids = byModel.get(r.entityType) ?? [];
      ids.push(r.entityId);
      byModel.set(r.entityType, ids);
    }
  }
  const missing = new Set<string>();
  for (const [model, ids] of byModel) {
    if (ids.length > 200) continue;
    try {
      const delegate = (sink as unknown as Record<string, { findMany?: (a: unknown) => Promise<Array<{ id: number }>> }>)[lowerFirst(model)];
      if (!delegate?.findMany) continue;
      const found = new Set((await delegate.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((x) => x.id));
      for (const id of ids) if (!found.has(id)) missing.add(`${model}#${id}`);
    } catch {
      /* a model without a numeric id — keep its rows */
    }
  }
  return missing.size ? rows.filter((r) => !(r.action === 'CREATE' && missing.has(`${r.entityType}#${r.entityId}`))) : rows;
}

async function flush(requestId: string): Promise<void> {
  const rows = store.pending.get(requestId);
  store.pending.delete(requestId);
  const sink = store.sink;
  if (!rows?.length || !sink) return;
  try {
    // Rows the route wrote itself with audit() (same correlation id) are richer — keep those, skip ours.
    const explicitRows = await sink.auditLog.findMany({
      where: { correlationId: requestId },
      select: { entityType: true, entityId: true },
    });
    const explicit = new Set(explicitRows.filter((r) => r.entityId != null).map((r) => `${r.entityType}#${r.entityId}`));
    const data = finaliseRows(await dropRolledBack(sink, rows), explicit);
    if (data.length) await sink.auditLog.createMany({ data });
  } catch (err) {
    console.error('[auto-audit] could not write audit rows:', err);
  }
}
