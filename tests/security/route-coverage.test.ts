/**
 * Route coverage guard (security audit 2026-11-07).
 *
 * Reads every src/app/api/**\/route.ts and fails when:
 *  1. a handler has no authentication / permission check of its own and is
 *     not already listed in unguarded-routes.baseline.json (routes in the
 *     baseline are covered by the proxy's module/HR/Learning gates, or are
 *     self-scoped through helpers this scan cannot see — every NEW route
 *     must carry an explicit check);
 *  2. checkEmployeePermission is used outside /api/employees and /api/uploads,
 *     or checkMasterPermission on a path missing from MASTER_PATH_TO_GROUP
 *     (both helpers refuse such paths at runtime — this catches it earlier);
 *  3. any route reads the client-forgeable x-employee-id header;
 *  4. the proxy's public allow-list changes without this test being updated.
 *
 * Regenerate the baseline only after review:
 *   UPDATE_ROUTE_BASELINE=1 npx vitest run -c vitest.security.config.mts tests/security/route-coverage.test.ts
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
const API = path.join(ROOT, 'src/app/api');
const BASELINE = path.join(__dirname, 'unguarded-routes.baseline.json');

const CHECK = new RegExp([
  'check[A-Za-z]*Permission\\(', 'checkBenefitsAccess\\(', 'checkBenefitRequestApprover\\(', 'hasPermission\\(',
  'hasAnyPermission(InModule)?\\(', 'requireSuperAdmin', 'x-is-superadmin', 'requireSelfEdit', 'requireChainApprover',
  'requireOwnEmployee', 'resolveOwnEmployeeId', 'requireOwn', 'getPmsAccess\\(', 'getChatActor\\(', 'openDocumentRequest\\(',
  'resolveDocumentContext\\(', 'resolveDocumentActor\\(', 'callerEmployeeId\\(', 'learningAuth\\(', 'x-role-code',
  'x-interviewer-only', 'verifyToken', 'canAccess\\w*\\(', 'canActOnStage\\(', 'resolveSelf\\(', 'getSessionUser',
  'requireRecruitment\\(', 'recruitmentRole\\(',
  // src/lib/doc-templates/route-scope.ts — shared guards for the Document
  // Templates API; each wraps checkMasterPermission/checkSpecificPermission.
  'scopedRequest\\(', 'scopedReadRequest\\(', 'scopedDocType\\(', 'scopedReadDocType\\(', 'requirePersonAccess\\(',
  // src/lib/essSelf.ts — getCompanyId + resolveOwnEmployeeId; 403 when there is no linked employee.
  'ownEmployee\\(',
  // src/lib/manualArrearApproval.ts: only the arrear's current approver (canActOnStage), never whoever added it.
  'decideManualArrear\\(',
  // src/lib/approvalChainEngine.ts: Masters > Approval Chain — 'forbidden' (403) unless the caller holds the current stage (canActOnStage).
  'decideChainApproval\\(', 'decideChainReject\\(',
  // src/lib/approvalRevoke.ts: 401 without a user, 403 unless Admin (isAdminRequest), then company scope — first call in every */[id]/revoke route.
  'revokeGate\\(',
].join('|'));

const PUBLIC_PREFIXES = ['/api/auth/login', '/api/auth/logout', '/api/auth/forgot-password', '/api/auth/reset-password',
  '/api/auth/seed-superadmin', '/api/auth/health', '/api/portal', '/api/ess/location/pass', '/api/[...path]'];

function routes(): string[] {
  const out: string[] = [];
  (function walk(d: string) {
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) walk(p);
      else if (f === 'route.ts') out.push(p);
    }
  })(API);
  return out.sort();
}

function urlOf(file: string) {
  return '/' + path.relative(path.join(ROOT, 'src/app'), path.dirname(file)).split(path.sep).join('/');
}

