/**
 * The signed-in login's Recruitment role, for showing the right actions. A login
 * the API refuses (no HR rights) is an interviewer. The server checks every action
 * again, so this only decides what is offered.
 */

'use client';

import { useEffect, useState } from 'react';
import { CAN, ROLE_LABEL, type RecruitmentCan, type RecruitmentRole } from '@/lib/recruitment/access-rules';

export interface RecruitmentAccess {
  role: RecruitmentRole;
  roleLabel: string;
  can: RecruitmentCan;
  employeeId: number | null;
  loaded: boolean;
}

const DEFAULT: RecruitmentAccess = { role: 'viewer', roleLabel: ROLE_LABEL.viewer, can: CAN.viewer, employeeId: null, loaded: false };

let cached: Promise<RecruitmentAccess> | null = null;

function fetchAccess(): Promise<RecruitmentAccess> {
  cached ??= fetch('/api/recruitment/my-access')
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => (j ? { ...j, loaded: true } : { ...DEFAULT, role: 'interviewer' as const, roleLabel: ROLE_LABEL.interviewer, loaded: true }))
    .catch(() => {
      cached = null;
      return { ...DEFAULT, loaded: true };
    });
  return cached;
}

export function useRecruitmentAccess(): RecruitmentAccess {
  const [access, setAccess] = useState<RecruitmentAccess>(DEFAULT);
  useEffect(() => {
    let alive = true;
    void fetchAccess().then((a) => { if (alive) setAccess(a); });
    return () => { alive = false; };
  }, []);
  return access;
}
