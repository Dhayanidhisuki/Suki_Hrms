/**
 * Next.js Proxy — the single gate every request passes through.
 *
 * Security audit 2026-11-07 (H1, M3, L3, L7) changed this from an allow-list
 * of protected prefixes to DEFAULT-DENY:
 *   - every page and every /api route needs a valid session, except the
 *     public ones listed in PUBLIC_PAGES / PUBLIC_API;
 *   - identity headers (x-user-id, x-role-*, x-company-id, x-is-superadmin,
 *     x-employee-id, x-interviewer-only) are stripped from EVERY incoming
 *     request, so no route — matched or not — can be fed a forged identity;
 *   - a valid signature is not enough: the session is re-checked against the
 *     User row (active, not deleted, same role/company, password unchanged,
 *     not signed out — src/lib/session.ts) and the 12-hour absolute limit;
 *   - state-changing API calls from another site's page are refused (CSRF);
 *   - a page the role may not open shows /access-denied instead of quietly
 *     redirecting, so URL tampering is visible to the user.
 *
 * Permission DB checks for individual actions still happen in route handlers;
 * the page/API rules here are the coarse module gate driven by Admin › Roles.
 *
 * Per-company module gate: in Next 16 proxy runs on the Node runtime, so it
 * CAN read the database here. After token verification we resolve the
 * request path to a module-catalog key (src/lib/moduleCatalog.ts) and, for
 * company users only, block the page or API when the superadmin disabled
 * that module. No CompanyModule rows → nothing blocked.
 */

import { NextResponse, type NextRequest } from 'next/server';
import { verifyTokenJose, type TokenPayload } from '@/lib/jwt';
import { disabledModuleKeys, moduleKeyForPath } from '@/lib/moduleCatalog';
import { permissionModulesForRole } from '@/lib/rbac';
import { levelFor } from '@/lib/pageAccess/catalog';
import { mayWrite } from '@/lib/pageAccess/writes';
import { pageAccessForRole } from '@/lib/pageAccess/server';
import { employeeTabRefusal } from '@/lib/pageAccess/employeeTabs';
import { assetDeskAllowsApi } from '@/lib/assetDesk';
import { isAssetDeskUser } from '@/lib/assetDesk.server';
import { flowsForPath, hiddenPathsFor } from '@/lib/approvalFlowAccess';
import { SESSION_COOKIE, checkSession, sessionCookieOptions } from '@/lib/session';
import { prisma } from '@/lib/prisma';
import { roleCanEditRecruitment } from '@/lib/recruitment/access';

/** Pages anyone may open without signing in. */
const PUBLIC_PAGES = ['/login', '/forgot-password', '/reset-password', '/portal', '/access-denied'];
/** APIs that work without a session (they authenticate by other means, or are the sign-in flow itself). */
const PUBLIC_API = [
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/auth/seed-superadmin', // gated by SUPERADMIN_SETUP_TOKEN
  '/api/auth/health', // 404 in production
  '/api/portal', // candidate portal — its own random token
  '/api/ess/location/pass', // on-duty location pass — its own narrow token (src/lib/locationPass.ts)
];

/** Headers only this proxy may set. Anything a client sends under these names is dropped. */
const IDENTITY_HEADERS = [
  'x-user-id',
  'x-role-id',
  'x-role-code',
  'x-company-id',
  'x-is-superadmin',
  'x-employee-id',
  'x-interviewer-only',
  // Per-request id for the audit trail (src/lib/audit/autoAudit.ts) — set below, never by the client.
  'x-request-id',
];

/**
 * HR-side surfaces — pages and the APIs that carry no per-handler permission
 * check of their own. An ESS-only login (an employee with a role holding no
 * permission) must never reach them, whatever the sidebar shows. This is the
 * server-side half of the nav rule in Sidebar.tsx.
 */
