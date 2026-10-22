/**
 * GET /api/recruitment/candidates/:candidateId/documents/:docId/file — the stored file.
 * Behind the same login + recruitment-module gate as the rest of /api/recruitment;
 * the file itself lives outside public/ (uploads/recruitment/<candidateId>/).
 * `?inline=1` shows it in the browser instead of downloading.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readStoredFile } from '@/lib/file-storage';

export async function GET(request: NextRequest, { params }: { params: Promise<{ candidateId: string; docId: string }> }) {
  const { candidateId, docId } = await params;
  const doc = await prisma.candidateDocument.findFirst({
    where: { id: parseInt(docId), candidateId: parseInt(candidateId) },
    select: { storagePath: true, fileName: true, mimeType: true },
  });
  if (!doc?.storagePath) return NextResponse.json({ error: 'No stored file for this document' }, { status: 404 });

  // The path was written by us under recruitment/<candidateId>/ — refuse anything else.
  if (!doc.storagePath.startsWith(`recruitment/${candidateId}/`)) {
    return NextResponse.json({ error: 'File not found' }, { status: 404 });
  }

  let bytes: Buffer;
  try {
    bytes = await readStoredFile(doc.storagePath);
  } catch {
    return NextResponse.json({ error: 'The file is missing on this server — ask for a re-upload.' }, { status: 404 });
  }

  const name = (doc.fileName ?? 'document').replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const inline = new URL(request.url).searchParams.get('inline') === '1';
  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      'Content-Type': doc.mimeType ?? 'application/octet-stream',
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${name}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
