/**
 * Learning home ("Idea B", 2026-11-28) — shared shapes and pieces: the JSON the
 * page gets from GET /api/my-learning/home (src/lib/learning/learningHome.ts),
 * the card shell every section uses, and small formatters.
 */

'use client';

import type { ReactNode } from 'react';

export type SkillTone = 'met' | 'open' | 'critical' | 'none';

export interface HomeCourse {
  enrollmentId: number; title: string; category: string | null; level: string | null; lessons: number; minutes: number; videoUrl: string | null;
  status: string; pct: number; dueDate: string | null; mandatory: boolean; nextLesson: string | null; nextType: string | null; minutesLeft: number; overdue: boolean;
}

export interface Home {
  firstName: string | null;
  streakDays: number;
  overallPct: number;
  summary: { inProgress: number; notStarted: number; completed: number; overdue: number; hoursThisWeek: number };
  nextStep: HomeCourse | null;
  mainSkill: { skillId: number; name: string; level: number | null; levelName: string | null } | null;
  cards: {
    activeCourses: number; activeAvgPct: number;
    skillDots: Array<{ skillId: number; name: string; have: number | null; need: number; tone: SkillTone }>;
    skillsTotal: number; skillGaps: number;
    bestScorePct: number | null;
    secondsThisWeek: number;
  };
  continueList: HomeCourse[];
  schedule: Array<{ kind: 'CHECK' | 'SESSION' | 'DUE'; title: string; detail: string | null; date: string | null; time: string | null; endTime: string | null; overdue: boolean }>;
  paths: Array<{ id: number; title: string; pct: number; coursesDone: number; coursesTotal: number; minutesLeft: number }>;
  courses: HomeCourse[];
  catalogue: Array<{ id: number; title: string; description: string | null; category: string | null; level: string | null; videoUrl: string | null; estimatedMinutes: number; isMandatory: boolean; _count: { modules: number } }>;
  weeks: Array<{ weekOf: string; hours: number }>;
  goals: { cycle: string | null; status: string; kras: Array<{ name: string | null; kpis: Array<{ description: string; target: number; unit: string }> }> } | null;
}

export const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleDateString(undefined, { day: '2-digit', month: 'short' }) : '—');
export const fmtMinutes = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}`.trim() : `${m} min`);
export const fmtSeconds = (s: number) => {
  const m = Math.floor(s / 60);
  return `${Math.floor(m / 60)}h ${m % 60}m`;
};

/** Same colours as the Skill Grid circles (src/app/learning/skill-grid). */
export const SKILL_TONE: Record<SkillTone, { bg: string; fg: string; label: string }> = {
  met: { bg: 'color-mix(in srgb, var(--color-success) 22%, var(--bg-card))', fg: 'var(--text-primary)', label: 'at job level' },
  open: { bg: 'color-mix(in srgb, var(--color-warning) 28%, var(--bg-card))', fg: 'var(--text-primary)', label: '1 level short' },
  critical: { bg: 'color-mix(in srgb, var(--color-danger) 26%, var(--bg-card))', fg: 'var(--text-primary)', label: '2 or more levels short' },
  none: { bg: 'var(--bg-subtle)', fg: 'var(--text-muted)', label: 'not rated yet' },
};

/** The white rounded card every home section sits in. */
export function HomeCard({ title, icon, action, children, className = '' }: { title?: string; icon?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`learn-enter rounded-2xl border p-4 ${className}`} style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title && <h2 className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{icon}{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