/** prefix → permission modules, ANY of which unlocks it. [] = any HR permission. */
const HR_ONLY_PAGE_RULES: Array<[string, string[]]> = [
  ['/masters', ['masters']],
  ['/payroll', ['payroll']],
  ['/workforce', ['workforce']],
  ['/employees', ['employee']],
  ['/reports', ['payroll', 'workforce', 'employee']],
  ['/recruitment', ['masters', 'employee']],
  ['/dashboard/', []],
  ['/admin', ['admin']],
  ['/compliance', []],
  // Learning admin screens (Sessions, Courses, Skill Matrix …). There is no
  // "learning" permission module, so — like the Learning API gate below — any
  // HR permission unlocks them; employees use /ess (My Courses, My Skills, My
  // Trainings) and managers /approvals/learning, which stay open.
  ['/learning', []],
];
/** Recruitment + JD APIs have no handler-level permission check. */
const HR_ONLY_API_RULES: Array<[string, string[]]> = [
  ['/api/recruitment', ['masters', 'employee']],
  ['/api/jd-master', ['masters', 'employee']],
  ['/api/performance/rating-scales', []],
  ['/api/admin/organization-chart', ['admin', 'employee']],
];

/**
 * The two recruitment endpoints an assigned interviewer needs — their own
 * interview list and the scorecard — are open to every signed-in login, not
 * just HR. A request let through this way is tagged `x-interviewer-only`, and
 * the handlers then restrict it to interviews assigned to the signed-in
 * employee (never other candidates' data).
 */
const INTERVIEWER_LIST = /^\/api\/recruitment\/interview-schedules\/?$/; // GET only — creating a schedule stays HR-only
const INTERVIEWER_SCORECARD = /^\/api\/recruitment\/interview-schedules\/\d+\/evaluate\/?$/; // GET form, POST submit
/** Recruitment writes a view-only role may still make: a scorecard or approval that names it personally. */
const RECRUITMENT_PERSONAL_WRITE = /^\/api\/recruitment\/(interview-schedules\/\d+\/evaluate|approvals\/\d+\/decide)\/?$/;

function startsWithSegment(pathname: string, prefix: string) {
  const p = prefix.endsWith('/') ? prefix.slice(0, -1) : prefix;
  return pathname === p || pathname.startsWith(`${p}/`);
}


/** Learning module API prefixes (see H4 in docs/SECURITY_AUDIT_2026-11-07.md). */
const LEARNING_API_PREFIXES = [
  '/api/skill-levels', '/api/competencies', '/api/competency-requirements', '/api/skill-matrix',
  '/api/training-plans', '/api/monthly-training-plans', '/api/training-plan-lines', '/api/training-schedules',
  '/api/training-programs', '/api/trainers', '/api/training-venues', '/api/training-needs',
  '/api/training-nominations', '/api/training-attendance', '/api/training-feedback', '/api/training-history',
  '/api/question-bank', '/api/question-bank-groups', '/api/assessments', '/api/assessment-attempts',
  '/api/training-effectiveness', '/api/my-trainings', '/api/training-dashboard', '/api/training-policies',
  '/api/training-budgets', '/api/induction-programs', '/api/induction-assignments', '/api/ojt-assignments',
  '/api/training-checklists', '/api/training-compliance', '/api/training-certificates', '/api/skills',
  '/api/skill-requirements', '/api/employee-skill-levels', '/api/training-documents', '/api/external-trainings',
  '/api/idp', '/api/training-recommendations', '/api/training-reports', '/api/training-cost-items',
  '/api/training-mentors', '/api/training-resources', '/api/training-providers', '/api/certification-masters',
  '/api/training-methods', '/api/learning-automation', '/api/courses', '/api/learning-paths', '/api/my-courses',
];

function isLearningApi(pathname: string) {
  return LEARNING_API_PREFIXES.some((p) => startsWithSegment(pathname, p));
}

/**
 * Learning APIs an ESS-only login may still call. Reads are open (catalogue,
 * own history) except the question bank, assessments, grading queue,
 * budgets, costs and reports. Writes are limited to the employee's own
 * actions and to endpoints that check the caller's own role inside the
 * handler (trainer / mentor / approver / manager steps).
 */
