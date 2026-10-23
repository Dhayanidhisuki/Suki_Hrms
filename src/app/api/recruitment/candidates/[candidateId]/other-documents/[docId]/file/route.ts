/**
 * GET /api/recruitment/candidates/:candidateId/other-documents/:docId/file — the stored file.
 * Same gate as the rest of /api/recruitment; the file lives outside public/
 * (uploads/recruitment/<candidateId>/other/). `?inline=1` shows it in the
 * browser instead of downloading.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readStoredFile } from '@/lib/file-storage';
import { mimeForFileName } from '@/lib/recruitment/file-types';

export async function GET(request: NextRequest, { params }: { params: Promise<{ candidateId: string; docId: string }> }) {
  const { candidateId, docId } = await params;
  const doc = await prisma.candidateOtherDocument.findFirst({
    where: { id: parseInt(docId), candidateId: parseInt(candidateId) },
    select: { filePath: true, fileName: true },
  });
  if (!doc?.filePath) return NextResponse.json({ error: 'No stored file for this document' }, { status: 404 });

  // Only files this module stored for this candidate — older rows hold a hand-typed path.
  if (!doc.filePath.startsWith(`recruitment/${candidateId}/`)) {
    return NextResponse.json({ error: 'No stored file for this document — upload it again.' }, { status: 404 });
  }

  let bytes: Buffer;
  try {
    bytes = await readStoredFile(doc.filePath);
  } catch {
    return NextResponse.json({ error: 'The file is missing on this server — upload it again.' }, { status: 404 });
  }

  const name = (doc.fileName ?? 'document').replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const inline = new URL(request.url).searchParams.get('inline') === '1';
  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      'Content-Type': mimeForFileName(doc.fileName ?? doc.filePath),
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${name}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
