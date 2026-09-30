/**
 * ESS my-profile endpoints through the real route handlers (TESTCO).
 *
 * Covers the self-service contract: the session's userId resolves the
 * employee (never an id in the URL), contact/emergency-contact writes land
 * immediately, and the photo upload/remove round-trips profilePhotoPath.
 * Written alongside the /ess/profile page rework — the assertions that would
 * have caught its bugs are the ones about the `mobile` field round-tripping
 * and `fatherName`/`profilePhotoPath`/`id` existing in the GET response.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { NextRequest } from 'next/server';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '@/lib/prisma';
import { testTenant, req, createEmployee, createUser, purgeEmployee, purgeUser, type TestAuth } from './employee-helpers';

const BASE = 'http://localhost/api/workforce/my-profile';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('0000000d49484452000000010000000108060000001f15c489', 'hex'),
  Buffer.from('0000000a49444154789c6360000000020001e221bc330000000049454e44ae426082', 'hex'),
]);

let auth: TestAuth;
let unlinkedAuth: TestAuth;
let companyId: number;
let employeeId: number;
let userId: number;
let unlinkedUserId: number;

function uploadReq(url: string, auth: TestAuth, file: { name: string; type: string; bytes: Buffer } | null, method = 'POST') {
  const headers = new Headers({
    'x-user-id': String(auth.userId),
    'x-role-id': String(auth.roleId),
    'x-role-code': auth.roleCode,
    'x-company-id': String(auth.companyId),
    'x-is-superadmin': 'false',
  });
  const form = new FormData();
  if (file) form.append('file', new File([new Uint8Array(file.bytes)], file.name, { type: file.type }));
  return new NextRequest(new URL(url), { method, headers, body: method === 'POST' ? form : undefined });
}

beforeAll(async () => {
  const t = await testTenant();
  companyId = t.companyId;
  const user = await createUser(companyId, t.hrRoleId, 'ess-profile');
  userId = user.id;
  const unlinked = await createUser(companyId, t.viewerRoleId, 'ess-profile-nolink');
  unlinkedUserId = unlinked.id;
  const emp = await createEmployee(t.adminAuth, { firstName: 'Ess', lastName: 'Profile', fatherName: 'Profile Father' });
  employeeId = emp.id;
  await prisma.employee.update({ where: { id: employeeId }, data: { userId } });
  auth = { userId, roleId: t.hrRoleId, companyId, roleCode: 'hr-admin' };
  unlinkedAuth = { userId: unlinkedUserId, roleId: t.viewerRoleId, companyId, roleCode: 'hr-viewer' };
});

afterAll(async () => {
  await prisma.employee.updateMany({ where: { id: employeeId }, data: { userId: null } });
  await purgeEmployee(employeeId);
  await purgeUser(userId);
  await purgeUser(unlinkedUserId);
  await rm(path.join(process.cwd(), 'uploads', 'employees', String(employeeId)), { recursive: true, force: true });
});

describe('GET /api/workforce/my-profile', () => {
  it('returns the caller’s own profile with photo/father-name fields', async () => {
    const { GET } = await import('@/app/api/workforce/my-profile/route');
    const res = await GET(req(BASE, { auth }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.id).toBe(employeeId);
    expect(body.fatherName).toBe('Profile Father');
    expect(body).toHaveProperty('profilePhotoPath');
    expect(body).toHaveProperty('employeeCode');
    expect(body).toHaveProperty('emergencyContacts');
    expect(body).toHaveProperty('pan');
    expect(body).toHaveProperty('aadhaar');
  });

  it('403s when the login has no linked employee record', async () => {
    const { GET } = await import('@/app/api/workforce/my-profile/route');
    const res = await GET(req(BASE, { auth: unlinkedAuth }));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/no linked employee/i);
  });

  it('401s without a session user id', async () => {
    const { GET } = await import('@/app/api/workforce/my-profile/route');
    const res = await GET(req(BASE, { auth: { ...auth, userId: 0 } }));
    expect(res.status).toBe(401);
  });
});

describe('PUT /api/workforce/my-profile/contact', () => {
  it('upserts contact details and copies permanent→present when sameAsPermanent', async () => {
    const { PUT } = await import('@/app/api/workforce/my-profile/contact/route');
    const res = await PUT(
      req(`${BASE}/contact`, {
        method: 'PUT',
        auth,
        body: {
          permanentAddressLine1: '1 Permanent St',
          permanentCity: 'Chennai',
          permanentState: 'TN',
          permanentPincode: '600001',
          permanentMobile: '9998887776',
          sameAsPermanent: true,
          // Present fields deliberately different — the server must overwrite them.
          presentAddressLine1: 'WRONG',
          presentCity: 'WRONG',
          presentMobile: '0',
        },
      }),
    );
    expect(res.status).toBe(200);
    const row = await prisma.employeeContactDetails.findUnique({ where: { employeeId } });
    expect(row?.permanentCity).toBe('Chennai');
    expect(row?.presentAddressLine1).toBe('1 Permanent St');
    expect(row?.presentCity).toBe('Chennai');
    expect(row?.presentMobile).toBe('9998887776');
  });
});

describe('emergency contacts', () => {
  it('POST persists mobile and enforces the single-primary invariant', async () => {
    const { POST } = await import('@/app/api/workforce/my-profile/emergency-contacts/route');
    const first = await POST(
      req(`${BASE}/emergency-contacts`, {
        method: 'POST',
        auth,
        body: { contactName: 'Amma', relationship: 'Mother', mobile: '9876501234', isPrimary: true },
      }),
    );
    expect(first.status).toBe(201);
    const second = await POST(
      req(`${BASE}/emergency-contacts`, {
        method: 'POST',
        auth,
        body: { contactName: 'Appa', relationship: 'Father', mobile: '9876501235', isPrimary: true },
      }),
    );
    expect(second.status).toBe(201);

    const rows = await prisma.employeeEmergencyContact.findMany({ where: { employeeId }, orderBy: { id: 'asc' } });
    expect(rows).toHaveLength(2);
    // Regression: the page used to send `phoneNumber`, which zod stripped —
    // the contact saved with no phone at all. Assert the real column lands.
    expect(rows[0].mobile).toBe('9876501234');
    expect(rows[1].mobile).toBe('9876501235');
    // Second primary flips the first — only one isPrimary per employee.
    expect(rows[0].isPrimary).toBe(false);
    expect(rows[1].isPrimary).toBe(true);
  });

  it('PUT edits a contact; DELETE removes it; neither touches another employee’s rows', async () => {
    const { PUT, DELETE } = await import('@/app/api/workforce/my-profile/emergency-contacts/route');
    const mine = await prisma.employeeEmergencyContact.findFirst({ where: { employeeId }, orderBy: { id: 'asc' } });
    const edited = await PUT(
      req(`${BASE}/emergency-contacts?id=${mine!.id}`, {
        method: 'PUT',
        auth,
        body: { contactName: 'Amma Updated', relationship: 'Mother', mobile: '1112223334', isPrimary: false },
      }),
    );
    expect(edited.status).toBe(200);
    expect((await prisma.employeeEmergencyContact.findUnique({ where: { id: mine!.id } }))?.contactName).toBe('Amma Updated');

    // An id belonging to somebody else must 404, not delete.
    const t = await testTenant();
    const otherEmp = await createEmployee(t.adminAuth, { firstName: 'Other', lastName: 'Employee' });
    try {
      const other = await prisma.employeeEmergencyContact.create({
        data: { employeeId: otherEmp.id, contactName: 'NotYours', relationship: 'x' },
      });
      const res = await DELETE(req(`${BASE}/emergency-contacts?id=${other.id}`, { method: 'DELETE', auth }));
      expect(res.status).toBe(404);
      expect(await prisma.employeeEmergencyContact.findUnique({ where: { id: other.id } })).not.toBeNull();
    } finally {
      await purgeEmployee(otherEmp.id);
    }

    const res = await DELETE(req(`${BASE}/emergency-contacts?id=${mine!.id}`, { method: 'DELETE', auth }));
    expect(res.status).toBe(200);
    expect(await prisma.employeeEmergencyContact.findUnique({ where: { id: mine!.id } })).toBeNull();
  });
});

describe('POST /api/auth/change-password', () => {
  it('rejects a wrong current password, accepts the right one, rotates the hash', async () => {
    const bcrypt = (await import('bcryptjs')).default;
    await prisma.user.update({ where: { id: userId }, data: { passwordHash: await bcrypt.hash('old-pass-123', 10) } });
    const { POST } = await import('@/app/api/auth/change-password/route');

    const wrong = await POST(req('http://localhost/api/auth/change-password', { method: 'POST', auth, body: { currentPassword: 'nope', newPassword: 'new-pass-456' } }));
    expect(wrong.status).toBe(400);

    const short = await POST(req('http://localhost/api/auth/change-password', { method: 'POST', auth, body: { currentPassword: 'old-pass-123', newPassword: 'x' } }));
    expect(short.status).toBe(400);

    const ok = await POST(req('http://localhost/api/auth/change-password', { method: 'POST', auth, body: { currentPassword: 'old-pass-123', newPassword: 'new-pass-456' } }));
    expect(ok.status).toBe(200);

    const fresh = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
    expect(await bcrypt.compare('new-pass-456', fresh!.passwordHash)).toBe(true);
    expect(await bcrypt.compare('old-pass-123', fresh!.passwordHash)).toBe(false);
  });
});

describe('profile photo', () => {
  it('POST uploads an image, GET reflects it, DELETE clears it', async () => {
    const { POST, DELETE } = await import('@/app/api/workforce/my-profile/photo/route');
    const up = (await POST(uploadReq(`${BASE}/photo`, auth, { name: 'face.png', type: 'image/png', bytes: PNG })))!;
    expect(up.status).toBe(200);
    const { profilePhotoPath } = await up.json();
    expect(profilePhotoPath).toMatch(new RegExp(`^/api/uploads/employees/${employeeId}/`));
    expect((await prisma.employee.findUnique({ where: { id: employeeId }, select: { profilePhotoPath: true } }))?.profilePhotoPath).toBe(profilePhotoPath);

    const { GET } = await import('@/app/api/workforce/my-profile/route');
    const profile = await (await GET(req(BASE, { auth }))).json();
    expect(profile.profilePhotoPath).toBe(profilePhotoPath);

    const del = (await DELETE(uploadReq(`${BASE}/photo`, auth, null, 'DELETE')))!;
    expect(del.status).toBe(200);
    expect((await prisma.employee.findUnique({ where: { id: employeeId }, select: { profilePhotoPath: true } }))?.profilePhotoPath).toBeNull();
  });

  it('rejects a non-image upload with 400', async () => {
    const { POST } = await import('@/app/api/workforce/my-profile/photo/route');
    const res = (await POST(uploadReq(`${BASE}/photo`, auth, { name: 'notes.txt', type: 'text/plain', bytes: Buffer.from('hi') })))!;
    expect(res.status).toBe(400);
  });

  it('403s for a login with no linked employee', async () => {
    const { POST } = await import('@/app/api/workforce/my-profile/photo/route');
    const res = (await POST(uploadReq(`${BASE}/photo`, unlinkedAuth, { name: 'face.png', type: 'image/png', bytes: PNG })))!;
    expect(res.status).toBe(403);
  });
});