const ESS_LEARNING_HIDDEN_READS = [
  '/api/question-bank', '/api/question-bank-groups', '/api/assessments', '/api/assessment-attempts',
  '/api/training-budgets', '/api/training-cost-items', '/api/training-reports', '/api/training-dashboard',
];
const ESS_LEARNING_WRITES = [
  '/api/my-trainings', '/api/assessment-attempts', '/api/training-feedback', '/api/training-effectiveness',
  // training-plan-lines is not here: no employee / manager screen writes plan lines (HR only).
  '/api/training-nominations', '/api/training-attendance', '/api/training-needs', '/api/training-plans',
  '/api/skill-matrix', '/api/employee-skill-levels', '/api/external-trainings',
  '/api/training-documents',
  // A reporting manager turns their own team's skill gaps into training needs (handler checks the team).
  '/api/learning-automation/gap-needs',
  // The learner's own e-learning: self-enrol and module progress (handler scopes to the caller).
  '/api/my-courses',
];
const SCHEDULE_CHECK_IN = /^\/api\/training-schedules\/\d+\/check-in\/?$/;
type RecruitmentKind = 'candidate' | 'offer' | 'interview' | 'joining' | 'appointment' | 'jobPosting' | 'requisition' | 'applicant';
const RECRUITMENT_ID_PATHS: Array<[RegExp, RecruitmentKind]> = [
  [/^\/api\/recruitment\/candidates\/(\d+)(?:\/|$)/, 'candidate'],
  [/^\/api\/recruitment\/offer-letters\/(\d+)(?:\/|$)/, 'offer'],
  [/^\/api\/recruitment\/interview-schedules\/(\d+)(?:\/|$)/, 'interview'],
  [/^\/api\/recruitment\/candidate-joinings\/(\d+)(?:\/|$)/, 'joining'],
  [/^\/api\/recruitment\/appointment-orders\/(\d+)(?:\/|$)/, 'appointment'],
  [/^\/api\/recruitment\/job-postings\/(\d+)(?:\/|$)/, 'jobPosting'],
  [/^\/api\/recruitment\/requisitions\/(\d+)(?:\/|$)/, 'requisition'],
  [/^\/api\/recruitment\/applicants\/(\d+)(?:\/|$)/, 'applicant'],
];
function recruitmentRecordFromPath(pathname: string): { kind: RecruitmentKind; id: number } | null {
  for (const [re, kind] of RECRUITMENT_ID_PATHS) {
    const m = re.exec(pathname);
    if (m) return { kind, id: Number(m[1]) };
  }
  return null;
}

/** /api/employees/<id>/… and /employees/<id>/… — the id must be an employee of the caller's company. */
const EMPLOYEE_ID_PATH = /^\/(?:api\/)?employees\/(\d+)(?:\/|$)/;

function essMayUseLearningApi(pathname: string, method: string) {
  const m = method.toUpperCase();
  if (m === 'GET' || m === 'HEAD') {
    return !ESS_LEARNING_HIDDEN_READS.some((p) => startsWithSegment(pathname, p));
  }
  if (SCHEDULE_CHECK_IN.test(pathname)) return true;
  // training-plans: only the approval actions on an existing plan, never create/delete.
  if (startsWithSegment(pathname, '/api/training-plans')) return pathname !== '/api/training-plans' && m !== 'DELETE';
  return ESS_LEARNING_WRITES.some((p) => startsWithSegment(pathname, p));
}

function strippedHeaders(request: NextRequest): Headers {
  const h = new Headers(request.headers);
  for (const name of IDENTITY_HEADERS) h.delete(name);
  h.delete('x-nonce');
  return h;
}

