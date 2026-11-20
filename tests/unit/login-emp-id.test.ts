/**
 * Sign in with email or Emp ID (2026-11-20). No database — Prisma, the token
 * and the audit trail are mocked; bcrypt and the rate limiter are real.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import { NextRequest } from 'next/server';

type U = { id: number; email: string; passwordHash: string; isActive: boolean; isSuperAdmin: boolean; companyId: number; loginId: string | null; empIds: string[] };
const hash = bcrypt.hashSync('right-pass', 4);
let users: U[] = [];
const findMany = vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
  if (typeof where.email === 'string') return users.filter((u) => u.email === where.email).map(shape);
  const or = where.OR as [{ loginId: string }, { employee: { is: { OR: [{ oldEmployeeCode: string }, { employeeCode: string }] } } }];
  const id = or[0].loginId;
  return users.filter((u) => u.loginId === id || u.empIds.includes(id)).map(shape);
});
const shape = (u: U) => ({ ...u, role: { id: 1, code: 'hr-admin' }, company: { isActive: true, deletedAt: null } });

vi.mock('@/lib/prisma', () => ({ prisma: { user: { findMany: (a: { where: Record<string, unknown> }) => findMany(a) } } }));
vi.mock('@/lib/jwt', () => ({ signTokenNode: vi.fn(() => 'token') }));
vi.mock('@/lib/session', () => ({
  SESSION_COOKIE: 'hrms-token',
  sessionClaimsFor: vi.fn(async (u: { id: number }) => ({ userId: u.id })),
  sessionCookieOptions: vi.fn(() => ({ httpOnly: true, path: '/' })),
}));
vi.mock('@/lib/securityAlerts', () => ({ securityAlert: vi.fn(async () => {}) }));
const auditAuth = vi.fn(async () => {});
vi.mock('@/lib/audit/authAudit', () => ({ auditAuth: (...a: unknown[]) => auditAuth(...(a as [])) }));

import { POST } from '@/app/api/auth/login/route';
import { reset } from '@/lib/rateLimit';

let ip = 0;
const login = (email: string, password: string) =>
  POST(new NextRequest('http://localhost/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
    // A fresh IP per call keeps the per-IP limit out of these tests.
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.0.0.${++ip}` },
  }));

beforeEach(() => {
  users = [
    { id: 1, email: 'mangalaraj@suki.test', passwordHash: hash, isActive: true, isSuperAdmin: false, companyId: 1, loginId: 'E002', empIds: ['E002', 'EMP010'] },
    { id: 2, email: 'neo.e001@neo.test', passwordHash: bcrypt.hashSync('neo-pass', 4), isActive: true, isSuperAdmin: false, companyId: 2, loginId: null, empIds: ['E001'] },
    { id: 3, email: 'arul.e001@arul.test', passwordHash: bcrypt.hashSync('arul-pass', 4), isActive: true, isSuperAdmin: false, companyId: 3, loginId: null, empIds: ['E001'] },
  ];
  findMany.mockClear();
  auditAuth.mockClear();
  for (const k of ['mangalaraj@suki.test', 'neo.e001@neo.test', 'arul.e001@arul.test', 'e002', 'e001', 'e999']) reset(`login-acct:${k}`);
});

describe('login by email or Emp ID', () => {
  it('email still works', async () => {
    const res = await login('mangalaraj@suki.test', 'right-pass');
    expect(res.status).toBe(200);
    expect((await res.json()).user.id).toBe(1);
  });

  it('Emp ID works — the Login ID, or the linked employee code', async () => {
    expect((await login('E002', 'right-pass')).status).toBe(200);
    expect((await login('EMP010', 'right-pass')).status).toBe(200);
    expect((await login('E002', 'wrong')).status).toBe(401);
    expect((await login('E999', 'right-pass')).status).toBe(401);
  });

  it('an Emp ID shared by two companies: the password picks the account', async () => {
    const neo = await login('E001', 'neo-pass');
    expect(neo.status).toBe(200);
    expect((await neo.json()).user.id).toBe(2);
    const arul = await login('E001', 'arul-pass');
    expect((await arul.json()).user.id).toBe(3);
  });

  it('a tie (same password on both) is refused with "use your email"', async () => {
    users[2].passwordHash = users[1].passwordHash;
    const res = await login('E001', 'neo-pass');
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/Sign in with your email/);
  });

  it('wrong passwords by Emp ID lock the account for email sign-in too', async () => {
    for (let i = 0; i < 5; i++) expect((await login('E002', 'wrong')).status).toBe(401);
    expect((await login('mangalaraj@suki.test', 'right-pass')).status).toBe(429);
  });
});
