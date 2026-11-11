/**
 * GET /api/admin/document-templates/[id]/fields — what was read from one
 *     template upload: its fields (placeholders / marked text / logo) and
 *     every text line and image on the page, for marking more fields.
 * PUT /api/admin/document-templates/[id]/fields — save the field list
 *     ({ fields }), or { reset: true } to read the PDF again from scratch.
 *
 * Company-scoped; the field list is re-validated server-side.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { readStoredFile } from '@/lib/file-storage';
import { scanTemplate } from '@/lib/document-placeholders';
import { parseTemplateFields } from '@/lib/document-placeholder-sources';
import { detectTemplateFields, templateFieldsOf } from '@/lib/letters/letter-template-fill';

const MAX_FIELDS = 80;

async function findOwned(request: NextRequest, idParam: Promise<{ id: string }>) {
  const scope = getCompanyId(request);
  if ('error' in scope) return { error: scope.error };
  const id = Number((await idParam).id);
  if (!Number.isInteger(id)) return { error: NextResponse.json({ error: 'Invalid id' }, { status: 400 }) };
  const row = await prisma.documentTemplateFile.findFirst({
    where: { id, companyId: scope.companyId },
    select: { id: true, docType: true, filePath: true, fieldsJson: true },
  });
  if (!row) return { error: NextResponse.json({ error: 'Template not found' }, { status: 404 }) };
  return { row };
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'masters.org.view');
  if (permErr) return permErr;
  const found = await findOwned(request, params);
  if ('error' in found) return found.error;

  let scan;
  try {
    scan = await scanTemplate(new Uint8Array(await readStoredFile(found.row.filePath)));
  } catch {
    return NextResponse.json({ error: 'The uploaded PDF could not be read' }, { status: 422 });
  }
  const fields = await templateFieldsOf(found.row);
  return NextResponse.json({
    docType: found.row.docType,
    fields: fields.fields,
    pages: scan.pages,
    lines: scan.lines.map((l) => ({
      id: l.id,
      page: l.page,
      text: l.text,
      x: l.glyphs[0]?.x ?? 0,
      y: l.y,
      w: (l.glyphs[l.glyphs.length - 1]?.end ?? 0) - (l.glyphs[0]?.x ?? 0),
      size: l.size,
    })),
    images: scan.images,
  });
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'masters.org.edit');
  if (permErr) return permErr;
  const found = await findOwned(request, params);
  if ('error' in found) return found.error;
  const body = await request.json().catch(() => null);

  if (body?.reset === true) {
    const fresh = await detectTemplateFields(new Uint8Array(await readStoredFile(found.row.filePath)), found.row.docType);
    await prisma.documentTemplateFile.update({ where: { id: found.row.id }, data: { fieldsJson: JSON.stringify(fresh) } });
    return NextResponse.json({ fields: fresh.fields });
  }

  const parsed = parseTemplateFields(JSON.stringify({ v: 1, fields: Array.isArray(body?.fields) ? body.fields : null }));
  if (!parsed) return NextResponse.json({ error: 'JSON body with "fields" required' }, { status: 400 });
  if (parsed.fields.length > MAX_FIELDS) return NextResponse.json({ error: `At most ${MAX_FIELDS} fields` }, { status: 400 });
  const keys = new Set<string>();
  for (const f of parsed.fields) {
    if (!/^[a-z0-9_]{1,60}$/.test(f.key) || keys.has(f.key)) {
      return NextResponse.json({ error: `Field "${f.label}" needs a unique key` }, { status: 400 });
    }
    keys.add(f.key);
    if ((f.match?.length ?? 0) > 300 || f.label.length > 100 || (f.fixed?.length ?? 0) > 500) {
      return NextResponse.json({ error: `Field "${f.label}" is too long` }, { status: 400 });
    }
  }
  await prisma.documentTemplateFile.update({ where: { id: found.row.id }, data: { fieldsJson: JSON.stringify(parsed) } });
  return NextResponse.json({ fields: parsed.fields });
}
