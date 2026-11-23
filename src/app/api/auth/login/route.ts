/**
 * POST /api/auth/login
 * Body: { email: string, password: string } — `email` may also be an Emp ID
 * (2026-11-20): the account's Login ID or its linked employee's Emp ID.
 * Returns: { user: { id, email, roleCode } } + sets httpOnly cookie
 *
 * Validates credentials against the User table (bcrypt compare).
 * On success, issues JWT and sets "hrms-token" httpOnly cookie.
 *
 * Session policy (security audit 2026-11-07, H1): the cookie is a
 * browser-session cookie (gone when the browser closes) and the token expires
 * after 30 idle minutes; "remember me" no longer exists. Brute force (M2):
 * 5 wrong passwords lock the account for 15 minutes, and one IP gets 30
 * attempts per 15 minutes.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { signTokenNode } from '@/lib/jwt';
import { SESSION_COOKIE, sessionClaimsFor, sessionCookieOptions } from '@/lib/session';
import { clientIp, hit, isBlocked, reset, LOGIN_ACCOUNT_LIMIT, LOGIN_IP_LIMIT, LOGIN_WINDOW_MS } from '@/lib/rateLimit';
import { securityAlert } from '@/lib/securityAlerts';
import { auditAuth } from '@/lib/audit/authAudit';
import bcrypt from 'bcryptjs';
import { loginChannelError, requestChannel } from '@/lib/loginChannel';

function tooMany(retryAfterSeconds: number) {
  return NextResponse.json(
    { error: `Too many sign-in attempts. Try again in ${Math.max(1, Math.ceil(retryAfterSeconds / 60))} minute(s).` },
    { status: 429, headers: { 'Retry-After': String(retryAfterSeconds) } }
  );
}

export async function POST(request: NextRequest) {
  try {
    let body: { email?: unknown; login?: unknown; password?: unknown };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    // Strings only — an object here would reach Prisma as a filter operator.
    // `email` carries "Email or Emp ID" (2026-11-20); `login` is accepted too.
    const rawId = typeof body?.email === 'string' ? body.email : typeof body?.login === 'string' ? body.login : '';
    const identifier = rawId.trim();
    const password = typeof body?.password === 'string' ? body.password : '';
    const byEmail = identifier.includes('@');

    if (!identifier || !password || identifier.length > 100) {
      return NextResponse.json(
        { error: 'Email or Emp ID and password are required' },
        { status: 400 }
      );
    }

    const ipKey = `login-ip:${clientIp(request)}`;
    const idKey = `login-acct:${identifier.toLowerCase()}`;
    const ipHit = hit(ipKey, LOGIN_IP_LIMIT, LOGIN_WINDOW_MS);
    if (!ipHit.allowed) return tooMany(ipHit.retryAfterSeconds);
    const idLocked = isBlocked(idKey, LOGIN_ACCOUNT_LIMIT);
    if (idLocked.blocked) return tooMany(idLocked.retryAfterSeconds);

    // Find the account — only active, non-deleted. By email as before; or by
    // Emp ID: the user's own Login ID, or the linked employee's Emp ID / code.
    // An Emp ID is unique only within a company, so it can match more than one
    // account; the password then decides, and a tie is refused (sign in by email).
    const include = {
      role: { select: { id: true, code: true } },
      company: { select: { isActive: true, deletedAt: true } },
    } as const;
    const candidates = byEmail
      ? await prisma.user.findMany({ where: { email: identifier, isActive: true, deletedAt: null }, include, take: 1 })
      : await prisma.user.findMany({
          where: {
            isActive: true,
            deletedAt: null,
            OR: [
              { loginId: identifier },
              { employee: { is: { deletedAt: null, OR: [{ oldEmployeeCode: identifier }, { employeeCode: identifier }] } } },
            ],
          },
          include,
          take: 5,
        });

    if (!candidates.length) {
      // Response stays generic on purpose. Still compare against a dummy hash
      // so "no such user" takes as long as "wrong password" (no timing oracle).
      await bcrypt.compare(password, DUMMY_HASH);
      hit(idKey, LOGIN_ACCOUNT_LIMIT, LOGIN_WINDOW_MS);
      console.warn(`[login] failed sign-in (no active user) from ${clientIp(request)}`);
      await auditAuth(request, { action: 'LOGIN_FAILED', userId: null, companyId: null, ref: identifier, remark: byEmail ? 'No active user with this email' : 'No active user with this Emp ID' });
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    }

    // The lock is per account, shared by email and Emp ID sign-in.
    const accountKeyOf = (u: { email: string }) => `login-acct:${u.email.toLowerCase()}`;
    for (const c of candidates) {
      const locked = isBlocked(accountKeyOf(c), LOGIN_ACCOUNT_LIMIT);
      if (locked.blocked) return tooMany(locked.retryAfterSeconds);
    }

    // Compare password
    const matched: typeof candidates = [];
    for (const c of candidates) if (await bcrypt.compare(password, c.passwordHash)) matched.push(c);
    if (!matched.length) {
      // Counted on the account (so Admin › Users "unlock" clears it), not the typed Emp ID.
      for (const user of candidates) {
        const accountKey = accountKeyOf(user);
        hit(accountKey, LOGIN_ACCOUNT_LIMIT, LOGIN_WINDOW_MS);
        console.warn(`[login] failed sign-in (wrong password) for user ${user.id} from ${clientIp(request)}`);
        const nowLocked = isBlocked(accountKey, LOGIN_ACCOUNT_LIMIT).blocked;
        await auditAuth(request, {
          action: nowLocked ? 'LOGIN_LOCKED' : 'LOGIN_FAILED', userId: user.id, companyId: user.companyId ?? null, ref: user.email,
          remark: nowLocked ? 'Wrong password — account locked for 15 minutes' : 'Wrong password',
        });
        if (nowLocked) {
          void securityAlert('Account locked after repeated wrong passwords', [
            `Login: ${user.email} (user #${user.id})`,
            `From IP: ${clientIp(request)}`,
            `Locked for 15 minutes. An administrator can unlock it in Admin › Users.`,
          ]);
        }
      }
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    }
    if (matched.length > 1) {
      for (const u of matched) {
        await auditAuth(request, { action: 'LOGIN_FAILED', userId: u.id, companyId: u.companyId ?? null, ref: identifier, remark: 'Emp ID matches more than one account' });
      }
      return NextResponse.json(
        { error: 'This Emp ID is used by more than one account. Sign in with your email instead.' },
        { status: 409 }
      );
    }
    const user = matched[0];
    reset(accountKeyOf(user));
    if (!byEmail) reset(idKey);

    // Company-active gate: checked only after the password has already
    // matched, so an attacker probing emails can't use this message to learn
    // which companies exist/are deactivated — only someone who already knows
    // the correct password sees it.
    if (!user.isSuperAdmin && (!user.company || !user.company.isActive || user.company.deletedAt)) {
      console.warn(`[login] company deactivated for user ${user.id}`);
      await auditAuth(request, { action: 'LOGIN_FAILED', userId: user.id, companyId: user.companyId ?? null, ref: user.email, remark: 'Company deactivated' });
      return NextResponse.json(
        { error: 'This company account has been deactivated. Contact your platform administrator.' },
        { status: 403 }
      );
    }

    if (!user.isSuperAdmin && !user.role) {
      // Data-integrity guard: every non-superadmin user must have a role.
      console.error(`[login] user ${user.id} has no role and is not superadmin`);
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    }

    // Login access (Admin › Users): Web only / App only / both. After the
    // password check, like the company gate, so it reveals nothing to a guesser.
    const channelErr = loginChannelError(user.loginChannel, requestChannel(request.headers));
    if (channelErr) {
      await auditAuth(request, { action: 'LOGIN_FAILED', userId: user.id, companyId: user.companyId ?? null, ref: user.email, remark: channelErr });
      return NextResponse.json({ error: channelErr }, { status: 403 });
    }

    // Issue JWT (jsonwebtoken — Node runtime). Idle-timeout lifetime; the
    // browser renews it via /api/auth/refresh while the user is active.
    const token = signTokenNode(await sessionClaimsFor(user));

    // Create response with user info
    const response = NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
        isSuperAdmin: user.isSuperAdmin,
        roleCode: user.role?.code ?? null,
      },
    });

    response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(request.url));
    await auditAuth(request, { action: 'LOGIN', userId: user.id, companyId: user.companyId ?? null, ref: user.email });

    if (user.isSuperAdmin) {
      void securityAlert('Superadmin signed in', [`Login: ${user.email} (user #${user.id})`, `From IP: ${clientIp(request)}`]);
    }

    return response;
  } catch (error) {
    // Most likely: the database is unreachable or the Prisma client is stale.
    // The real cause goes to the server console only.
    console.error('[POST /api/auth/login]', error);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}

// bcrypt hash of a random string, used only to equalise timing for unknown emails.
const DUMMY_HASH = bcrypt.hashSync(`dummy-${Math.random()}`, 10);