/**
 * Script Content-Security-Policy with a fresh nonce per page (security audit
 * 2026-11-07, M7). Next.js reads the nonce from the request's CSP header and
 * stamps it on its own scripts; the root layout stamps it on the theme
 * script. 'strict-dynamic' lets those scripts load the app's chunks, while an
 * injected <script> without the nonce is blocked. Workers (the PDF viewer)
 * stay allowed from this site.
 */
function scriptPolicy(nonce: string) {
  const dev = process.env.NODE_ENV !== 'production';
  // Repeats next.config.ts's directives so the page policy is complete
  // whichever of the two headers the server keeps.
  return `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}; worker-src 'self' blob:; frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'`;
}

/** Pass a page request on with a nonce'd script policy; APIs pass through unchanged. */
function nextWithPolicy(requestHeaders: Headers, isApiRoute: boolean) {
  if (isApiRoute) return NextResponse.next({ request: { headers: requestHeaders } });
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const policy = scriptPolicy(nonce);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', policy);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', policy);
  return response;
}

/** The hosts this app is served under: the Host / X-Forwarded-Host of the request plus APP_BASE_URL / NEXTAUTH_URL. */
function ownHosts(request: NextRequest): Set<string> {
  const hosts = new Set<string>();
  const add = (v: string | null | undefined) => { if (v) hosts.add(v.split(',')[0]!.trim().toLowerCase()); };
  add(request.headers.get('x-forwarded-host'));
  add(request.headers.get('host'));
  add(request.nextUrl.host);
  for (const env of [process.env.APP_BASE_URL, process.env.NEXTAUTH_URL]) {
    try { if (env) add(new URL(env).host); } catch { /* ignore a malformed value */ }
  }
  return hosts;
}

/**
 * CSRF guard: a browser always sends Origin on a cross-site POST/PUT/PATCH/
 * DELETE. Refuse it when it names another site. No Origin (curl, server to
 * server, same-origin GET) is allowed — those carry no victim's cookie.
 */
function crossSiteWrite(request: NextRequest): boolean {
  const m = request.method.toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return false;
  const origin = request.headers.get('origin');
  if (!origin || origin === 'null') return origin === 'null';
  try {
    return !ownHosts(request).has(new URL(origin).host.toLowerCase());
  } catch {
    return true;
  }
}

function expiredApi(message: string) {
  const res = NextResponse.json({ error: message }, { status: 401, headers: { 'x-session-expired': '1' } });
  res.cookies.set(SESSION_COOKIE, '', { path: '/', maxAge: 0 });
  return res;
}

function toLogin(request: NextRequest, expired: boolean) {
  const url = new URL('/login', request.url);
  if (expired) url.searchParams.set('expired', '1');
  const res = NextResponse.redirect(url);
  if (expired) res.cookies.set(SESSION_COOKIE, '', { ...sessionCookieOptions(request.url), maxAge: 0 });
  return res;
}

