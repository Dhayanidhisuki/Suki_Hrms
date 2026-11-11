/**
 * Face enrollment for the punch photo check (src/lib/faceMatch.ts).
 *
 * The employee takes five face photos (straight, turned left, turned right,
 * chin up, chin down) from ESS, once. Each photo must show exactly one live
 * face, big enough. The set is in use at once; HR then confirms it shows the
 * right person (Workforce › Face Enrollment › To check) or rejects it, which
 * deletes it and lets the employee take it again.
 *
 * After that the employee cannot replace their photos on their own. They ask
 * for an update; HR/admin allows it once (open UPDATE_ALLOW_DAYS days, closed
 * as soon as the new photos are saved). HR can also capture photos in person,
 * which are checked already.
 *
 * Only the set in use is kept for matching. When a set stops being in use
 * (replaced, rejected, removed) its photos and embeddings are deleted; the
 * FaceEnrollment row stays as the record. Withdrawing consent removes everything.
 */

import { prisma } from './prisma';
import { activeGallery, analyzeEnrollPhoto, checkStoredPunchPhoto, faceSimilarity, ENROLL_PROBLEM_TEXT } from './faceMatch';
import { galleryAgreement, selfUploadRule, setConsistency, ENROLL_POSES, UPDATE_ALLOW_DAYS, type EnrollPose } from './faceScoring';

/** Largest photo accepted (base64 data URL length) — a 640×480 JPEG is ~60–120 KB. */
export const MAX_PHOTO_CHARS = 1_500_000;

export function isPhotoDataUrl(v: unknown): v is string {
  return typeof v === 'string' && v.length <= MAX_PHOTO_CHARS && /^data:image\/(jpeg|png);base64,/.test(v);
}

export interface FaceState {
  consented: boolean;
  consentAt: string | null;
  /** none: no photos in use · active: photos in use */
  status: 'none' | 'active';
  active: { id: number; since: string; poses: number; learned: number; origin: string; hrChecked: boolean } | null;
  /** first: may set up · allowed: HR allowed one update · locked: must ask HR */
  canUpload: 'first' | 'allowed' | 'locked';
  allowedUntil: string | null;
  request: { at: string; note: string | null } | null;
  /** HR rejected the last set and nothing is in use — what to fix. */
  lastRejection: { at: string | null; note: string | null } | null;
}

export async function faceState(employeeId: number): Promise<FaceState> {
  const [emp, rows] = await Promise.all([
    prisma.employee.findUnique({
      where: { id: employeeId },
      select: { faceConsentAt: true, faceUpdateAllowedUntil: true, faceUpdateRequestedAt: true, faceUpdateRequestNote: true },
    }),
    prisma.faceEnrollment.findMany({
      where: { employeeId, status: { in: ['approved', 'rejected'] } },
      orderBy: { submittedAt: 'desc' },
      take: 5,
      select: { id: true, status: true, origin: true, submittedAt: true, reviewedAt: true, reviewNote: true, hrCheckedAt: true, samples: { select: { pose: true } } },
    }),
  ]);
  const approved = rows.find((r) => r.status === 'approved') ?? null;
  const latest = rows[0] ?? null;
  const rule = selfUploadRule({ hasActive: !!approved, allowedUntil: emp?.faceUpdateAllowedUntil ?? null, now: new Date() });
  return {
    consented: !!emp?.faceConsentAt,
    consentAt: emp?.faceConsentAt?.toISOString() ?? null,
    status: approved ? 'active' : 'none',
    active: approved ? {
      id: approved.id,
      since: approved.submittedAt.toISOString(),
      poses: approved.samples.filter((s) => s.pose !== 'auto').length,
      learned: approved.samples.filter((s) => s.pose === 'auto').length,
      origin: approved.origin,
      hrChecked: !!approved.hrCheckedAt,
    } : null,
    canUpload: rule,
    allowedUntil: rule === 'allowed' ? emp!.faceUpdateAllowedUntil!.toISOString() : null,
    request: approved && emp?.faceUpdateRequestedAt ? { at: emp.faceUpdateRequestedAt.toISOString(), note: emp.faceUpdateRequestNote } : null,
    lastRejection: !approved && latest?.status === 'rejected' ? { at: latest.reviewedAt?.toISOString() ?? null, note: latest.reviewNote } : null,
  };
}

