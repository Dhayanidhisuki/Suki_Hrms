/**
 * Moves Performance Incentive supporting documents uploaded before the
 * security audit (2026-11-07) out of public/uploads/pms/ — where anyone could
 * download them without signing in — into the private uploads/ folder, and
 * points each PmsIncentive row at the permission-checked
 * /api/uploads/pms/<recordId>/<file> URL.
 *
 *   node scripts/move-pms-uploads-private.mjs            → dry run: lists what would move, changes nothing
 *   node scripts/move-pms-uploads-private.mjs --apply    → moves files and updates rows
 *
 * Run from the app folder on each server (it reads ./.env and works on
 * ./public/uploads/pms and ./uploads). Safe to re-run: rows already on
 * /api/uploads/ are skipped. A file is deleted from public/ only after its
 * copy is written and its row is updated. Files with no matching row are
 * listed and left in place.
 */

import { readFileSync, existsSync, mkdirSync, copyFileSync, unlinkSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

for (const line of readFileSync(new URL('../.env', import.meta.url), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, '');
  if (!process.env[m[1]]) process.env[m[1]] = v;
}

const apply = process.argv.includes('--apply');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public', 'uploads', 'pms');
const privateRoot = path.join(root, 'uploads');

const { PrismaClient } = await import('@prisma/client');
const prisma = new PrismaClient();

try {
  const rows = await prisma.pmsIncentive.findMany({
    where: { supportingFilePath: { startsWith: '/uploads/pms/' } },
    select: { id: true, supportingFilePath: true },
  });
  console.log(`${rows.length} PMS row(s) still point at public/uploads/pms${apply ? ' — moving' : ''}`);

  const referenced = new Set();
  let moved = 0, missing = 0;
  for (const r of rows) {
    const name = path.basename(r.supportingFilePath);
    referenced.add(name);
    const src = path.join(publicDir, name);
    if (!existsSync(src)) { console.log(`  row ${r.id}: file not found (${name}) — left as is`); missing++; continue; }
    const ext = path.extname(name).toLowerCase();
    const rel = `pms/${r.id}/${randomUUID()}${ext}`;
    console.log(`  row ${r.id}: ${name} → uploads/${rel}`);
    if (!apply) continue;
    mkdirSync(path.join(privateRoot, 'pms', String(r.id)), { recursive: true });
    copyFileSync(src, path.join(privateRoot, rel));
    await prisma.pmsIncentive.update({ where: { id: r.id }, data: { supportingFilePath: `/api/uploads/${rel}` } });
    unlinkSync(src);
    moved++;
  }

  const orphans = existsSync(publicDir) ? readdirSync(publicDir).filter((f) => !referenced.has(f)) : [];
  if (orphans.length) {
    console.log(`\n${orphans.length} file(s) in public/uploads/pms with no matching row (left in place — review and delete by hand):`);
    for (const f of orphans) console.log(`  ${f}`);
  }
  console.log(apply ? `\nMoved ${moved}, missing ${missing}.` : '\nDry run only — pass --apply to move the files.');
} finally {
  await prisma.$disconnect();
}
