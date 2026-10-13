/**
 * Loads Suki's client sites (company id 1) into the Site master.
 * Source: docs/SITE_ADDRESSES_REVIEW_2026-10-12.md (web-researched, unverified
 * against registries). Every address found is written, including low
 * confidence; rows with none get code + name only. Idempotent — skips existing codes.
 *
 *   node scripts/seed-suki-client-sites.mjs
 */
import { readFileSync } from "node:fs";

for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}
const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

const rows = readFileSync(new URL("../docs/SITE_ADDRESSES_REVIEW_2026-10-12.md", import.meta.url), "utf8")
  .split("\n").filter((l) => l.startsWith("| CL"))
  .map((l) => l.split("|").slice(1, -1).map((c) => c.trim()))
  .map(([code, name, address, city, state, pin, conf]) => ({ code, name, address, city, state, pin, conf }));

const company = await prisma.company.findUnique({ where: { id: 1 } });
if (company?.code !== "SUKI") { console.error("Company 1 is not SUKI — abort"); process.exit(1); }

let created = 0, skipped = 0;
for (const r of rows) {
  const useAddr = r.conf !== "none";
  const existing = await prisma.site.findUnique({ where: { code: r.code } });
  if (existing) {
    // Backfill a row an earlier (high/medium-only) run left without its address.
    if (useAddr && !existing.city && r.city) {
      await prisma.site.update({
        where: { code: r.code },
        data: { address: r.address ? r.address.slice(0, 500) : null, city: r.city, state: r.state || null, pinCode: r.pin || null },
      });
    }
    skipped++;
    continue;
  }
  await prisma.site.create({
    data: {
      companyId: 1, code: r.code, name: r.name.replace(/\s+/g, " ").slice(0, 100),
      address: useAddr && r.address ? r.address.slice(0, 500) : null,
      city: useAddr && r.city ? r.city : null,
      state: useAddr && r.state ? r.state : null,
      pinCode: useAddr && r.pin ? r.pin : null,
    },
  });
  created++;
}
console.log({ total: rows.length, created, skipped });
await prisma.$disconnect();
