/**
 * Phase 3 — mock biometric device API for the demo.
 *
 * Serves the exact contract src/lib/biometricApi.ts expects:
 *   GET /api/v1/attendance?startDate=dd/MM/yyyy HH:mm:ss&endDate=dd/MM/yyyy HH:mm:ss
 *       &includeEvents=true&includeDaily=true        (X-API-Key header)
 *   -> { "daily-attendance": [...], "event-ta-date": [...] }
 *
 * Data comes from scripts/demo-scenario/biometric-punches.json (written by
 * gen-demo-biometric-scenario.mjs). Local only — point BIOMETRIC_API_URL at
 * http://localhost:4010 in .env.local.
 *
 *   GET  /__mode           -> current mode
 *   POST /__mode {mode}    -> "normal" | "fail" (500s — produces a failed
 *                             sync run) | "partial" (only ~60% of users'
 *                             data — produces a thin sync)
 *
 *   node scripts/mock-biometric-server.mjs        # port 4010 (env MOCK_PORT)
 */

import { readFileSync, existsSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
// same precedence as Next: .env first, .env.local overrides
for (const envFile of [".env", ".env.local"]) {
  if (!existsSync(path.join(ROOT, envFile))) continue;
  for (const line of readFileSync(path.join(ROOT, envFile), "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m) continue;
    process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
}
const API_KEY = process.env.BIOMETRIC_API_KEY || "demo-mock-bio-key";
const PORT = parseInt(process.env.MOCK_PORT ?? "4010");
const DATA_FILE = path.join(ROOT, "scripts", "demo-scenario", "biometric-punches.json");

if (!existsSync(DATA_FILE)) {
  console.error(`No scenario file at ${DATA_FILE} — run scripts/gen-demo-biometric-scenario.mjs first.`);
  process.exit(1);
}
const scenario = JSON.parse(readFileSync(DATA_FILE, "utf8"));
let mode = "normal";

// dd/MM/yyyy HH:mm:ss -> epoch ms (UTC)
const parseDT = (s) => {
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?$/);
  return m ? Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4], +m[5], +(m[6] ?? 0)) : null;
};
const pad = (n) => String(n).padStart(2, "0");
const fmtDate = (ms) => {
  const d = new Date(ms);
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
};

function respond(res, code, obj) {
  res.writeHead(code, { "content-type": "application/json" });
  res.end(JSON.stringify(obj));
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");

  if (url.pathname === "/__mode") {
    if (req.method === "GET") return respond(res, 200, { mode });
    if (req.method === "POST") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const m = JSON.parse(body || "{}").mode;
        if (["normal", "fail", "partial"].includes(m)) {
          mode = m;
          console.log(`[mock] mode -> ${m}`);
          return respond(res, 200, { mode });
        }
        respond(res, 400, { error: "mode must be normal|fail|partial" });
      });
      return;
    }
  }

  if (url.pathname !== "/api/v1/attendance") return respond(res, 404, { error: "unknown path" });
  if (req.headers["x-api-key"] !== API_KEY) return respond(res, 401, { error: "bad X-API-Key" });
  if (mode === "fail") return respond(res, 500, { error: "simulated device failure" });

  const start = parseDT(url.searchParams.get("startDate") ?? "");
  const end = parseDT(url.searchParams.get("endDate") ?? "");
  if (start == null || end == null) return respond(res, 400, { error: "bad startDate/endDate" });

  const users = scenario.users.filter((u, i) => (mode === "partial" ? i % 5 < 3 : true));
  const keep = new Set(users.map((u) => u.userid));
  const events = scenario.events.filter((e) => {
    const t = parseDT(e.eventdatetime);
    return keep.has(e.userid) && t != null && t >= start && t <= end;
  });

  // daily rollup: only users flagged inRollup (mirrors the real controller,
  // where some enrolled IDs never appear in the rollup — sync rebuilds them
  // from raw events via mergeEventDays).
  const byDay = new Map();
  for (const e of events) {
    const t = parseDT(e.eventdatetime);
    const key = `${e.userid}|${fmtDate(t)}`;
    (byDay.get(key) ?? byDay.set(key, []).get(key)).push({ t, e });
  }
  const inRollup = new Set(users.filter((u) => u.inRollup).map((u) => u.userid));
  const daily = [];
  for (const [key, scans] of byDay) {
    const [userid] = key.split("|");
    if (!inRollup.has(userid)) continue;
    scans.sort((a, b) => a.t - b.t);
    const first = scans[0];
    const last = scans[scans.length - 1];
    daily.push({
      date: fmtDate(first.t),
      userid,
      username: first.e.username,
      firstIn: `${fmtDate(first.t)} ${pad(new Date(first.t).getUTCHours())}:${pad(new Date(first.t).getUTCMinutes())}:00`,
      ...(scans.length > 1
        ? { lastOut: `${fmtDate(last.t)} ${pad(new Date(last.t).getUTCHours())}:${pad(new Date(last.t).getUTCMinutes())}:00` }
        : { lastOut: `${fmtDate(first.t)} 18:00:00`, shiftEndTime: `${fmtDate(first.t)} 18:00:00` }), // phantom-out realism
      eventCount: scans.length,
    });
  }

  respond(res, 200, {
    "daily-attendance": daily,
    "event-ta-date": events.map((e) => ({ userid: e.userid, username: e.username, eventdatetime: e.eventdatetime })),
  });
});

server.listen(PORT, () => console.log(`[mock-biometric] listening on http://localhost:${PORT} — mode=${mode}, ${scenario.events.length} events loaded`));
