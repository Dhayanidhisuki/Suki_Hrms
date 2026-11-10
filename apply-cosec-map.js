// Applies the proposed COSEC -> employee mapping to oldEmployeeCode.
// Confident = multi-token name evidence wins outright; likely = unique
// first-name candidate. First tokens of <=2 chars are treated as initials
// (need a whole-token match elsewhere). One oldEmployeeCode per employee —
// extra COSEC cards for the same person are left for review.
// Usage: node apply-cosec-map.js ddmmyyyy
const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');

for (const f of ['.env', '.env.local']) {
  const fp = path.join(__dirname, f);
  if (!fs.existsSync(fp)) continue;
  for (const line of fs.readFileSync(fp, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^"|"$/g, '');
  }
}
const ddmmyyyy = process.argv[2];
if (!ddmmyyyy) { console.error('usage: node apply-cosec-map.js ddmmyyyy'); process.exit(1); }
const norm = (s) => s.toUpperCase().replace(/[^A-Z ]/g, ' ').replace(/\s+/g, ' ').trim();

(async () => {
  const auth = 'Basic ' + Buffer.from(`${process.env.MATRIX_API_USER}:${process.env.MATRIX_API_PASSWORD}`).toString('base64');
  const res = await fetch(`${process.env.MATRIX_API_URL}/api.svc/v2/attendance-daily?action=get;date-range=${ddmmyyyy}-${ddmmyyyy}`, { headers: { Authorization: auth } });
  const body = await res.text();
  if (body.startsWith('failed:')) throw new Error(body.trim());
  const cosec = body.split(/\r?\n/).map((l) => l.trim())
    .filter((l) => l && !l.startsWith('UserID|') && l !== '<EOT>')
    .map((l) => { const [id, name] = l.split('|'); return { id, name }; })
    .sort((a, b) => a.id.localeCompare(b.id)); // '164' before '164A' — base card wins

  const p = new PrismaClient();
  const emps = await p.employee.findMany({
    where: { deletedAt: null, isActive: true, oldEmployeeCode: null },
    select: { id: true, employeeCode: true, firstName: true, lastName: true },
  });
  for (const e of emps) e.full = norm(e.firstName + ' ' + (e.lastName || ''));

  const claimed = new Set();
  const applied = [], review = [];
  for (const c of cosec) {
    const toks = norm(c.name).split(' ').filter(Boolean);
    const first = toks[0] || '';
    const cands = first.length > 2
      ? emps.filter((e) => { const f = e.full.split(' ')[0]; return f === first || f.startsWith(first); })
      : emps.filter((e) => toks.slice(1).some((t) => e.full.split(' ').includes(t)));
    const scored = cands.map((e) => {
      let s = 1;
      const etoks = e.full.split(' ');
      for (const t of toks.slice(1)) {
        if (etoks.includes(t)) s += 3;
        else if (t.length === 1 && etoks.some((x) => x.startsWith(t))) s += 2;
      }
      return { e, s };
    }).sort((a, b) => b.s - a.s);
    const top = scored[0], second = scored[1];
    const confident = top && top.s >= 3 && (!second || top.s > second.s);
    const likely = top && !second && first.length > 2;
    if ((confident || likely) && !claimed.has(top.e.employeeCode)) {
      await p.employee.update({ where: { id: top.e.id }, data: { oldEmployeeCode: c.id } });
      claimed.add(top.e.employeeCode);
      applied.push(`${c.id.padEnd(6)} -> ${top.e.employeeCode} ${top.e.firstName} ${top.e.lastName ?? ''} (${confident ? 'confident' : 'likely'})`);
    } else {
      review.push(`${c.id} "${c.name}" -> ${scored.slice(0, 3).map((x) => x.e.employeeCode + ':' + x.e.firstName).join(' ; ') || 'NO CANDIDATE'}${top && claimed.has(top.e.employeeCode) ? ' [employee already mapped]' : ''}`);
    }
  }
  console.log(`APPLIED ${applied.length}:`);
  for (const a of applied) console.log(' ', a);
  console.log(`\nREVIEW (${review.length}):`);
  for (const r of review) console.log(' ', r);
  await p.$disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