function denied(request: NextRequest, isApiRoute: boolean, message = 'Forbidden — insufficient permissions') {
  if (isApiRoute) return NextResponse.json({ error: message }, { status: 403 });
  const url = new URL('/access-denied', request.url);
  url.searchParams.set('from', request.nextUrl.pathname);
  return NextResponse.redirect(url);
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isApiRoute = pathname === '/api' || pathname.startsWith('/api/');

  // Public surfaces: no session needed, but forged identity headers are still dropped.
  const isPublic = isApiRoute
    ? PUBLIC_API.some((p) => startsWithSegment(pathname, p))
    : PUBLIC_PAGES.some((p) => startsWithSegment(pathname, p));
  if (isPublic) {
    if (isApiRoute && crossSiteWrite(request)) {
      return NextResponse.json({ error: 'Cross-site request refused' }, { status: 403 });
    }
    return nextWithPolicy(strippedHeaders(request), isApiRoute);
  }

  if (isApiRoute && crossSiteWrite(request)) {
    return NextResponse.json({ error: 'Cross-site request refused' }, { status: 403 });
  }

  // Extract token — API routes prefer the Authorization header (for
  // non-browser/API clients) but fall back to the session cookie, since
  // browser fetch() calls from our own pages send it automatically and
  // don't set an Authorization header. Pages always use the cookie.
  let token: string | null = null;
  if (isApiRoute) {
    const authHeader = request.headers.get('authorization');
    token = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : request.cookies.get(SESSION_COOKIE)?.value ?? null;
  } else {
    token = request.cookies.get(SESSION_COOKIE)?.value ?? null;
  }

  if (!token) {
    return isApiRoute ? expiredApi('Not signed in') : toLogin(request, false);
  }

  // Signature + expiry (the 30-minute idle limit is the token's own expiry).
  const payload: TokenPayload | null = await verifyTokenJose(token);
  if (!payload) {
    return isApiRoute ? expiredApi('Session expired — please sign in again') : toLogin(request, true);
  }

  // The token is genuine — is the session still allowed? (user active, same
  // role/company, password unchanged, not signed out, under 12 hours.)
  const session = await checkSession(payload);
  if (!session.ok) {
    return isApiRoute ? expiredApi('Session ended — please sign in again') : toLogin(request, true);
  }

  // Superadmin pages are for the platform superadmin only.
  if (!isApiRoute && startsWithSegment(pathname, '/superadmin') && payload.isSuperAdmin !== true) {
    return denied(request, false);
  }

  // Legacy PMS supporting documents written to public/uploads before the
  // security audit: no longer downloadable without signing in — HR with a
  // payroll permission only. New uploads live in private storage (/api/uploads/pms).
  if (!isApiRoute && startsWithSegment(pathname, '/uploads') && payload.isSuperAdmin !== true) {
    const roleId = payload.roleId !== undefined ? Number(payload.roleId) : null;
    const modules = roleId !== null ? await permissionModulesForRole(roleId) : [];
    if (!modules.includes('payroll')) return denied(request, false);
  }

  // Recruitment records opened by id must belong to the caller's company
  // (security audit 2026-11-07, H6). NULL = a legacy row the migration could
  // not assign — still visible so nothing in flight disappears.
  if (isApiRoute && payload.isSuperAdmin !== true) {
    const rec = recruitmentRecordFromPath(pathname);
    if (rec) {
      const companyId = payload.companyId !== undefined ? Number(payload.companyId) : -1;
      const own = { OR: [{ companyId }, { companyId: null }] };
      const found = await (async () => {
        switch (rec.kind) {
          case 'candidate': return prisma.candidate.count({ where: { id: rec.id, ...own } });
          case 'offer': return prisma.offerLetter.count({ where: { id: rec.id, candidate: own } });
          case 'interview': return prisma.interviewSchedule.count({ where: { id: rec.id, candidate: own } });
          case 'joining': return prisma.candidateJoining.count({ where: { id: rec.id, candidate: own } });
          case 'appointment': return prisma.appointmentOrder.count({ where: { id: rec.id, candidate: own } });
          case 'jobPosting': return prisma.jobPosting.count({ where: { id: rec.id, ...own } });
          case 'requisition': return prisma.manpowerRequisition.count({ where: { id: rec.id, ...own } });
          case 'applicant': return prisma.recruitmentApplicant.count({ where: { id: rec.id, companyId } });
        }
      })();
      if (!found) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }
  }

  // Company separation (security audit 2026-11-07, H5): any request naming an
  // employee by id — /api/employees/<id>/… or the /employees/<id> pages — must
  // name an employee of the caller's own company. Changing the id in the
  // address bar to another company's employee now gets "not found".
  if (payload.isSuperAdmin !== true) {
    const m = EMPLOYEE_ID_PATH.exec(pathname);
    if (m) {
      const employeeId = Number(m[1]);
      const inCompany = payload.companyId !== undefined && (await prisma.employee.count({
        where: { id: employeeId, companyId: Number(payload.companyId) },
      })) > 0;
      if (!inCompany) {
        return isApiRoute
          ? NextResponse.json({ error: 'Employee not found' }, { status: 404 })
          : denied(request, false);
      }
    }
  }

  // Module gate — superadmin and paths outside the catalog are never gated.
  if (payload.isSuperAdmin !== true && payload.companyId !== undefined) {
    const modKey = moduleKeyForPath(pathname);
    if (modKey) {
      const disabled = await disabledModuleKeys(Number(payload.companyId));
      if (disabled.has(modKey)) {
        if (isApiRoute) {
          return NextResponse.json(
            { error: 'This module is disabled for your company' },
            { status: 403 }
          );
        }
        return denied(request, false, 'This module is disabled for your company');
      }
    }
  }

  // Never trust a client-supplied value for the interviewer-only marker.
  let interviewerOnly = false;

  // HR-side gate — superadmin is handled by its own section/routes.
  if (payload.isSuperAdmin !== true) {
    const rules = isApiRoute ? HR_ONLY_API_RULES : HR_ONLY_PAGE_RULES;
    // The OT report doubles as the OT 360 view for employees and team leads: it is
    // open to every signed-in login except gate security, and the report API itself
    // scopes the rows to the viewer (everyone / team / self).
    const openOt360 =
      !isApiRoute &&
      startsWithSegment(pathname, '/reports/attendance/overtime') &&
      payload.roleCode !== 'security' &&
      payload.roleCode !== 'security-lead';
    const rule = openOt360 ? undefined : rules.find(([prefix]) => startsWithSegment(pathname, prefix));
    if (rule) {
      const roleId = payload.roleId !== undefined ? Number(payload.roleId) : null;
      let allowed = false;
      if (roleId !== null && payload.roleCode !== 'security') {
        const modules = await permissionModulesForRole(roleId);
        allowed = rule[1].length === 0 ? modules.length > 0 : rule[1].some((m) => modules.includes(m));
      }
      // ESS Asset Desk (Masters > Asset Masters → Asset managers): the asset APIs its page
      // writes through. Their handlers check the caller again (assetDeskMayCall).
      if (
        !allowed && isApiRoute && payload.roleCode !== 'security' && payload.roleCode !== 'security-lead' &&
        assetDeskAllowsApi(pathname, request.method) && (await isAssetDeskUser(payload.userId))
      ) {
        allowed = true;
      }
      if (
        !allowed && isApiRoute &&
        ((request.method === 'GET' && INTERVIEWER_LIST.test(pathname)) ||
          ((request.method === 'GET' || request.method === 'POST') && INTERVIEWER_SCORECARD.test(pathname)))
      ) {
        allowed = true;
        interviewerOnly = true;
      }
      if (!allowed) {
        return denied(request, isApiRoute);
      }
      // Holding the module is enough to read Recruitment; changing it needs edit rights.
      if (
        isApiRoute && !interviewerOnly && request.method !== 'GET' &&
        startsWithSegment(pathname, '/api/recruitment') && !RECRUITMENT_PERSONAL_WRITE.test(pathname) &&
        !(payload.roleId !== undefined && (await roleCanEditRecruitment(Number(payload.roleId))))
      ) {
        return NextResponse.json({ error: 'Your role can view Recruitment but not change it.' }, { status: 403 });
      }
    }

    // Learning (security audit 2026-11-07, H4): the Learning APIs had no
    // permission checks, so an ESS-only login could edit or delete any
    // training data and read the question bank. An ESS-only login (role
    // holding no permission) now keeps only what its own screens use.
    if (isApiRoute && isLearningApi(pathname)) {
      const roleId = payload.roleId !== undefined ? Number(payload.roleId) : null;
      const isHr = roleId !== null && (await permissionModulesForRole(roleId)).length > 0;
      if (!isHr && !essMayUseLearningApi(pathname, request.method)) {
        return denied(request, true);
      }
    }
  }

  // Per-page View / Edit (Admin > Roles). Only a role that has a page list is
  // affected, and the list only narrows: every check above still applies.
  if (payload.isSuperAdmin !== true && payload.roleId !== undefined && payload.roleCode !== 'company-admin') {
    const access = await pageAccessForRole(Number(payload.roleId));
    // The ESS Asset Desk's APIs belong to the asset managers' own page, never to a role's list.
    const assetDeskCall =
      !!access && isApiRoute && payload.roleCode !== 'security' && payload.roleCode !== 'security-lead' &&
      assetDeskAllowsApi(pathname, request.method) && (await isAssetDeskUser(payload.userId));
    if (access && !assetDeskCall) {
      if (!isApiRoute && levelFor(pathname, access) === 'NONE') {
        // The landing pages are where sign-in sends people: fall back to the person's own dashboard.
        if (pathname === '/' || startsWithSegment(pathname, '/dashboard')) {
          return NextResponse.redirect(new URL('/ess/dashboard', request.url));
        }
        return denied(request, false);
      }
      const isWrite = !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
      if (isApiRoute && isWrite && !interviewerOnly && !mayWrite(pathname, access)) {
        return NextResponse.json({ error: 'Your role can view this page but not change it.' }, { status: 403 });
      }
      // Employee profile tabs (Admin > Roles, under Employee Master): Hidden refuses the
      // tab's data, Read only its writes.
      const tabRefusal = isApiRoute ? employeeTabRefusal(pathname, request.method, access) : null;
      if (tabRefusal) return NextResponse.json({ error: tabRefusal }, { status: 403 });
    }
  }

  // Masters > Approval Chain Live / Hold: a flow's approval page is shown only to
  // its approvers and admin while Live, to nobody while on Hold; its ESS page is
  // hidden while on Hold. The sidebar hides them too — this is the server side.
  if (!isApiRoute && payload.isSuperAdmin !== true && payload.companyId !== undefined) {
    const codes = flowsForPath(pathname);
    if (codes.length > 0) {
      const hidden = await hiddenPathsFor(Number(payload.companyId), {
        userId: Number(payload.userId) || 0,
        roleId: payload.roleId !== undefined ? Number(payload.roleId) : null,
        roleCode: payload.roleCode ?? null,
        isSuperAdmin: false,
      }, codes);
      if (hidden.some((p) => startsWithSegment(pathname, p))) {
        return denied(request, false);
      }
    }
  }

  // Add user info to request headers for downstream route handlers. Every
  // identity header is deleted first, then set only from the verified token —
  // a superadmin token (no role/company) can no longer smuggle client values in.
  const requestHeaders = strippedHeaders(request);
  if (interviewerOnly) requestHeaders.set('x-interviewer-only', '1');
  requestHeaders.set('x-user-id', String(payload.userId));
  requestHeaders.set('x-is-superadmin', String(payload.isSuperAdmin === true));
  if (payload.roleId !== undefined) requestHeaders.set('x-role-id', String(payload.roleId));
  if (payload.roleCode !== undefined) requestHeaders.set('x-role-code', payload.roleCode);
  if (payload.companyId !== undefined) requestHeaders.set('x-company-id', String(payload.companyId));
  // Groups every audit row this request writes (AuditLog.correlationId).
  requestHeaders.set('x-request-id', crypto.randomUUID());

  const response = nextWithPolicy(requestHeaders, isApiRoute);
  // Signed-in pages must never be served from the browser's cache after
  // sign-out (Back button) or to the next person at a shared PC.
  if (!isApiRoute) response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

export const config = {
  // Every request except Next's static build output and plain static files.
  // (Default-deny happens inside proxy(); the matcher only skips assets.)
  matcher: [
    // The extension skip applies only outside /api and /uploads — /api/uploads/…/photo.png
    // and the legacy public /uploads/pms files must still pass through here.
    '/((?!_next/static|_next/image|favicon\\.ico|icon\\.svg|apple-icon\\.png|(?!api/|uploads/).*\\.(?:png|jpe?g|gif|svg|webp|ico|css|js|map|woff2?|ttf|otf)$).*)',
  ],
};
