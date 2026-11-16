import { PrismaClient } from '@prisma/client';
import { decryptResult, encryptArgs } from './fieldEncryption';
import { initAutoAudit, recordWrite } from './audit/autoAudit';
import { withDbRetry } from './dbRetry';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaConnectPromise: Promise<void> | undefined;
};

function createClient() {
  const base = new PrismaClient({
    log: ['error', 'warn'],
  });
  // Connect eagerly and store the promise so routes can await it before
  // their first query, avoiding "Engine is not yet connected" on hot-reload.
  globalForPrisma.prismaConnectPromise = base.$connect().catch(() => {});
  // Transparent at-rest encryption of bank account / Aadhaar columns
  // (security audit 2026-11-07, M5 — see src/lib/fieldEncryption.ts). The
  // extension only adds query hooks, so the client keeps PrismaClient's shape;
  // the cast keeps every existing `PrismaClient` / transaction type as it was.
  // Automatic audit trail (2026-11-08): every successful write made during a
  // signed-in request is recorded in AuditLog — see src/lib/audit/autoAudit.ts.
  // Audit rows are written with `base`, so they never pass through this hook.
  initAutoAudit(base);
  const client = base.$extends({
    name: 'field-encryption',
    query: {
      async $allOperations(params) {
        const { model, operation, args, query } = params;
        encryptArgs(model, operation, args);
        // A short network stall (VPN / Wi-Fi) fails a query before it reaches the server —
        // retry those (src/lib/dbRetry.ts). Not inside a transaction: there the connection
        // belongs to the transaction, so the caller's own error handling decides.
        const inTransaction = Boolean((params as { __internalParams?: { transaction?: unknown } }).__internalParams?.transaction);
        const raw = inTransaction
          ? await query(args)
          : await withDbRetry(() => query(args), {
              onRetry: (err, n) =>
                console.warn(`[prisma] ${model ?? ''}.${operation}: database not reachable (${(err as { code?: string }).code}) — retry ${n}`),
            });
        const result = decryptResult(raw);
        await recordWrite(model, operation, args, result);
        return result;
      },
    },
  });
  return client as unknown as PrismaClient;
}

/**
 * Await this before the first Prisma query in any route that could be hit
 * immediately after a hot-reload (before the engine finishes starting).
 * Retries $connect() up to 3× with 500ms back-off if the engine is slow.
 */
export async function ensureDbConnected(): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await globalForPrisma.prismaConnectPromise;
      return;
    } catch {
      if (attempt === 2) throw new Error('Database engine failed to connect');
      // Refresh the connect promise and wait 500ms before retrying
      globalForPrisma.prismaConnectPromise = prisma.$connect().catch((e: Error) => {
        console.error('[prisma] $connect retry failed:', e.message);
        throw e;
      });
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

/**
 * Reuse one PrismaClient in dev (hot reload), but drop a stale singleton
 * that was created before `prisma generate` added new models. Otherwise
 * `prisma.jobDescription.findMany` throws "Cannot read properties of
 * undefined (reading 'findMany')".
 */
function isCurrentClient(client: PrismaClient): boolean {
  return (
    typeof client.jobDescription?.findMany === 'function' &&
    typeof client.bankFileTemplate?.findMany === 'function' &&
    typeof client.kra?.findMany === 'function' &&
    typeof client.employeeGoalSet?.findMany === 'function' &&
    typeof client.recruitmentApplicant?.findMany === 'function' &&
    typeof client.generatedHrLetter?.findMany === 'function' &&
    typeof client.fnFSettlementLine?.findMany === 'function' &&
    typeof client.exitClearanceCheck?.findMany === 'function' &&
    typeof client.siteVisitLog?.findMany === 'function'
  );
}

function resolveClient(): PrismaClient {
  const existing = globalForPrisma.prisma;
  if (existing && isCurrentClient(existing)) {
    return existing;
  }
  // A stale client is about to be replaced and abandoned — without this it
  // keeps its pooled connections open indefinitely (nothing else references
  // it to ever call $disconnect()). Across a long dev session with repeated
  // hot-reloads this leaks connections one PrismaClient at a time until the
  // DB's real connection ceiling is hit and every background scheduler
  // (biometricScheduler, notification/dispatcher, announcement-scheduler)
  // starts failing with "Timed out fetching a new connection from the
  // connection pool". Closing it here is what was missing.
  if (existing) {
    void existing.$disconnect().catch(() => {});
  }
  return createClient();
}

export const prisma = resolveClient();

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
