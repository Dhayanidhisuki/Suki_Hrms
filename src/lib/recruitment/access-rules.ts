/**
 * Who can do what in Recruitment. Pure data so the API routes and the screens
 * read the same table (docs/RECRUITMENT_FLOW_2026-11-04.md §3).
 *
 *   admin        Company Admin, Super Admin
 *   hr           any other role that can edit employees or masters (HR Admin)
 *   viewer       holds the module but only with view rights (HR Viewer)
 *   interviewer  no HR rights — sees only their own assigned interviews
 *
 * Company Admin and HR Admin hold identical permission rows, so Admin is told
 * apart by role code rather than by a permission.
 */

export type RecruitmentRole = 'admin' | 'hr' | 'viewer' | 'interviewer';

export interface RecruitmentCan {
  /** Add, edit and bulk upload applicants; follow-ups; calls; scheduling; documents; selection; offer; joining. */
  work: boolean;
  /** Soft-delete an applicant. */
  deleteApplicant: boolean;
  /** Reopen a rejected / withdrawn / cancelled candidate, or set a stage by hand. */
  overrideStage: boolean;
  /** What this role does takes effect at once, and it can decide anyone's pending approval, at every level. */
  skipApprovals: boolean;
}

export const CAN: Record<RecruitmentRole, RecruitmentCan> = {
  admin: { work: true, deleteApplicant: true, overrideStage: true, skipApprovals: true },
  hr: { work: true, deleteApplicant: false, overrideStage: false, skipApprovals: false },
  viewer: { work: false, deleteApplicant: false, overrideStage: false, skipApprovals: false },
  interviewer: { work: false, deleteApplicant: false, overrideStage: false, skipApprovals: false },
};

export const ROLE_LABEL: Record<RecruitmentRole, string> = {
  admin: 'Admin',
  hr: 'HR',
  viewer: 'View only',
  interviewer: 'Interviewer',
};

export function resolveRecruitmentRole(input: {
  isSuperAdmin: boolean;
  roleCode: string | null;
  canEdit: boolean;
  interviewerOnly: boolean;
}): RecruitmentRole {
  if (input.isSuperAdmin || input.roleCode === 'company-admin') return 'admin';
  if (input.interviewerOnly) return 'interviewer';
  return input.canEdit ? 'hr' : 'viewer';
}
