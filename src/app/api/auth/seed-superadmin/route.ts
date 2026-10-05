/**
 * POST /api/auth/seed-superadmin
 *
 * Bootstraps the platform's first superadmin login. Superadmin is the
 * chicken-and-egg entry point into the whole company-scoped RBAC system —
 * nothing else can create it, since every other account (company-admin,
 * hr-admin, hr-viewer, ...) is created BY a superadmin via
 * POST /api/superadmin/companies/[id]/bootstrap-admin.
 *
 * Refuses to run if a superadmin already exists (isSuperAdmin: true), so
 * this can't be used to mint extra superadmin accounts once one is set up —
 * do that from Admin/Superadmin UI instead once one exists. Safe to call
 * repeatedly before that point.
 *
 * Gated by SUPERADMIN_SETUP_TOKEN: unset that env var (the default) and this
 * route is disabled outright — a new install's first deploy must not expose
 * an unauthenticated "whoever calls this first owns the app" endpoint. When
 * set, the caller must send it back as the `x-setup-token` header. The
 * password is generated per call, never hard-coded, and is only ever
 * returned once, in this response.
 */

import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import bcrypt from 'bcryptjs';

const SUPERADMIN_EMAIL = 'superadmin@suki.hrms';

export async function POST(request: NextRequest) {
  const setupToken = process.env.SUPERADMIN_SETUP_TOKEN;
  if (!setupToken) {
    return NextResponse.json(
      { error: 'Superadmin bootstrap is disabled on this install (SUPERADMIN_SETUP_TOKEN is not set).' },
      { status: 404 }
    );
  }
  if (request.headers.get('x-setup-token') !== setupToken) {
    return NextResponse.json({ error: 'Invalid or missing setup token.' }, { status: 403 });
  }

  const existing = await prisma.user.findFirst({ where: { isSuperAdmin: true } });
  if (existing) {
    return NextResponse.json(
      {
        error: 'A superadmin already exists — this route only bootstraps the first one.',
        existingEmail: existing.email,
      },
      { status: 409 }
    );
  }

  const password = randomBytes(18).toString('base64url');

  const user = await prisma.user.create({
    data: {
      email: SUPERADMIN_EMAIL,
      passwordHash: await bcrypt.hash(password, 10),
      isSuperAdmin: true,
      isActive: true,
    },
    select: { id: true, email: true },
  });

  return NextResponse.json({
    message: 'Superadmin created. Save this password now — it is not stored or shown again.',
    user,
    credentials: { email: SUPERADMIN_EMAIL, password },
  });
}