export type SubmitResult =
  | { ok: true; enrollmentId: number }
  | { ok: false; status: number; error: string; problems?: Partial<Record<EnrollPose, string>> };

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/** Every other set of the employee stops being in use or under review; their photos are deleted. */
async function retireOthers(tx: Tx, employeeId: number, keepId: number) {
  const old = await tx.faceEnrollment.findMany({ where: { employeeId, status: { in: ['approved', 'pending'] }, id: { not: keepId } }, select: { id: true, status: true } });
  if (!old.length) return;
  await tx.employeeFaceSample.deleteMany({ where: { enrollmentId: { in: old.map((o) => o.id) } } });
  const replaced = old.filter((o) => o.status === 'approved').map((o) => o.id);
  const withdrawn = old.filter((o) => o.status === 'pending').map((o) => o.id);
  if (replaced.length) await tx.faceEnrollment.updateMany({ where: { id: { in: replaced } }, data: { status: 'replaced' } });
  if (withdrawn.length) await tx.faceEnrollment.updateMany({ where: { id: { in: withdrawn } }, data: { status: 'withdrawn' } });
}

/**
 * Validate the five photos and put them in use. origin 'self' (ESS) is
 * allowed only for a first set or while HR has allowed an update; origin
 * 'hr' (captured in person) always, and counts as checked.
 */
export async function submitEnrollment(input: {
  companyId: number;
  employeeId: number;
  origin: 'self' | 'hr';
  userId: number | null;
  photos: { pose: string; photo: unknown }[];
}): Promise<SubmitResult> {
  if (input.origin === 'self') {
    const emp = await prisma.employee.findUnique({ where: { id: input.employeeId }, select: { faceUpdateAllowedUntil: true } });
    const hasActive = (await prisma.faceEnrollment.count({ where: { employeeId: input.employeeId, status: 'approved' } })) > 0;
    if (selfUploadRule({ hasActive, allowedUntil: emp?.faceUpdateAllowedUntil ?? null, now: new Date() }) === 'locked') {
      return { ok: false, status: 409, error: 'Your face photos are already in use. Ask HR to allow an update.' };
    }
  }

  const byPose = new Map<string, unknown>();
  for (const p of input.photos) if (typeof p?.pose === 'string') byPose.set(p.pose, p.photo);
  if (byPose.size !== ENROLL_POSES.length || !ENROLL_POSES.every((pose) => isPhotoDataUrl(byPose.get(pose)))) {
    return { ok: false, status: 400, error: `Send one photo for each of: ${ENROLL_POSES.join(', ')}.` };
  }

  const analysed: { pose: EnrollPose; embedding: number[]; thumbnail: string }[] = [];
  const problems: Partial<Record<EnrollPose, string>> = {};
  for (const pose of ENROLL_POSES) {
    const r = await analyzeEnrollPhoto(byPose.get(pose) as string);
    if (r.ok) analysed.push({ pose, embedding: r.embedding, thumbnail: r.thumbnail });
    else problems[pose] = ENROLL_PROBLEM_TEXT[r.problem];
  }
  if (Object.keys(problems).length) return { ok: false, status: 422, error: 'Some photos need to be taken again.', problems };

  // Scores for HR's check: are the five the same person, and (for an update) the same as before?
  const sim = await faceSimilarity();
  const faces = analysed.map((a) => a.embedding);
  const consistency = setConsistency(faces, sim);
  const gallery = await activeGallery(input.employeeId);
  const galleryScore = gallery ? galleryAgreement(faces, gallery.refs, sim) : null;
  const now = new Date();
  const byHr = input.origin === 'hr';

  const enrollmentId = await prisma.$transaction(async (tx) => {
    const created = await tx.faceEnrollment.create({
      data: {
        companyId: input.companyId,
        employeeId: input.employeeId,
        origin: input.origin,
        status: 'approved',
        consistency,
        galleryScore,
        autoApproved: !byHr,
        submittedById: input.userId,
        reviewedById: byHr ? input.userId : null,
        reviewedAt: now,
        hrCheckedAt: byHr ? now : null,
        hrCheckedById: byHr ? input.userId : null,
      },
      select: { id: true },
    });
    for (const a of analysed) {
      await tx.employeeFaceSample.create({
        data: { employeeId: input.employeeId, enrollmentId: created.id, pose: a.pose, embedding: JSON.stringify(a.embedding), photo: a.thumbnail },
      });
    }
    await retireOthers(tx, input.employeeId, created.id);
    // The update HR allowed is used up; any open request is answered.
    await tx.employee.update({
      where: { id: input.employeeId },
      data: { faceUpdateAllowedUntil: null, faceUpdateAllowedById: null, faceUpdateRequestedAt: null, faceUpdateRequestNote: null },
    });
    return created.id;
  });

  return { ok: true, enrollmentId };
}

