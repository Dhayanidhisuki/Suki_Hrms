/**
 * GET  /api/performance/industry-library — industry presets, role packs and
 *      which packs this company has already imported.
 * POST /api/performance/industry-library { packKeys: string[] } — import the
 *      chosen role packs as KRAs, KPIs and Active goal templates (HR only).
 */

import { NextRequest, NextResponse } from 'next/server';
import { getCompanyId } from '@/lib/companyScope';
import { checkPerformanceHrPermission } from '@/lib/performance/access';
import { INDUSTRY_PRESETS, ROLE_PACKS } from '@/lib/performance/industryLibrary';
import { importRolePacks, libraryStatus } from '@/lib/performance/libraryImport';
import { customPacks } from '@/lib/performance/libraryPacks';
import { safeErrorMessage } from '@/lib/safeError';

export async function GET(request: NextRequest) {
  try {
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const permErr = await checkPerformanceHrPermission(request);
    if (permErr) return permErr;

    const own = await customPacks(scope.companyId);
    const status = await libraryStatus(scope.companyId, own.map((o) => o.pack));
    const byKey = new Map(status.map((s) => [s.key, s.imported]));
    return NextResponse.json({
      presets: Object.values(INDUSTRY_PRESETS),
      packs: [
        ...ROLE_PACKS.map((p) => ({ ...p, custom: false, imported: byKey.get(p.key) ?? null })),
        ...own.map((o) => ({ ...o.pack, custom: true, id: o.id, imported: byKey.get(o.pack.key) ?? null })),
      ],
    });
  } catch (err) {
    console.error('[industry-library] GET failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to load the industry library') }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const permErr = await checkPerformanceHrPermission(request);
    if (permErr) return permErr;

    const body = (await request.json().catch(() => ({}))) as { packKeys?: unknown };
    const valid = new Set(ROLE_PACKS.map((p) => p.key));
    const keys = Array.isArray(body.packKeys)
      ? body.packKeys.filter((k): k is string => typeof k === 'string' && (valid.has(k) || /^custom-\d+$/.test(k)))
      : [];
    if (keys.length === 0) return NextResponse.json({ error: 'Choose at least one role pack to import' }, { status: 400 });

    const userId = Number(request.headers.get('x-user-id')) || null;
    const summary = await importRolePacks(scope.companyId, userId, keys);
    return NextResponse.json(summary, { status: 201 });
  } catch (err) {
    console.error('[industry-library] POST failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to import role packs') }, { status: 500 });
  }
}