function unguardedHandlers(): string[] {
  const rows: string[] = [];
  for (const file of routes()) {
    const url = urlOf(file);
    if (PUBLIC_PREFIXES.some((p) => url === p || url.startsWith(p + '/'))) continue;
    const code = fs.readFileSync(file, 'utf8');
    const parts = code.split(/export (?:async )?function (GET|POST|PUT|PATCH|DELETE)\b/);
    for (let i = 1; i < parts.length; i += 2) {
      const body = parts[i + 1];
      if (CHECK.test(body)) continue;
      // A local helper called from the handler that does the check counts.
      const calls = [...body.matchAll(/\b([A-Za-z_]\w*)\(/g)].map((m) => m[1]);
      const viaHelper = calls.some((name) => {
        const m = code.match(new RegExp(`(function ${name}\\b|const ${name}\\s*=)[\\s\\S]{0,4000}`));
        return !!m && CHECK.test(m[0]);
      });
      if (!viaHelper) rows.push(`${parts[i]} ${url}`);
    }
  }
  return rows.sort();
}

describe('API route coverage', () => {
  it('no new route ships without an auth / permission check', () => {
    const current = unguardedHandlers();
    if (process.env.UPDATE_ROUTE_BASELINE === '1') {
      fs.writeFileSync(BASELINE, JSON.stringify(current, null, 2) + '\n');
    }
    const baseline: string[] = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
    const added = current.filter((r) => !baseline.includes(r));
    expect(added, `New API handlers without an auth/permission check — add one (checkSpecificPermission, getCompanyId + resolveOwnEmployeeId, …):\n${added.join('\n')}`).toEqual([]);
  });

  it('fail-closed helpers are only used where they have a rule', () => {
    // The path → group table lives in src/lib/masterGroups.ts (main) or src/lib/rbac-masters.ts (ace).
    const libDir = path.join(ROOT, 'src/lib');
    const tableFile = fs.readdirSync(libDir).map((f) => path.join(libDir, f))
      .find((f) => f.endsWith('.ts') && /PATH_TO_GROUP: Record<string, MasterGroup>/.test(fs.readFileSync(f, 'utf8')));
    expect(tableFile, 'master path → group table not found').toBeTruthy();
    const masterGroups = fs.readFileSync(tableFile!, 'utf8');
    const prefixes = [...masterGroups.matchAll(/'(\/api\/[^']+)':/g)].map((m) => m[1]);
    const problems: string[] = [];
    for (const file of routes()) {
      const code = fs.readFileSync(file, 'utf8');
      const sample = urlOf(file).replace(/\[\.\.\.[^\]]+\]/g, 'x').replace(/\[[^\]]+\]/g, '1');
      if (/checkEmployeePermission\(/.test(code) && !(sample.startsWith('/api/employees') || sample.startsWith('/api/uploads'))) {
        problems.push(`checkEmployeePermission on ${sample}`);
      }
      if (/checkMasterPermission\(/.test(code) && !prefixes.some((p) => sample === p || sample.startsWith(p + '/'))) {
        problems.push(`checkMasterPermission on unmapped ${sample}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('no route trusts the client-supplied x-employee-id header', () => {
    const offenders = routes().filter((f) => /headers\.get\(['"]x-employee-id['"]\)/.test(fs.readFileSync(f, 'utf8')));
    expect(offenders.map(urlOf)).toEqual([]);
  });

  it('proxy public allow-list is exactly the reviewed set', () => {
    const proxy = fs.readFileSync(path.join(ROOT, 'src/proxy.ts'), 'utf8');
    const block = proxy.slice(proxy.indexOf('const PUBLIC_API = ['), proxy.indexOf('];', proxy.indexOf('const PUBLIC_API = [')));
    const listed = [...block.matchAll(/'(\/api\/[^']+)'/g)].map((m) => m[1]).sort();
    expect(listed).toEqual(['/api/auth/forgot-password', '/api/auth/health', '/api/auth/login', '/api/auth/logout',
      '/api/auth/reset-password', '/api/auth/seed-superadmin', '/api/ess/location/pass', '/api/portal']);
  });
});
