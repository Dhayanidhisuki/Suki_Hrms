/**
 * GET /api/superadmin/companies/[id]/modules — the module catalog merged
 *     with this company's saved on/off state (no row → enabled).
 * PUT /api/superadmin/companies/[id]/modules — save toggle states; upserts
 *     CompanyModule rows and clears the proxy-side disabled-module cache.
 *
 * Superadmin-only (requireSuperAdmin). Company-scoped users never reach this
 * route — /api/superadmin/* sits behind the same guard as the companies API.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireSuperAdmin } from '@/lib/rbac-superadmin';
import {
  MODULE_CATALOG,
  isCatalogKey,
  invalidateModuleAccessCache,
} from '@/lib/moduleCatalog';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await requireSuperAdmin(request);
  if (permErr) return permErr;
  const { id } = await params;
  const companyId = Number(id);

  const company = await prisma.company.findFirst({
    where: { id: companyId, deletedAt: null },
    select: { id: true },
  });
  if (!company) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const rows = await prisma.companyModule.findMany({
    where: { companyId },
    select: { moduleKey: true, enabled: true },
  });
  const saved = new Map(rows.map((r) => [r.moduleKey, r.enabled]));

  return NextResponse.json({
    companyId,
    modules: MODULE_CATALOG.map((m) => ({
      key: m.key,
      label: m.label,
      description: m.description,
      enabled: saved.get(m.key) ?? true,
    })),
  });
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await requireSuperAdmin(request);
  if (permErr) return permErr;
  const { id } = await params;
  const companyId = Number(id);

  const company = await prisma.company.findFirst({
    where: { id: companyId, deletedAt: null },
    select: { id: true },
  });
  if (!company) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const body = await request.json().catch(() => null);
  const modules = (body as { modules?: unknown } | null)?.modules;
  if (!Array.isArray(modules)) {
    return NextResponse.json(
      { error: 'Expected { modules: [{ key, enabled }] }' },
      { status: 400 }
    );
  }

  // Validate every key against the catalog before writing anything — an
  // unknown key is rejected outright so a typo can't silently store junk.
  const items: { key: string; enabled: boolean }[] = [];
  for (const raw of modules) {
    const item = raw as { key?: unknown; enabled?: unknown };
    if (typeof item?.key !== 'string' || !isCatalogKey(item.key) || typeof item?.enabled !== 'boolean') {
      return NextResponse.json(
        { error: `Invalid module entry: ${JSON.stringify(raw)}` },
        { status: 400 }
      );
    }
    items.push({ key: item.key, enabled: item.enabled });
  }

  await prisma.$transaction(
    items.map((item) =>
      prisma.companyModule.upsert({
        where: { companyId_moduleKey: { companyId, moduleKey: item.key } },
        create: { companyId, moduleKey: item.key, enabled: item.enabled },
        update: { enabled: item.enabled },
      })
    )
  );
  invalidateModuleAccessCache(companyId);

  const enabledCount = items.filter((i) => i.enabled).length;
  return NextResponse.json({ ok: true, enabled: enabledCount, disabled: items.length - enabledCount });
}
