/**
 * runAppSync (src/lib/appAttendanceSync.ts) reads the biometric and app feeds
 * independently: the ERP database being unreachable must not stop the device
 * punches from being merged. Every collaborator is mocked — no database or
 * network is touched.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  runUpdates: [] as Array<{ status: string; error?: string; daysCreated: number }>,
  merged: [] as Array<{ employeeId: number; source: string; outTime?: Date | null }>,
  deviceDays: vi.fn(),
  appDays: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    attendanceSyncRun: {
      create: vi.fn(async () => ({ id: 1 })),
      update: vi.fn(async ({ data }: { data: { status: string; error?: string; daysCreated: number } }) => {
        h.runUpdates.push(data);
        return data;
      }),
      findFirst: vi.fn(async () => null),
      delete: vi.fn(),
    },
  },
}));
vi.mock('@/lib/biometricApi', () => ({
  biometricApiConfigured: () => true,
  fetchDeviceDailyAttendance: h.deviceDays,
}));
vi.mock('@/lib/appAttendanceDb', () => ({
  fetchAppAttendance: h.appDays,
  fetchDeviceAttendance: vi.fn(),
}));
vi.mock('@/lib/biometricSync', () => ({
  buildEmployeeLookup: vi.fn(async () => ({})),
  resolveDeviceUser: (_lookup: unknown, code: string) => (code === 'E022' ? 22 : null),
}));
vi.mock('@/lib/attendanceMerge', () => ({
  appMergeEnabled: () => true,
  recordSourceContribution: vi.fn(async (_db: unknown, employeeId: number, _date: Date, source: string, data?: { outTime: Date | null }) => {
    h.merged.push({ employeeId, source, ...(data && data.outTime !== undefined ? { outTime: data.outTime } : {}) });
  }),
  reconcileAttendanceDay: vi.fn(async () => 'created'),
}));
vi.mock('@/lib/biometricConversion', () => ({
  refreshSummariesForCalendarMonth: vi.fn(),
  resolveEmployeeShiftConfig: vi.fn(async () => ({})),
}));
vi.mock('@/lib/attendanceSourceToggles', () => ({
  isBiometricSyncEnabledForCompany: async () => true,
  isAppSyncEnabledForCompany: async () => true,
}));

import { runAppSync } from '@/lib/appAttendanceSync';

const DAY = new Date(Date.UTC(2026, 10, 2));
const OPTS = { companyId: 1, rangeStart: DAY, rangeEnd: DAY, trigger: 'scheduled' as const, biometricSource: 'api' as const };
const deviceDay = { userid: 'E022', username: 'Madubalan', date: DAY, firstIn: { at: new Date(Date.UTC(2026, 10, 2, 9, 40)) }, lastOut: null, eventCount: 1 };

beforeEach(() => {
  h.runUpdates = [];
  h.merged = [];
  h.deviceDays.mockReset();
  h.appDays.mockReset();
  process.env.BIOMETRIC_SYNC_ENABLED = 'true';
});

describe('runAppSync — one feed down', () => {
  it('ERP database unreachable: device punches are still merged, run logged as failed with the reason', async () => {
    h.deviceDays.mockResolvedValue([deviceDay]);
    h.appDays.mockRejectedValue(new Error('Failed to connect to 192.168.1.150:1433 in 15000ms'));

    const outcome = await runAppSync(OPTS);

    expect(h.merged).toEqual([{ employeeId: 22, source: 'biometric', outTime: null }]);
    expect(outcome.daysCreated).toBe(1);
    expect(outcome.status).toBe('failed');
    expect(outcome.error).toContain('App feed: Failed to connect to 192.168.1.150');
    expect(h.runUpdates.at(-1)?.status).toBe('failed');
  });

  it('both feeds down: nothing merged, run failed', async () => {
    h.deviceDays.mockRejectedValue(new Error('fetch failed'));
    h.appDays.mockRejectedValue(new Error('Failed to connect'));

    const outcome = await runAppSync(OPTS);

    expect(h.merged).toEqual([]);
    expect(outcome.status).toBe('failed');
    expect(outcome.error).toContain('Biometric feed: fetch failed');
    expect(outcome.error).toContain('App feed: Failed to connect');
  });

  it('both feeds up: run succeeds', async () => {
    h.deviceDays.mockResolvedValue([deviceDay]);
    h.appDays.mockResolvedValue([]);

    const outcome = await runAppSync(OPTS);

    expect(outcome.status).toBe('success');
    expect(h.runUpdates.at(-1)?.status).toBe('success');
  });

  it("a device day whose lastOut equals firstIn is one punch, not a check-out", async () => {
    const at = new Date(Date.UTC(2026, 10, 3, 9, 36));
    h.deviceDays.mockResolvedValue([{ ...deviceDay, firstIn: { at }, lastOut: { at } }]);
    h.appDays.mockResolvedValue([]);

    await runAppSync(OPTS);

    expect(h.merged).toEqual([{ employeeId: 22, source: "biometric", outTime: null }]);
  });
});
