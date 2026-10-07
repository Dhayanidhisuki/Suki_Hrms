import { readFileSync } from 'node:fs';
for (const line of readFileSync(new URL('../.env', import.meta.url), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, '');
  if (!process.env[m[1]]) process.env[m[1]] = v;
}
const jwt = (await import('jsonwebtoken')).default;
const token = jwt.sign(
  { userId: 5, isSuperAdmin: false, roleId: 6, roleCode: 'company-admin', companyId: 1 },
  process.env.JWT_SECRET,
  { expiresIn: '2h' }
);
console.log(token);
