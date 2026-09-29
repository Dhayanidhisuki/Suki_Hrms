/**
 * Smoke test for the last four nav leaves (2026-10-02):
 *   Masters > Income Tax Slabs (CRUD + validation)
 *   Admin > WhatsApp Configuration (single-row config round-trip)
 *   Admin > Utility Settings (single-row config round-trip)
 *   Reports > Business > Budget Report (FY monthly trend)
 * Runs in the TESTCO tenant.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '@/lib/prisma';
import { testTenant, req, baseMasters, type TestAuth } from './employee-helpers';

let companyId: number;
let auth: TestAuth;
let slabId = 0;
const grantedPermIds: number[] = [];

beforeAll(async () => {
  const t = await testTenant();
  companyId = t.companyId;
  auth = t.adminAuth;

  const need = ['masters.statutory.view', 'masters.statutory.edit', 'masters.org.view', 'masters.org.edit', 'platform.notification.view', 'platform.notification.admin', 'payroll.processing.view'];
  const perms = await prisma.permission.findMany({ where: { code: { in: need } }, select: { id: true } });
  for (const p of perms) {
    const existing = await prisma.rolePermission.findUnique({ where: { roleId_permissionId: { roleId: auth.roleId, permissionId: p.id } } });
    if (!existing) grantedPermIds.push((await prisma.rolePermission.create({ data: { roleId: auth.roleId, permissionId: p.id } })).id);
  }
});

afterAll(async () => {
  if (slabId) await prisma.incomeTaxSlab.deleteMany({ where: { id: slabId } });
  await prisma.whatsAppConfig.deleteMany({ where: { companyId } });
  await prisma.utilitySettings.deleteMany({ where: { companyId } });
  if (grantedPermIds.length) await prisma.rolePermission.deleteMany({ where: { id: { in: grantedPermIds } } });
});

describe('Income Tax Slabs master', () => {
  it('creates, lists, updates and deactivates a slab', async () => {
    const { POST, GET } = await import('@/app/api/masters/income-tax-slabs/route');
    const res = await POST(req('http://localhost/api/masters/income-tax-slabs', {
      method: 'POST',
      auth,
      body: { code: 'TST-IT-0-3', regime: 'NEW', financialYear: '2026-27', minIncome: 0, maxIncome: 300000, ratePercent: 0 },
    }));
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(201);
    slabId = ((await res.json()) as { id: number }).id;

    const list = await GET(req('http://localhost/api/masters/income-tax-slabs?search=TST-IT', { auth }));
    expect(list.status).toBe(200);
    const listBody = await list.json();
    expect(listBody.data.some((r: { id: number }) => r.id === slabId)).toBe(true);

    const { PUT, DELETE } = await import('@/app/api/masters/income-tax-slabs/[id]/route');
    const upd = await PUT(req(`http://localhost/api/masters/income-tax-slabs/${slabId}`, {
      method: 'PUT',
      auth,
      body: { code: 'TST-IT-0-3', regime: 'NEW', financialYear: '2026-27', minIncome: 0, maxIncome: 300001, ratePercent: 0 },
    }), { params: Promise.resolve({ id: String(slabId) }) });
    expect(upd.status).toBe(200);

    const del = await DELETE(req(`http://localhost/api/masters/income-tax-slabs/${slabId}`, { method: 'DELETE', auth }), { params: Promise.resolve({ id: String(slabId) }) });
    expect(del.status).toBe(200);
  });

  it('rejects bad FY format, inverted slab bounds and duplicate codes', async () => {
    const { POST } = await import('@/app/api/masters/income-tax-slabs/route');
    const badFy = await POST(req('http://localhost/api/masters/income-tax-slabs', {
      method: 'POST',
      auth,
      body: { code: 'TST-IT-BAD', regime: 'NEW', financialYear: 'FY26', minIncome: 0, ratePercent: 5 },
    }));
    expect(badFy.status).toBe(400);

    const inverted = await POST(req('http://localhost/api/masters/income-tax-slabs', {
      method: 'POST',
      auth,
      body: { code: 'TST-IT-BAD', regime: 'NEW', financialYear: '2026-27', minIncome: 300000, maxIncome: 100000, ratePercent: 5 },
    }));
    expect(inverted.status).toBe(400);

    const dup = await POST(req('http://localhost/api/masters/income-tax-slabs', {
      method: 'POST',
      auth,
      body: { code: 'TST-IT-0-3', regime: 'NEW', financialYear: '2026-27', minIncome: 0, ratePercent: 0 },
    }));
    expect(dup.status).toBe(409);
  });
});

describe('WhatsApp Configuration', () => {
  it('returns defaults then round-trips a saved config', async () => {
    const { GET, PUT } = await import('@/app/api/admin/whatsapp-configuration/route');
    const def = await GET(req('http://localhost/api/admin/whatsapp-configuration', { auth }));
    expect(def.status).toBe(200);
    expect((await def.json()).provider).toBe('NONE');

    const put = await PUT(req('http://localhost/api/admin/whatsapp-configuration', {
      method: 'PUT',
      auth,
      body: { provider: 'META_CLOUD', businessPhoneNumber: '919876543210', displayName: 'TestCo', notifyPayslip: true, isActive: true },
    }));
    expect(put.status, JSON.stringify(await put.clone().json())).toBe(200);

    const saved = await GET(req('http://localhost/api/admin/whatsapp-configuration', { auth }));
    const body = await saved.json();
    expect(body.provider).toBe('META_CLOUD');
    expect(body.notifyPayslip).toBe(true);
    expect(body.companyId).toBe(companyId);
  });
});

describe('Utility Settings', () => {
  it('returns defaults then round-trips saved settings', async () => {
    const { GET, PUT } = await import('@/app/api/admin/utility-settings/route');
    const def = await GET(req('http://localhost/api/admin/utility-settings', { auth }));
    expect(def.status).toBe(200);
    expect((await def.json()).financialYearStartMonth).toBe(4);

    const put = await PUT(req('http://localhost/api/admin/utility-settings', {
      method: 'PUT',
      auth,
      body: { financialYearStartMonth: 1, dateFormat: 'YYYY-MM-DD', currencyCode: 'USD', weekOffDay: 6 },
    }));
    expect(put.status, JSON.stringify(await put.clone().json())).toBe(200);

    const saved = await GET(req('http://localhost/api/admin/utility-settings', { auth }));
    const body = await saved.json();
    expect(body.financialYearStartMonth).toBe(1);
    expect(body.dateFormat).toBe('YYYY-MM-DD');
    expect(body.currencyCode).toBe('USD');
  });
});

describe('Business > Budget Report', () => {
  it('returns a 12-month FY trend with grand totals', async () => {
    const masters = await baseMasters();
    await prisma.departmentBudget.upsert({
      where: { companyId_departmentId_year_month: { companyId, departmentId: masters.department.id, year: 2026, month: 4 } },
      update: { amount: 500000 },
      create: { companyId, departmentId: masters.department.id, year: 2026, month: 4, amount: 500000 },
    });

    const { GET } = await import('@/app/api/reports/business/budget/route');
    const res = await GET(req('http://localhost/api/reports/business/budget?financialYear=2026', { auth }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.months).toHaveLength(12);
    const apr = body.months[0];
    expect(apr.label).toBe('Apr 2026');
    expect(apr.budget).toBe(500000);
    expect(body.grand.budget).toBeGreaterThanOrEqual(500000);

    const csv = await GET(req('http://localhost/api/reports/business/budget?financialYear=2026&format=csv', { auth }));
    expect(csv.status).toBe(200);
    expect(csv.headers.get('content-type')).toContain('text/csv');
  });
});
