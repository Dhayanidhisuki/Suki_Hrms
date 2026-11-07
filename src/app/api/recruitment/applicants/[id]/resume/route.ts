/**
 * GET    /api/recruitment/applicants/[id]/resume — streams the stored resume
 *        file back (view inline, or ?download=1 to force a Save As).
 * POST   /api/recruitment/applicants/[id]/resume — multipart upload (`file`
 *        field), stores it under uploads/applicants/<id>/ via
 *        file-storage.ts and saves the relative path + original filename on
 *        RecruitmentApplicant.resumePath/resumeFileName.
 * DELETE /api/recruitment/applicants/[id]/resume — clears resumePath/
 *        resumeFileName. The stored file itself is left on disk, matching
 *        the same soft-delete philosophy as the employee photo route.
 *
 * Gated by checkMasterPermission (same as the other applicant routes) rather
 * than the shared /api/uploads/[...path] route's checkEmployeePermission —
 * an applicant isn't an employee yet, and a recruiter checking resumes may
 * not hold employee.view.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { saveUploadedFile, readStoredFile } from '@/lib/file-storage';
import { safeErrorMessage } from '@/lib/safeError';

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB
const RESUME_EXTENSIONS = new Set(['.pdf', '.doc', '.docx']);
const CONTENT_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const id = Number((await params).id);
  const applicant = await prisma.recruitmentApplicant.findFirst({
    where: { id, companyId: scope.companyId },
    select: { resumePath: true, resumeFileName: true },
  });
  if (!applicant?.resumePath) return NextResponse.json({ error: 'No resume on file' }, { status: 404 });

  const ext = `.${applicant.resumePath.split('.').pop()?.toLowerCase() ?? ''}`;
  const contentType = CONTENT_TYPES[ext] ?? 'application/octet-stream';
  const download = request.nextUrl.searchParams.get('download') === '1';

  try {
    const buffer = await readStoredFile(applicant.resumePath);
    const filename = applicant.resumeFileName ?? `resume${ext}`;
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${filename.replace(/"/g, '')}"`,
      },
    });
  } catch {
    return NextResponse.json({ error: 'File not found' }, { status: 404 });
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const id = Number((await params).id);
  const applicant = await prisma.recruitmentApplicant.findFirst({ where: { id, companyId: scope.companyId }, select: { id: true } });
  if (!applicant) return NextResponse.json({ error: 'Applicant not found' }, { status: 404 });

  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!file || !(file instanceof File)) {
    return NextResponse.json({ error: 'No file uploaded (expected multipart field "file")' }, { status: 400 });
  }
  if (file.size === 0) {
    return NextResponse.json({ error: 'Uploaded file is empty' }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: 'File too large — maximum 10 MB' }, { status: 400 });
  }
  const ext = `.${file.name.split('.').pop()?.toLowerCase() ?? ''}`;
  if (!RESUME_EXTENSIONS.has(ext)) {
    return NextResponse.json({ error: 'Only PDF, DOC or DOCX files are allowed' }, { status: 400 });
  }

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const relativePath = await saveUploadedFile(buffer, `applicants/${id}`, file.name);
    await prisma.recruitmentApplicant.update({
      where: { id },
      data: { resumePath: relativePath, resumeFileName: file.name },
    });
    return NextResponse.json({ resumePath: relativePath, resumeFileName: file.name });
  } catch (err) {
    return NextResponse.json({ error: safeErrorMessage(err, 'Upload failed') }, { status: 400 });
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const id = Number((await params).id);
  const applicant = await prisma.recruitmentApplicant.findFirst({ where: { id, companyId: scope.companyId }, select: { id: true } });
  if (!applicant) return NextResponse.json({ error: 'Applicant not found' }, { status: 404 });

  await prisma.recruitmentApplicant.update({ where: { id }, data: { resumePath: null, resumeFileName: null } });
  return NextResponse.json({ resumePath: null, resumeFileName: null });
}
