/**
 * Security unit tests (security audit 2026-11-07) — pure code, NO database.
 *
 * Unlike vitest.config.mts this does not load .env (whose DATABASE_URL points
 * at a shared/live database), so it is safe to run anywhere, including CI:
 *
 *   npx vitest run -c vitest.security.config.mts
 *
 * Includes the route-coverage test that fails the build when a new API route
 * ships without an authentication / permission check.
 */
import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/security/**/*.test.ts'],
    env: {
      JWT_SECRET: 'unit-test-secret-not-used-anywhere-else-0123456789abcdef',
      // Test-only key (32 zero-ish bytes); never a real one.
      ENCRYPTION_KEY: 'dGVzdC1rZXktdGVzdC1rZXktdGVzdC1rZXktdGVzdC0=',
      // A syntactically valid URL so the Prisma client can be constructed; tests never connect.
      DATABASE_URL: 'sqlserver://127.0.0.1:1;database=none;user=none;password=none;trustServerCertificate=true',
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
