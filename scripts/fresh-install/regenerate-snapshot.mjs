// Regenerates the fresh-install snapshot from a LIVE, up-to-date HRMS database.
// READ-ONLY on the source. Writes into the directory given as argv[2]:
//   sequences.sql, triggers.sql, filtered-indexes.sql, permissions.sql, applied-migrations.txt
// (structure.sql is written by regenerate-snapshot.sh with `prisma migrate diff`.)
// Usage: DATABASE_URL=<source> node scripts/fresh-install/regenerate-snapshot.mjs <outdir>
// See docs/FRESH_DATABASE.md.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
if (!process.env.DATABASE_URL && existsSync("/app/.env")) {
  for (const line of readFileSync("/app/.env", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
}
const { PrismaClient } = await import("@prisma/client");
const out = process.argv[2];
if (!out) throw new Error("usage: regenerate-snapshot.mjs <outdir>");
const p = new PrismaClient();
const q = (s) => p.$queryRawUnsafe(s);
const ident = (s) => { if (!/^[A-Za-z0-9_]+$/.test(s)) throw new Error(`bad identifier ${s}`); return s; };
const num = (v) => BigInt(v).toString();
const lit = (v) => {
  if (v === null || v === undefined) return "NULL";
  if (v instanceof Date) return `'${v.toISOString().replace("Z", "")}'`;
  if (typeof v === "boolean") return v ? "1" : "0";
  if (typeof v === "number" || typeof v === "bigint") return String(v);
  if (Buffer.isBuffer(v)) return "0x" + v.toString("hex");
  return `N'${String(v).replace(/'/g, "''")}'`;
};
const src = (await q("SELECT DB_NAME() AS n"))[0].n;
const head = (what) => `-- ${what}\n-- Generated from database "${src}" on ${new Date().toISOString().slice(0, 10)} by regenerate-snapshot.mjs. Do not edit by hand.\n`;

// 1. sequences (every one restarts at its original start value on a clean database)
const seqs = await q(`SELECT CAST(s.name AS nvarchar(128)) AS name, CAST(TYPE_NAME(s.user_type_id) AS nvarchar(64)) AS type,
  CAST(s.start_value AS nvarchar(40)) AS start, CAST(s.increment AS nvarchar(40)) AS inc,
  CAST(s.minimum_value AS nvarchar(40)) AS minv, CAST(s.maximum_value AS nvarchar(40)) AS maxv,
  s.is_cycling AS cyc, s.is_cached AS cached, s.cache_size AS cache_size
  FROM sys.sequences s WHERE SCHEMA_NAME(s.schema_id) = 'dbo' ORDER BY s.name`);
writeFileSync(join(out, "sequences.sql"), head("Sequences that Prisma cannot express (used as column defaults / counters).") +
  seqs.map((s) => `CREATE SEQUENCE [dbo].[${ident(s.name)}] AS ${ident(s.type)} START WITH ${num(s.start)} INCREMENT BY ${num(s.inc)} MINVALUE ${num(s.minv)} MAXVALUE ${num(s.maxv)} ${s.cyc ? "CYCLE" : "NO CYCLE"} ${s.cached ? (s.cache_size ? `CACHE ${Number(s.cache_size)}` : "CACHE") : "NO CACHE"};\n`).join(""));

// 2. triggers (each wrapped in EXEC so CREATE TRIGGER gets its own batch)
const trg = await q(`SELECT CAST(t.name AS nvarchar(128)) AS name, CAST(OBJECT_DEFINITION(t.object_id) AS nvarchar(max)) AS def, t.is_disabled AS disabled
  FROM sys.triggers t WHERE t.parent_class = 1 ORDER BY t.name`);
writeFileSync(join(out, "triggers.sql"), head("DML triggers (overlap guards for rate / slab / CTC tables).") +
  trg.map((t) => `EXEC(N'${t.def.replace(/'/g, "''")}');\n` + (t.disabled ? `DISABLE TRIGGER [dbo].[${ident(t.name)}] ON DATABASE;\n` : "")).join(""));

// 3. filtered indexes (Prisma's schema language cannot express WHERE on an index)
const fi = await q(`SELECT CAST(t.name AS nvarchar(128)) AS tbl, CAST(i.name AS nvarchar(128)) AS idx, i.is_unique AS uq, CAST(i.filter_definition AS nvarchar(max)) AS flt, i.index_id, i.object_id FROM sys.indexes i
  JOIN sys.tables t ON t.object_id = i.object_id WHERE i.has_filter = 1 AND t.is_ms_shipped = 0 ORDER BY t.name, i.name`);
let fiSql = head("Filtered indexes.");
for (const r of fi) {
  const cols = await q(`SELECT CAST(c.name AS nvarchar(128)) AS n, ic.is_descending_key AS d FROM sys.index_columns ic JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
    WHERE ic.object_id = ${Number(r.object_id)} AND ic.index_id = ${Number(r.index_id)} AND ic.is_included_column = 0 ORDER BY ic.key_ordinal`);
  fiSql += `CREATE ${r.uq ? "UNIQUE " : ""}NONCLUSTERED INDEX [${ident(r.idx)}] ON [dbo].[${ident(r.tbl)}] (${cols.map((c) => `[${ident(c.n)}]${c.d ? " DESC" : ""}`).join(", ")}) WHERE ${r.flt};\n`;
}
writeFileSync(join(out, "filtered-indexes.sql"), fiSql);

// 4. Permission catalogue (global, not company scoped; refuse if that ever changes)
const pcols = (await q(`SELECT CAST(c.name AS nvarchar(128)) AS n FROM sys.columns c WHERE c.object_id = OBJECT_ID('dbo.Permission') ORDER BY c.column_id`)).map((r) => ident(r.n));
if (pcols.some((c) => /company/i.test(c))) throw new Error("Permission is company-scoped - snapshot would copy tenant data. Stop.");
const perms = await q(`SELECT * FROM [dbo].[Permission] ORDER BY id`);
writeFileSync(join(out, "permissions.sql"), head("Global Permission catalogue (the rows the role editor offers). Not tenant data.") +
  "SET IDENTITY_INSERT [dbo].[Permission] ON;\n" +
  perms.map((r) => `INSERT INTO [dbo].[Permission] (${pcols.map((c) => `[${c}]`).join(",")}) VALUES (${pcols.map((c) => lit(r[c])).join(",")});\n`).join("") +
  "SET IDENTITY_INSERT [dbo].[Permission] OFF;\n");

// 5. migrations recorded as applied (finished and not rolled back)
const mig = await q(`SELECT DISTINCT CAST(migration_name AS nvarchar(250)) AS n FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY 1`);
writeFileSync(join(out, "applied-migrations.txt"), mig.map((r) => r.n).sort().join("\n") + "\n");

console.log(`snapshot of ${src}: ${seqs.length} sequences, ${trg.length} triggers, ${fi.length} filtered indexes, ${perms.length} permissions, ${mig.length} migrations`);
await p.$disconnect();
