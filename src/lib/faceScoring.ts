/**
 * Pure scoring rules for the punch photo check and face enrollment — no
 * model, no database, so they can be unit-tested (faceScoring.test.ts).
 * The similarity function is passed in (faceMatch.ts uses the face model's).
 */

export type Similarity = (a: number[], b: number[]) => number;

/** The photos asked for when enrolling, in capture order. */
export const ENROLL_POSES = ['front', 'left', 'right', 'up', 'down'] as const;
export type EnrollPose = (typeof ENROLL_POSES)[number];

export const POSE_LABEL: Record<string, string> = {
  front: 'Straight',
  left: 'Turned left',
  right: 'Turned right',
  up: 'Chin up',
  down: 'Chin down',
  auto: 'Recent punch',
  profile: 'Profile photo',
};

/** What the employee is told for each pose. */
export const POSE_HINT: Record<EnrollPose, string> = {
  front: 'Look straight at the camera.',
  left: 'Turn your head a little to your left.',
  right: 'Turn your head a little to your right.',
  up: 'Lift your chin a little.',
  down: 'Lower your chin a little.',
};

export interface RefFace { pose: string; embedding: number[] }

const round2 = (v: number) => Math.round(v * 100) / 100;

/** The reference photo the face is closest to, and how close (0..1). Null when there are none. */
export function bestMatch(face: number[], refs: readonly RefFace[], sim: Similarity): { score: number; pose: string } | null {
  let best: { score: number; pose: string } | null = null;
  for (const r of refs) {
    const s = sim(face, r.embedding);
    if (!best || s > best.score) best = { score: s, pose: r.pose };
  }
  return best ? { score: round2(best.score), pose: best.pose } : null;
}

/**
 * Poses that decide WHO is in a punch selfie: the straight photo and learned
 * recent punches. Punch selfies are taken looking straight at the camera, and
 * side / up / down views resemble other people far more easily — on Suki
 * (11 Nov 2026) a different person scored 62% against the "turned left" photo
 * but only 48% against the straight one, while the account holder's own
 * punches scored 57–68% against the straight photo.
 */
export const IDENTITY_POSES: readonly string[] = ['front', 'auto'];

/** bestMatch against the identity poses only (all photos when a set has none of them). */
export function identityMatch(face: number[], refs: readonly RefFace[], sim: Similarity): { score: number; pose: string } | null {
  const identity = refs.filter((r) => IDENTITY_POSES.includes(r.pose));
  return bestMatch(face, identity.length ? identity : refs, sim);
}

/**
 * Are all photos of one set the same person? For each photo, its best match
 * with any other photo of the set; the lowest of those. A side view only has
 * to resemble one other photo (usually the straight one), not every photo.
 */
export function setConsistency(faces: readonly number[][], sim: Similarity): number | null {
  if (faces.length < 2) return null;
  let lowest = 1;
  faces.forEach((f, i) => {
    let best = 0;
    faces.forEach((g, j) => { if (i !== j) best = Math.max(best, sim(f, g)); });
    lowest = Math.min(lowest, best);
  });
  return round2(lowest);
}

/** Does a new set show the same person as the photos already in use? Lowest per-photo best match. */
export function galleryAgreement(faces: readonly number[][], gallery: readonly RefFace[], sim: Similarity): number | null {
  if (!faces.length || !gallery.length) return null;
  let lowest = 1;
  for (const f of faces) lowest = Math.min(lowest, bestMatch(f, gallery, sim)?.score ?? 0);
  return round2(lowest);
}

/** How long an update HR allowed stays open if the employee doesn't use it. */
export const UPDATE_ALLOW_DAYS = 7;

/**
 * May the employee send face photos themselves right now?
 *   first    — no photos in use: they set them up once (in use at once, HR checks after)
 *   allowed  — HR/admin allowed one update that hasn't expired
 *   locked   — photos in use and no update allowed: they must ask HR
 */
export function selfUploadRule(input: { hasActive: boolean; allowedUntil: Date | null; now: Date }): 'first' | 'allowed' | 'locked' {
  if (!input.hasActive) return 'first';
  return input.allowedUntil && input.allowedUntil > input.now ? 'allowed' : 'locked';
}

/**
 * Should a punch selfie join the active set? Only a very strong match against
 * enrolled photos (never the profile-photo fallback), and not a near-copy of
 * a photo already there.
 */
export function shouldLearn(input: { matchedPose: string | null; score: number | null; learnThreshold: number }): boolean {
  const { matchedPose, score, learnThreshold } = input;
  if (!matchedPose || matchedPose === 'profile' || score == null) return false;
  return score >= learnThreshold && score < 0.97;
}

/** Most recent-punch photos kept per active set; older ones are dropped. */
export const MAX_AUTO_SAMPLES = 10;

/**
 * Should a punch be refused because of its selfie? Returns what the employee
 * is told, or null to let the punch through.
 *
 * Refused: a different person (measured against ENROLLED face photos), no
 * face, more than one face, a photo of a photo / screen, and an employee with
 * nothing to compare with (no face photos set up and no usable profile photo):
 * face setup is required to punch with a selfie. Let through: a failure of the
 * face model itself, and a mismatch against only the profile photo — profile
 * photos are often old or ID-style, so that fallback stays a warning for HR
 * rather than locking the real employee out.
 */
export function punchRejection(input: { check: string; matched: string | null }): string | null {
  switch (input.check) {
    case 'mismatch':
      return input.matched === 'profile'
        ? null
        : 'Different person — this face does not match the face photos of this account. Only the account holder can punch.';
    case 'noface':
      return 'No face found in the photo. Face the camera in good light and try again.';
    case 'multiple':
      return 'More than one face in the photo. Only you should be in the picture — try again.';
    case 'spoof':
      return 'This looks like a photo of a photo or a screen. Punch with your own face in front of the camera.';
    case 'small':
      return 'Your face is too small in the photo to check. Move closer to the camera and try again.';
    case 'noprofile':
      return 'Set up your face photos before punching (ESS › Attendance Punch › Face Photos). There is nothing yet to check your face against.';
    default:
      return null;
  }
}
