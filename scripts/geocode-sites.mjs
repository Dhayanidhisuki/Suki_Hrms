/**
 * Fills Site.latitude/longitude for company 1 via OpenStreetMap Nominatim
 * (1 req/s). Tries street address, then PIN code + city, then city only, and
 * records which level matched in the output file — PIN/city-level points are
 * approximate (area centroid), not the factory gate.
 *
 *   node scripts/geocode-sites.mjs            # geocode + write DB
 * Output: scripts/.geocode-sites-result.json
 */
import { readFileSync, writeFileSync } from "node:fs";

for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}
const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function geo(q) {
  await sleep(1100);
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q=${encodeURIComponent(q)}`,
      { headers: { "User-Agent": "suki-hrms-geocode/1.0 (sureshsukisoft@gmail.com)" } },
    );
    const j = await res.json();
    return j[0] ? { lat: +j[0].lat, lon: +j[0].lon } : null;
  } catch { return null; }
}

const sites = await prisma.site.findMany({ where: { companyId: 1, deletedAt: null }, orderBy: { id: "asc" } });
const out = [];
for (const s of sites) {
  const tries = [];
  if (s.address && s.city) tries.push(["address", `${s.address}, ${s.city}, ${s.state ?? ""} ${s.pinCode ?? ""}`]);
  if (s.pinCode) tries.push(["pincode", `${s.pinCode}, ${s.city ?? ""}, ${s.state ?? ""}`]);
  if (s.city) tries.push(["city", `${s.city}, ${s.state ?? ""}`]);
  else tries.push(["name", `${s.name}, India`]);
  let hit = null;
  for (const [level, q] of tries) {
    const r = await geo(q);
    if (r) { hit = { level, ...r }; break; }
  }
  if (hit) {
    await prisma.site.update({
      where: { id: s.id },
      data: { latitude: hit.lat.toFixed(6), longitude: hit.lon.toFixed(6) },
    });
  }
  out.push({ code: s.code, name: s.name, city: s.city, level: hit?.level ?? "none", lat: hit?.lat, lon: hit?.lon });
  console.log(s.code, hit?.level ?? "none");
}
writeFileSync(new URL("./.geocode-sites-result.json", import.meta.url), JSON.stringify(out, null, 1));
const c = {}; for (const o of out) c[o.level] = (c[o.level] ?? 0) + 1;
console.log(c);
await prisma.$disconnect();
