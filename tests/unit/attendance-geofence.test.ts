/**
 * checkPunchGeofence (src/lib/attendancePunch.ts) — the web punch location
 * rule. Prisma is mocked; no database is touched.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  links: [] as Array<{ site: { name: string; latitude: number | null; longitude: number | null; radiusMeters: number | null } }>,
  anywhere: false,
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    employeeAttendanceSite: { findMany: vi.fn(async () => h.links) },
    employee: { findUnique: vi.fn(async () => ({ webPunchAnywhere: h.anywhere })) },
  },
}));

import { checkPunchGeofence } from '@/lib/attendancePunch';

// Two points ~150 m and ~1.2 km apart (1° latitude ≈ 111.2 km).
const OFFICE = { lat: 12.74, lon: 77.82 };
const NEAR = { lat: OFFICE.lat + 150 / 111_200, lon: OFFICE.lon };
const FAR = { lat: OFFICE.lat + 1200 / 111_200, lon: OFFICE.lon };
const site = (name: string, radiusMeters: number | null, lat: number | null = OFFICE.lat, lon: number | null = OFFICE.lon) => ({
  site: { name, latitude: lat, longitude: lon, radiusMeters },
});

beforeEach(() => {
  h.links = [];
  h.anywhere = false;
});

describe('checkPunchGeofence', () => {
  it('no sites assigned: allowed anywhere', async () => {
    expect(await checkPunchGeofence(1, FAR.lat, FAR.lon)).toBeNull();
  });

  it('inside the site radius (default 200 m): allowed', async () => {
    h.links = [site('Hosur Office', null)];
    expect(await checkPunchGeofence(1, NEAR.lat, NEAR.lon)).toBeNull();
  });

  it('outside every site: refused, naming the nearest site and the distance', async () => {
    h.links = [site('Hosur Office', 200)];
    const msg = await checkPunchGeofence(1, FAR.lat, FAR.lon);
    expect(msg).toMatch(/^You are 1\.2 km from Hosur Office\. Web punch is allowed only within 200 m/);
  });

  it('inside any one of several sites: allowed', async () => {
    h.links = [site('Chennai Office', 200, 13.0, 80.2), site('Hosur Office', 200)];
    expect(await checkPunchGeofence(1, NEAR.lat, NEAR.lon)).toBeNull();
  });

  it('a site without coordinates is not checked', async () => {
    h.links = [site('Customer site', 200, null, null)];
    expect(await checkPunchGeofence(1, FAR.lat, FAR.lon)).toBeNull();
  });

  it('a larger site radius is respected', async () => {
    h.links = [site('Campus', 1500)];
    expect(await checkPunchGeofence(1, FAR.lat, FAR.lon)).toBeNull();
  });

  it('"punch from anywhere" ticked: allowed far from the assigned site', async () => {
    h.links = [site('Hosur Office', 100)];
    h.anywhere = true;
    expect(await checkPunchGeofence(1, FAR.lat, FAR.lon)).toBeNull();
  });

  it('"punch from anywhere" not ticked: the site check still applies', async () => {
    h.links = [site('Hosur Office', 100)];
    expect(await checkPunchGeofence(1, FAR.lat, FAR.lon)).toMatch(/^You are 1\.2 km from Hosur Office/);
  });
});
