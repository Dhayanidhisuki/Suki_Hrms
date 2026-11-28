/**
 * GET /api/uploads/<...path> — serves a file previously saved via
 * saveUploadedFile() (src/lib/file-storage.ts), e.g.
 * /api/uploads/employees/12/<uuid>.jpg. Files live outside `public/` so
 * this route is the only way to reach them — permission-gated by
 * checkEmployeePermission (see the /api/uploads rule in rbac-employee.ts:
 * requires employee.view).
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkEmployeePermission } from '@/lib/rbac-employee';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { readStoredFile } from '@/lib/file-storage';
import { getChatActor, loadAccessibleGroup } from '@/lib/chat';
import { prisma } from '@/lib/prisma';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { canModifyEmployee, getPmsAccess } from '@/lib/pmsIncentive';
import { learningAuth, isLearningHrSide, callerEmployeeId } from '@/lib/learning/shared';
import { streamCourseFile } from '@/lib/learning/courseMedia';

/**
 * Petrol claim bills (uploads/petrol/<claimId>/…): HR (employee.view) or the
 * employee who raised that claim — plain employees upload these from ESS and
 * must be able to open their own.
 */
async function checkPetrolAttachment(request: NextRequest, claimId: number) {
  const hr = await checkEmployeePermission(request);
  if (!hr) return null;
  const userId = Number(request.headers.get('x-user-id'));
  const ownEmployeeId = userId ? await resolveOwnEmployeeId(userId) : null;
  if (!ownEmployeeId || !Number.isFinite(claimId)) return NextResponse.json({ error: 'File not found' }, { status: 404 });
  const own = await prisma.petrolClaim.findFirst({ where: { id: claimId, employeeId: ownEmployeeId }, select: { id: true } });
  return own ? null : NextResponse.json({ error: 'File not found' }, { status: 404 });
}

/**
 * Chat attachments (uploads/chat/<groupId>/…): any member of that chat may
 * open them, nobody else — plain employees chat too, so no employee.view here.
 */
/** PMS supporting documents: HR (canViewAll) or the employee's own reporting manager, same company. */
async function checkPmsAttachment(request: NextRequest, recordId: number) {
  const access = await getPmsAccess(request);
  if (access instanceof NextResponse) return access;
  const record = Number.isFinite(recordId)
    ? await prisma.pmsIncentive.findFirst({ where: { id: recordId, employee: { companyId: access.companyId } }, select: { employeeId: true } })
    : null;
  if (!record) return NextResponse.json({ error: 'File not found' }, { status: 404 });
  if (access.canViewAll || (await canModifyEmployee(access.ownEmployeeId, record.employeeId))) return null;
  return NextResponse.json({ error: 'File not found' }, { status: 404 });
}

async function checkChatAttachment(request: NextRequest, groupId: number) {
  const r = await getChatActor(request);
  if ('error' in r) return r.error;
  const hit = await loadAccessibleGroup(r.actor, groupId);
  return hit ? null : NextResponse.json({ error: 'File not found' }, { status: 404 });
}

/**
 * Online course lesson files (uploads/courses/<companyId>/<courseId>/…): HR / admin
 * of that company, or an employee enrolled in that course. Streamed with Range
 * support so a 500 MB video seeks without loading whole (src/lib/learning/courseMedia.ts).
 */
async function serveCourseFile(request: NextRequest, segments: string[]) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const notFound = NextResponse.json({ error: 'File not found' }, { status: 404 });
  const companyId = Number(segments[1]);
  const courseId = Number(segments[2]);
  if (companyId !== auth.companyId || !Number.isInteger(courseId)) return notFound;
  if (!(await isLearningHrSide(request))) {
    const me = await callerEmployeeId(auth.companyId, auth.actor);
    const enrolled = me
      ? await prisma.courseEnrollment.findFirst({ where: { companyId, courseId, employeeId: me, status: { not: 'CANCELLED' } }, select: { id: true } })
      : null;
    if (!enrolled) return notFound;
  }
  return (await streamCourseFile(segments.join('/'), request.headers.get('range'))) ?? notFound;
}

const CONTENT_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  // PMS supporting documents may be spreadsheets — always downloaded, never shown inline.
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.csv': 'text/csv; charset=utf-8',
};
const DOWNLOAD_ONLY = new Set(['.xls', '.xlsx', '.csv', '.doc', '.docx']);

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path: segments } = await params;
  const relativePath = segments.join('/');
  if (segments[0] === 'courses') return serveCourseFile(request, segments);

  // Gate photos (uploads/visitors/<passId>/…) belong to the visitor module:
  // gate staff need to see them without holding employee.view, which guards
  // every other upload here.
  const permErr = relativePath.startsWith('visitors/')
    ? await checkVisitorPermission(request, 'view')
    : relativePath.startsWith('chat/')
      ? await checkChatAttachment(request, Number(segments[1]))
      : relativePath.startsWith('petrol/')
        ? await checkPetrolAttachment(request, Number(segments[1]))
        : relativePath.startsWith('pms/')
          ? await checkPmsAttachment(request, Number(segments[1]))
          : await checkEmployeePermission(request);
  if (permErr) return permErr;
  const ext = `.${relativePath.split('.').pop()?.toLowerCase() ?? ''}`;
  const contentType = CONTENT_TYPES[ext];
  if (!contentType) {
    return NextResponse.json({ error: 'Unsupported file type' }, { status: 400 });
  }

  try {
    const buffer = await readStoredFile(relativePath);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'X-Content-Type-Options': 'nosniff',
        ...(DOWNLOAD_ONLY.has(ext) ? { 'Content-Disposition': 'attachment' } : {}),
        // Uploaded files are content-addressed by a random uuid filename —
        // once fetched under a given URL, that content never changes, so a
        // long-lived immutable cache is safe (a new upload gets a new URL).
        'Cache-Control': 'private, max-age=31536000, immutable',
      },
    });
  } catch {
    return NextResponse.json({ error: 'File not found' }, { status: 404 });
  }
}
