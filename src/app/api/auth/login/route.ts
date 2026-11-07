/**
 * POST /api/auth/login
 * Body: { email: string, password: string }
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

function tooMany(retryAfterSeconds: number) {
  return NextResponse.json(
    { error: `Too many sign-in attempts. Try again in ${Math.max(1, Math.ceil(retryAfterSeconds / 60))} minute(s).` },
    { status: 429, headers: { 'Retry-After': String(retryAfterSeconds) } }
  );
}

export async function POST(request: NextRequest) {
  try {
    let body: { email?: unknown; password?: unknown };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    // Strings only — an object here would reach Prisma as a filter operator.
    const email = typeof body?.email === 'string' ? body.email.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!email || !password) {
      return NextResponse.json(
        { error: 'Email and password are required' },
        { status: 400 }
      );
    }

    const ipKey = `login-ip:${clientIp(request)}`;
    const accountKey = `login-acct:${email.toLowerCase()}`;
    const ipHit = hit(ipKey, LOGIN_IP_LIMIT, LOGIN_WINDOW_MS);
    if (!ipHit.allowed) return tooMany(ipHit.retryAfterSeconds);
    const locked = isBlocked(accountKey, LOGIN_ACCOUNT_LIMIT);
    if (locked.blocked) return tooMany(locked.retryAfterSeconds);

    // Find user by email — only active, non-deleted
    const user = await prisma.user.findFirst({
      where: {
        email,
        isActive: true,
        deletedAt: null,
      },
      include: {
        role: { select: { id: true, code: true } },
        company: { select: { isActive: true, deletedAt: true } },
      },
    });

    if (!user) {
      // Response stays generic on purpose. Still compare against a dummy hash
      // so "no such user" takes as long as "wrong password" (no timing oracle).
      await bcrypt.compare(password, DUMMY_HASH);
      hit(accountKey, LOGIN_ACCOUNT_LIMIT, LOGIN_WINDOW_MS);
      console.warn(`[login] failed sign-in (no active user) from ${clientIp(request)}`);
      await auditAuth(request, { action: 'LOGIN_FAILED', userId: null, companyId: null, ref: email, remark: 'No active user with this email' });
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    }

    // Compare password
    const passwordMatch = await bcrypt.compare(password, user.passwordHash);
    if (!passwordMatch) {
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
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    }
    reset(accountKey);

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
