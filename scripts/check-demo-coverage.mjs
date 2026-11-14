/**
 * Coverage check for the DEMO company on the hrmsdemo database.
 *
 * Maps every page.tsx under src/app to the API route(s) it calls and the
 * Prisma model(s) behind those routes, then counts demo-company rows per
 * model. A page is reported EMPTY when every backing model has 0 rows and
 * PARTIAL when some do. This is the acceptance test for the demo seed.
 *
 * SAFETY: read-only. Refuses to run unless DB_NAME() = "hrmsdemo".
 *
 *   node scripts/check-demo-coverage.mjs [--models] [--json]
 */

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
for (const line of readFileSync(join(ROOT, ".env"), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}
const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

const JSON_OUT = process.argv.includes("--json");
const MODELS_ONLY = process.argv.includes("--models");

// ── filesystem walk ──────────────────────────────────────────────────────────
function* walk(dir, exts) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p, exts);
    else if (exts.some((x) => e.name === x)) yield p;
  }
}

// ── schema.prisma: which models have companyId / an Employee relation / soft delete
const schema = readFileSync(join(ROOT, "prisma/schema.prisma"), "utf8");
const modelMeta = {}; // PascalName -> {hasCompanyId, hasDeletedAt, empRel}
for (const m of schema.matchAll(/^model (\w+) \{([\s\S]*?)\n\}/gm)) {
  const [, name, body] = m;
  const empRel = body.match(/^(\w+)\s+Employee\??\s/m)?.[1] ?? null;
  modelMeta[name] = {
    hasCompanyId: /^\s*companyId\s/m.test(body),
    hasDeletedAt: /^\s*deletedAt\s/m.test(body),
    empRel,
  };
}
const lcFirst = (s) => s[0].toLowerCase() + s.slice(1);

