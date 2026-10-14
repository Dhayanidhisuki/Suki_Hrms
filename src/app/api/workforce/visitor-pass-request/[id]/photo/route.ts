/**
 * GET /api/workforce/visitor-pass-request/[id]/photo — the gate photo of a
 * visitor who came to meet the signed-in employee. ESS logins hold no visitor
 * permission, so this serves the one file they are entitled to: a pass where
 * they are the person being met.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { readStoredFile } from '@/lib/file-storage';

const TYPES: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const employeeId = await resolveOwnEmployeeId(userId);
  if (!employeeId) return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });

  const { id } = await params;
  const pass = await prisma.visitorGatePass.findFirst({
    where: { id: Number(id), personToMeetId: employeeId, deletedAt: null },
    select: { photoUrl: true },
  });
  if (!pass?.photoUrl) return NextResponse.json({ error: 'No photo' }, { status: 404 });

  const relativePath = pass.photoUrl.replace(/^\/api\/uploads\//, '');
  const contentType = TYPES[`.${relativePath.split('.').pop()?.toLowerCase() ?? ''}`];
  if (!contentType) return NextResponse.json({ error: 'Unsupported file type' }, { status: 400 });
  try {
    const buffer = await readStoredFile(relativePath);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: { 'Content-Type': contentType, 'Cache-Control': 'private, max-age=300' },
    });
  } catch {
    return NextResponse.json({ error: 'File not found' }, { status: 404 });
  }
}