type HrResult = { ok: true; employeeId: number } | { ok: false; status: number; error: string };

/** HR confirms a set in use shows the right person. */
export async function confirmEnrollment(input: { id: number; companyId: number; userId: number | null }): Promise<HrResult> {
  const row = await prisma.faceEnrollment.findFirst({ where: { id: input.id, companyId: input.companyId }, select: { id: true, status: true, employeeId: true, hrCheckedAt: true } });
  if (!row) return { ok: false, status: 404, error: 'Face photos not found' };
  if (row.status !== 'approved') return { ok: false, status: 409, error: 'These face photos are no longer in use.' };
  if (!row.hrCheckedAt) await prisma.faceEnrollment.update({ where: { id: row.id }, data: { hrCheckedAt: new Date(), hrCheckedById: input.userId } });
  return { ok: true, employeeId: row.employeeId };
}

/** HR rejects a set (wrong person, poor photos): it is deleted and the employee can take photos again. */
export async function rejectEnrollment(input: { id: number; companyId: number; userId: number | null; note: string }): Promise<HrResult> {
  const row = await prisma.faceEnrollment.findFirst({ where: { id: input.id, companyId: input.companyId }, select: { id: true, status: true, employeeId: true } });
  if (!row) return { ok: false, status: 404, error: 'Face photos not found' };
  if (row.status !== 'approved' && row.status !== 'pending') return { ok: false, status: 409, error: 'These face photos are no longer in use.' };
  await prisma.$transaction(async (tx) => {
    await tx.employeeFaceSample.deleteMany({ where: { enrollmentId: row.id } });
    await tx.faceEnrollment.update({
      where: { id: row.id },
      data: { status: 'rejected', reviewedById: input.userId, reviewedAt: new Date(), reviewNote: input.note, hrCheckedAt: new Date(), hrCheckedById: input.userId },
    });
  });
  return { ok: true, employeeId: row.employeeId };
}

/** The employee asks HR to let them replace their photos. */
export async function requestUpdate(employeeId: number, note: string | null): Promise<void> {
  await prisma.employee.update({ where: { id: employeeId }, data: { faceUpdateRequestedAt: new Date(), faceUpdateRequestNote: note } });
}

/**
 * HR/admin allows one update (open UPDATE_ALLOW_DAYS days, closed as soon as
 * new photos are saved), or declines the request / cancels an allowance.
 */
export async function setUpdateAllowed(employeeId: number, allow: boolean, userId: number | null): Promise<Date | null> {
  const until = allow ? new Date(Date.now() + UPDATE_ALLOW_DAYS * 86_400_000) : null;
  await prisma.employee.update({
    where: { id: employeeId },
    data: { faceUpdateAllowedUntil: until, faceUpdateAllowedById: allow ? userId : null, faceUpdateRequestedAt: null, faceUpdateRequestNote: null },
  });
  return until;
}

/** Delete every face photo of an employee. The rows stay as the record; the employee can set up again. */
export async function removeFaceData(employeeId: number, userId: number | null, note: string | null): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.faceEnrollment.findMany({ where: { employeeId, status: { in: ['approved', 'pending'] } }, select: { id: true } });
    await tx.employeeFaceSample.deleteMany({ where: { employeeId } });
    if (rows.length) {
      await tx.faceEnrollment.updateMany({
        where: { id: { in: rows.map((r) => r.id) } },
        data: { status: 'removed', reviewedById: userId, reviewedAt: new Date(), reviewNote: note },
      });
    }
    await tx.employee.update({
      where: { id: employeeId },
      data: { faceUpdateAllowedUntil: null, faceUpdateAllowedById: null, faceUpdateRequestedAt: null, faceUpdateRequestNote: null },
    });
    return rows.length;
  });
}

/**
 * Re-run the photo check on the employee's in-app punches of the last few
 * days, so warnings raised against the old profile photo clear once face
 * photos are in use. Nothing is learned from these older punches.
 */
export async function recheckRecentPunches(employeeId: number, days = 7): Promise<void> {
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await prisma.attendanceSourceDay.findMany({
    where: { employeeId, source: 'hrms', date: { gte: since } },
    select: { date: true, inPhotoCheck: true, outPhotoCheck: true },
  });
  for (const r of rows) {
    if (r.inPhotoCheck) await checkStoredPunchPhoto(employeeId, r.date, 'in', { learn: false }).catch(() => {});
    if (r.outPhotoCheck) await checkStoredPunchPhoto(employeeId, r.date, 'out', { learn: false }).catch(() => {});
  }
}
