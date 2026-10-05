import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createClient() {
  return new PrismaClient({
    log: ['error', 'warn'],
  });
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
    typeof client.exitClearanceCheck?.findMany === 'function'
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
