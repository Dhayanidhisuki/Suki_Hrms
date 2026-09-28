// Create + publish a company announcement via the app's own API,
// acting as the company-admin login (admin@kunaero.suki.hrms, userId 5).
const jwt = require('jsonwebtoken');
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
const fs = require('fs');

const env = Object.fromEntries(
  fs.readFileSync('.env', 'utf8').split('\n')
    .filter(l => l.includes('=') && !l.startsWith('#'))
    .map(l => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim().replace(/^"|"$/g, '')])
);
const secret = env.JWT_SECRET || 'suki-hrms-super-secret-jwt-key';

(async () => {
  const admin = await p.user.findUnique({ where: { id: 5 }, select: { id: true, roleId: true, companyId: true, role: { select: { code: true } } } });
  const token = jwt.sign(
    { userId: admin.id, isSuperAdmin: false, roleId: admin.roleId, roleCode: admin.role.code, companyId: admin.companyId },
    secret, { expiresIn: '1h' }
  );
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  const base = 'http://localhost:3000';

  const create = await fetch(`${base}/api/platform/announcement`, {
    method: 'POST', headers,
    body: JSON.stringify({
      title: 'Holiday Tomorrow',
      body: 'Please note that tomorrow (Sunday, 27 September 2026) is a holiday. The office will remain closed.',
      category: 'GENERAL',
      priority: 'IMPORTANT',
    }),
  });
  const created = await create.json();
  if (!create.ok) { console.log('CREATE FAILED', create.status, created); process.exit(1); }
  console.log('created draft id', created.id);

  const pub = await fetch(`${base}/api/platform/announcement/${created.id}/publish`, { method: 'POST', headers });
  const pubJson = await pub.json();
  console.log('PUBLISH', pub.status, pubJson.notified !== undefined ? `notified=${pubJson.notified}` : pubJson);
  await p.$disconnect();
})().catch(e => { console.error(e); process.exit(1); });