// ── API route index: apiPath -> {file, models:Set}
const apiDir = join(ROOT, "src/app/api");
const routes = new Map(); // "/api/masters/grades" -> {file, models:Set}
for (const f of walk(apiDir, ["route.ts", "route.mts"])) {
  const apiPath = "/" + relative(join(ROOT, "src/app"), join(f, "..")).replaceAll("\\", "/");
  const src = readFileSync(f, "utf8");
  const models = new Set();
  for (const m of src.matchAll(/prisma\.(\w+)/g)) {
    if (!m[1].startsWith("$")) models.add(m[1]);
  }
  // crud factories: createListHandler('sourcingChannel' ...) etc.
  for (const m of src.matchAll(/create\w*Handler\(\s*['"`](\w+)/g)) models.add(m[1]);
  for (const m of src.matchAll(/model:\s*['"`](\w+)['"`]/g)) models.add(m[1]);
  routes.set(apiPath, { file: f, models });
}
function routesFor(apiPath) {
  const out = [];
  if (routes.has(apiPath)) out.push(routes.get(apiPath));
  // dynamic segment match: /api/employees/123 -> /api/employees/[id]
  let best = null;
  for (const [p, r] of routes) {
    const pat = "^" + p.replaceAll(/\[\.\.\.[^\]]+\]/g, ".+").replaceAll(/\[[^\]]+\]/g, "[^/]+") + "$";
    if (new RegExp(pat).test(apiPath) && (!best || p.length > best[0].length)) best = [p, r];
  }
  if (best) out.push(best[1]);
  // prefix match: /api/reports/employee -> /api/reports/employee/[report] etc.
  for (const [p, r] of routes) {
    if (p !== apiPath && p.startsWith(apiPath + "/")) out.push(r);
  }
  return out;
}

// ── pages -> apiPaths (page file + one level of its imports) ─────────────────
const appDir = join(ROOT, "src/app");
const srcDir = join(ROOT, "src");
const scanCache = new Map();
function scanFile(f) {
  if (scanCache.has(f)) return scanCache.get(f);
  let src = "";
  try {
    src = readFileSync(f, "utf8");
  } catch {
    scanCache.set(f, null);
    return null;
  }
  const apiPaths = new Set();
  for (const m of src.matchAll(/['"`](\/api\/[A-Za-z0-9_\-./]+)/g)) apiPaths.add(m[1].replace(/\/+$/, ""));
  const direct = new Set();
  for (const m of src.matchAll(/prisma\.(\w+)/g)) if (!m[1].startsWith("$")) direct.add(m[1]);
  const imports = [];
  for (const m of src.matchAll(/from\s+['"]([^'"]+)['"]/g)) imports.push(m[1]);
  const out = { apiPaths, direct, imports };
  scanCache.set(f, out);
  return out;
}
function resolveImport(spec, fromFile) {
  let base = null;
  if (spec.startsWith("@/")) base = join(srcDir, spec.slice(2));
  else if (spec.startsWith("./") || spec.startsWith("../")) base = join(fromFile, "..", spec);
  else return null; // package import
  for (const cand of [base, base + ".tsx", base + ".ts", base + ".jsx", base + ".js", join(base, "index.tsx"), join(base, "index.ts")]) {
    if (existsSync(cand) && !cand.endsWith("/")) return cand;
  }
  return null;
}
const pages = [];
for (const f of walk(appDir, ["page.tsx"])) {
  if (f.includes("/api/") || f.includes("[...slug]")) continue;
  const s = scanFile(f);
  const ownApiPaths = new Set(s.apiPaths);
  const ownDirect = new Set(s.direct);
  const impApiPaths = new Set();
  const impDirect = new Set();
  for (const spec of s.imports) {
    const rf = resolveImport(spec, f);
    if (!rf) continue;
    const s2 = scanFile(rf);
    if (!s2) continue;
    for (const a of s2.apiPaths) if (!ownApiPaths.has(a)) impApiPaths.add(a);
    for (const d of s2.direct) if (!ownDirect.has(d)) impDirect.add(d);
  }
  pages.push({
    page: "/" + relative(appDir, join(f, "..")).replaceAll("\\", "/"),
    file: f,
    apiPaths: ownApiPaths,
    direct: ownDirect,
    impApiPaths,
    impDirect,
  });
}

// ── count rows per model for the demo company ────────────────────────────────
const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
if (db !== "hrmsdemo") {
  console.error(`REFUSING TO RUN: connected to "${db}", not "hrmsdemo".`);
  process.exit(1);
}
const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
if (!company) {
  console.error('No company code "DEMO".');
  process.exit(1);
}
const companyId = company.id;

const countCache = new Map();
async function countModel(rawName) {
  const name = modelMeta[rawName] ? rawName : Object.keys(modelMeta).find((k) => lcFirst(k) === lcFirst(rawName)) ?? rawName;
  if (countCache.has(name)) return countCache.get(name);
  const meta = modelMeta[name];
  const delegate = prisma[lcFirst(name)];
  let val = { n: null, scoped: "none" };
  if (meta && delegate?.count) {
    const tries = [];
    if (meta.hasCompanyId) tries.push([{ companyId, ...(meta.hasDeletedAt ? { deletedAt: null } : {}) }, "company"]);
    if (meta.empRel) tries.push([{ [meta.empRel]: { companyId }, ...(meta.hasDeletedAt ? { deletedAt: null } : {}) }, "employee"]);
    tries.push([meta.hasDeletedAt ? { deletedAt: null } : {}, "all"]);
    for (const [where, scoped] of tries) {
      try {
        val = { n: await delegate.count({ where }), scoped };
        break;
      } catch {
        /* next fallback */
      }
    }
  }
  countCache.set(name, val);
  return val;
}

// ── resolve each page's model set and classify ──────────────────────────────
const results = [];
for (const p of pages) {
  const own = new Map();
  const imp = new Map();
  const unresolvedApis = [];
  const fill = async (apiPaths, direct, dest) => {
    for (const d of direct) dest.set(d, await countModel(d));
    for (const a of apiPaths) {
      const rs = routesFor(a);
      if (!rs.length) {
        unresolvedApis.push(a);
        continue;
      }
      for (const r of rs) for (const mdl of r.models) dest.set(mdl, await countModel(mdl));
    }
  };
  await fill(p.apiPaths, p.direct, own);
  await fill(p.impApiPaths, p.impDirect, imp);
  const ownList = [...own.entries()];
  const impList = [...imp.entries()];
  const list = [...ownList, ...impList.filter(([k]) => !own.has(k))];
  const zeros = list.filter(([, v]) => v.n === 0).map(([k]) => k);
  const allZero = (l) => l.length > 0 && l.every(([, v]) => v.n === 0);
  const state =
    allZero(ownList) || (!ownList.length && allZero(impList))
      ? "EMPTY"
      : list.length === 0
        ? "NOAPI"
        : zeros.length
          ? "PARTIAL"
          : "OK";
  results.push({ page: p.page, state, models: list, zeros, unresolvedApis });
}

// ── report ───────────────────────────────────────────────────────────────────
if (JSON_OUT) {
  console.log(JSON.stringify(results, null, 1));
  await prisma.$disconnect();
  process.exit(0);
}
if (MODELS_ONLY) {
  console.log("Models with 0 demo rows:");
  for (const [name, v] of [...countCache].sort()) if (v.n === 0) console.log(`  ${name} (${v.scoped})`);
  console.log(`\nUncountable models: ${[...countCache].filter(([, v]) => v.n === null).map(([k]) => k).join(", ") || "none"}`);
  await prisma.$disconnect();
  process.exit(0);
}

const byMod = new Map();
for (const r of results) {
  const mod = r.page.split("/")[1] || "(root)";
  if (!byMod.has(mod)) byMod.set(mod, []);
  byMod.get(mod).push(r);
}
let empty = 0, partial = 0, noapi = 0, ok = 0;
for (const [mod, rs] of [...byMod].sort()) {
  const bad = rs.filter((r) => r.state !== "OK");
  for (const r of rs) (r.state === "EMPTY" ? empty++ : r.state === "PARTIAL" ? partial++ : r.state === "NOAPI" ? noapi++ : ok++);
  if (!bad.length) continue;
  console.log(`\n## ${mod} (${rs.length} pages, ${bad.length} need attention)`);
  for (const r of bad) {
    console.log(`  ${r.state.padEnd(7)} ${r.page}`);
    if (r.zeros.length) console.log(`           zero: ${r.zeros.join(", ")}`);
    if (r.unresolvedApis.length) console.log(`           unresolved api: ${r.unresolvedApis.join(", ")}`);
  }
}
console.log(`\n═══════════════════════════════════════════════════`);
console.log(`pages: ${results.length}   OK: ${ok}   PARTIAL: ${partial}   EMPTY: ${empty}   NO-API: ${noapi}`);
await prisma.$disconnect();
