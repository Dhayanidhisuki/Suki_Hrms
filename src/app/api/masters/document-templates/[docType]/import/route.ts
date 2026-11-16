/**
 * POST /api/masters/document-templates/:docType/import — read an uploaded
 * Word (.docx) or PDF letter (multipart "file") into editable sections and
 * report what was found: sections, placeholders matched to HRMS data, a
 * salary table, letterhead lines left out. Nothing is saved — the editor
 * opens the result as a draft for the admin to review.
 *
 * Permission: masters.definition.edit.
 */

import { NextRequest, NextResponse } from 'next/server';
import { importDocument } from '@/lib/doc-templates/import';
import { isLetterDocType } from '@/lib/doc-templates/content';
import { scopedDocType } from '@/lib/doc-templates/route-scope';

type Ctx = { params: Promise<{ docType: string }> };

export async function POST(request: NextRequest, { params }: Ctx) {
  const s = await scopedDocType(request, params);
  if ('error' in s) return s.error;
  if (!isLetterDocType(s.docType)) {
    return NextResponse.json({ error: 'Forms keep the system layout — upload your designed PDF under "Your own designed PDF" instead' }, { status: 400 });
  }
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose a Word (.docx) or PDF file' }, { status: 400 });
  const res = await importDocument(s.docType, file.name, new Uint8Array(await file.arrayBuffer()));
  if ('error' in res) return NextResponse.json({ error: res.error }, { status: 400 });
  return NextResponse.json({ ...res, fileName: file.name });
}
