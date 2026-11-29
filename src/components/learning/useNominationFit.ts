'use client';

/**
 * Nominate Employee → who actually needs the chosen session.
 *
 * For the session's classroom program it finds, per employee: an open
 * training need for that program / its skill / its competency, a Skill
 * Matrix gap on that skill or competency, an online course already under way
 * for the same skill, and whether they are already nominated for this
 * session. Read-only: existing GET endpoints, loaded once when the form opens.
 */

import { useEffect, useMemo, useState } from 'react';
import { humanizeStatus } from '@/hooks/useStatusTabs';

const OPEN_NEED = new Set(['DRAFT', 'SUBMITTED', 'PENDING', 'APPROVED', 'RETURNED', 'PLANNED']);
const LIVE_NOMINATION = new Set(['PENDING', 'APPROVED', 'NOMINATED', 'RETURNED']);

interface Program { id: number; name: string; skillId: number | null; competencyId: number | null }
interface Need { employeeId: number; trainingProgramId: number | null; skillId: number | null; competencyId: number | null; status: string }
interface MatrixRow { employeeId: number; itemType: 'SKILL' | 'COMPETENCY'; competencyId: number; currentLevelNumber: number; requiredLevelNumber: number; gap: number }
interface Assigned { employeeId: number; skillId: number; kind: 'ONLINE' | 'CLASSROOM'; title: string; progressPct: number | null }
interface Base { programs: Map<number, Program>; needs: Need[]; matrix: MatrixRow[]; online: Assigned[] }

export interface EmployeeFit {
  /** Has an open need or a gap for this session's training. */
  needsIt: boolean;
  /** "Need approved · Gap L1 → L2 · Online: CNC Machine Basics 40% · Already nominated (pending)". */
  hint: string;
}

const getJson = <T,>(url: string): Promise<T | null> =>
  fetch(url).then((r) => (r.ok ? (r.json() as Promise<T>) : null)).catch(() => null);

export function useNominationFit(open: boolean, programId: number | null, scheduleId: number | null) {
  const [base, setBase] = useState<Base | null>(null);
  const [inSession, setInSession] = useState<{ scheduleId: number; status: Map<number, string> } | null>(null);

  // Company-wide lookups: once, the first time the form opens.
  useEffect(() => {
    if (!open || base) return;
    let alive = true;
    void Promise.all([
      getJson<Program[]>('/api/training-programs?full=1'),
      getJson<{ data: Need[] }>('/api/training-needs?limit=1000'),
      getJson<{ data: MatrixRow[] }>('/api/skill-matrix?view=employee'),
      getJson<{ assigned: Assigned[] }>('/api/skill-gaps'),
    ]).then(([programs, needs, matrix, gaps]) => {
      if (!alive) return;
      setBase({
        programs: new Map((programs ?? []).map((p) => [p.id, p])),
        needs: (needs?.data ?? []).filter((n) => OPEN_NEED.has(n.status)),
        matrix: (matrix?.data ?? []).filter((r) => r.gap > 0),
        online: (gaps?.assigned ?? []).filter((a) => a.kind === 'ONLINE'),
      });
    });
    return () => { alive = false; };
  }, [open, base]);

  // Who is already nominated for the chosen session.
  useEffect(() => {
    if (!open || scheduleId == null) return;
    let alive = true;
    void getJson<{ data: { employeeId: number; status: string }[] }>(`/api/training-nominations?scheduleId=${scheduleId}&limit=500`).then((j) => {
      if (!alive) return;
      const live = (j?.data ?? []).filter((n) => LIVE_NOMINATION.has(n.status));
      setInSession({ scheduleId, status: new Map(live.map((n) => [n.employeeId, n.status])) });
    });
    return () => { alive = false; };
  }, [open, scheduleId]);

  const nominated = inSession?.scheduleId === scheduleId ? inSession.status : null;
  const fit = useMemo(() => {
    if (!base || programId == null) return null;
    const program = base.programs.get(programId) ?? null;
    const skillId = program?.skillId ?? null;
    const competencyId = program?.competencyId ?? null;
    const needs = base.needs.filter((n) =>
      n.trainingProgramId === programId || (skillId != null && n.skillId === skillId) || (competencyId != null && n.competencyId === competencyId));
    const gaps = base.matrix.filter((r) =>
      (r.itemType === 'SKILL' && skillId != null && r.competencyId === skillId) || (r.itemType === 'COMPETENCY' && competencyId != null && r.competencyId === competencyId));
    const online = skillId == null ? [] : base.online.filter((a) => a.skillId === skillId);

    const fitFor = (employeeId: number): EmployeeFit => {
      const parts: string[] = [];
      const need = needs.find((n) => n.employeeId === employeeId);
      const gap = gaps.find((r) => r.employeeId === employeeId);
      const course = online.find((a) => a.employeeId === employeeId);
      const already = nominated?.get(employeeId);
      if (need) parts.push(`Need ${humanizeStatus(need.status).toLowerCase()}`);
      if (gap) parts.push(`Gap L${gap.currentLevelNumber} → L${gap.requiredLevelNumber}`);
      if (course) parts.push(`Online: ${course.title} ${Math.round(course.progressPct ?? 0)}%`);
      if (already) parts.push(`Already nominated (${humanizeStatus(already).toLowerCase()})`);
      const needsIt = !!need || !!gap;
      if (!needsIt) parts.unshift('No training need or gap');
      return { needsIt, hint: parts.join(' · ') };
    };
    return { fitFor, programName: program?.name ?? null };
  }, [base, programId, nominated]);

  return { ready: !!base, fitFor: fit?.fitFor ?? null, programName: fit?.programName ?? null };
}
