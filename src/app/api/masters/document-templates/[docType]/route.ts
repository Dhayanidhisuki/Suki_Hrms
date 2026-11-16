/**
 * GET    /api/masters/document-templates/:docType — the content the editor
 *        opens (draft, else published, else ready-made wording), versions,
 *        the uploaded PDF if any, and the masters a variant rule can name.
 * PUT    — save the editor's content as the draft { content, sourceFileName? }.
 *        Nothing prints differently until the draft is published.
 * DELETE — ?what=draft discards the draft; ?what=published stops using the
 *        published template (the uploaded PDF or built-in layout prints again).
 * POST   — { restoreVersion } copies an older version into the draft.
 *
 * Permission: masters.definition.view / .edit.
 */

import { NextRequest, NextResponse } from 'next/server';
import { discardDraft, restoreVersion, saveDraft, stopUsing, templateDetail, variantLookups } from '@/lib/doc-templates/admin';
import { scopedDocType } from '@/lib/doc-templates/route-scope';

type Ctx = { params: Promise<{ docType: string }> };

export async function GET(request: NextRequest, { params }: Ctx) {
  const s = await scopedDocType(request, params);
  if ('error' in s) return s.error;
  const [detail, lookups] = await Promise.all([templateDetail(s.companyId, s.docType), variantLookups(s.companyId)]);
  if (!detail) return NextResponse.json({ error: 'Unknown document type' }, { status: 404 });
  return NextResponse.json({ ...detail, lookups });
}

export async function PUT(request: NextRequest, { params }: Ctx) {
  const s = await scopedDocType(request, params);
  if ('error' in s) return s.error;
  const body = (await request.json().catch(() => null)) as { content?: unknown; sourceFileName?: unknown } | null;
  if (!body?.content) return NextResponse.json({ error: 'Nothing to save' }, { status: 400 });
  const sourceFileName = typeof body.sourceFileName === 'string' ? body.sourceFileName.slice(0, 200) : undefined;
  const res = await saveDraft(s.companyId, s.docType, body.content, s.userId, sourceFileName);
  if ('error' in res) return NextResponse.json({ error: res.error }, { status: 400 });
  return NextResponse.json(res);
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const s = await scopedDocType(request, params);
  if ('error' in s) return s.error;
  const what = request.nextUrl.searchParams.get('what');
  if (what === 'draft') await discardDraft(s.companyId, s.docType);
  else if (what === 'published') await stopUsing(s.companyId, s.docType);
  else return NextResponse.json({ error: 'Say what to remove: ?what=draft or ?what=published' }, { status: 400 });
  return NextResponse.json({ ok: true });
}

export async function POST(request: NextRequest, { params }: Ctx) {
  const s = await scopedDocType(request, params);
  if ('error' in s) return s.error;
  const body = (await request.json().catch(() => null)) as { restoreVersion?: unknown } | null;
  const versionNo = Number(body?.restoreVersion);
  if (!Number.isInteger(versionNo) || versionNo < 1) return NextResponse.json({ error: 'Choose a version to restore' }, { status: 400 });
  const res = await restoreVersion(s.companyId, s.docType, versionNo, s.userId);
  if ('error' in res) return NextResponse.json({ error: res.error }, { status: 400 });
  return NextResponse.json(res);
}
