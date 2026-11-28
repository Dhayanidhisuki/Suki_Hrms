/**
 * Learning platform building blocks for the learner screens (Online Learning
 * BRD FR-31–33): course covers, progress rings, stat tiles, course cards and
 * the lesson path. Own look — rounded containers, colourful covers, big
 * press-down buttons — inside the app's normal menu and header; no other
 * product's branding is copied. Motion is short and off for reduced motion
 * (learning.css).
 */

'use client';

import type { ReactNode } from 'react';
import {
  BadgeCheck, BookOpen, Check, Clock, FileText, Flame, GraduationCap, HardHat, HelpCircle, Link2, Lock, PlayCircle, Scale, ShieldCheck, Trophy, Wrench,
} from 'lucide-react';
import { Button } from '@/components/ui';
import { youTubeId } from '@/lib/learning/videoSource';
import './learning.css';

/* ── Covers ──────────────────────────────────────────────────────────────── */

/** Cover gradients — decorative only (white text and icons sit on a dark scrim, so they read in both themes). */
const COVERS = [
  ['#4f46e5', '#7c3aed'], ['#0f766e', '#0891b2'], ['#c2410c', '#e11d48'],
  ['#1d4ed8', '#0ea5e9'], ['#7e22ce', '#db2777'], ['#15803d', '#65a30d'],
];
function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}
function CategoryIcon({ category }: { category: string | null | undefined }) {
  const c = (category ?? '').toLowerCase();
  const cls = 'absolute bottom-3 right-3 h-12 w-12';
  const style = { color: 'rgba(255,255,255,.85)' };
  if (/safe|fire|ehs|health/.test(c)) return <HardHat className={cls} style={style} aria-hidden />;
  if (/quality|iso|audit/.test(c)) return <BadgeCheck className={cls} style={style} aria-hidden />;
  if (/compliance|legal|policy|posh/.test(c)) return <Scale className={cls} style={style} aria-hidden />;
  if (/tech|machine|maint|skill/.test(c)) return <Wrench className={cls} style={style} aria-hidden />;
  if (/security|data|it/.test(c)) return <ShieldCheck className={cls} style={style} aria-hidden />;
  return <GraduationCap className={cls} style={style} aria-hidden />;
}

/** The YouTube thumbnail of a course's first video lesson, when it has one. */
export function coverFromUrl(url: string | null | undefined): string | null {
  const id = url ? youTubeId(url) : null;
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null;
}

export function CourseCover({ title, category, imageUrl, className = 'aspect-[16/9]', children }: {
  title: string; category?: string | null; imageUrl?: string | null; className?: string; children?: ReactNode;
}) {
  const [a, b] = COVERS[hash(title) % COVERS.length]!;
  return (
    <div className={`relative w-full overflow-hidden ${className}`} style={{ background: `linear-gradient(135deg, ${a}, ${b})` }}>
      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <>
          <span className="absolute -right-6 -top-8 h-28 w-28 rounded-full" style={{ background: 'rgba(255,255,255,.14)' }} aria-hidden />
          <span className="absolute -bottom-10 left-6 h-24 w-24 rounded-full" style={{ background: 'rgba(255,255,255,.10)' }} aria-hidden />
          <CategoryIcon category={category} />
        </>
      )}
      <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(0,0,0,0) 40%, rgba(0,0,0,.45) 100%)' }} aria-hidden />
      {children}
    </div>
  );
}

/* ── Progress ring (native <progress> + conic gradient, see learning.css) ── */

export function ProgressRing({ value, size = 56, thickness = 6, label, children }: {
  value: number; size?: number; thickness?: number; label: string; children?: ReactNode;
}) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className="learn-ring-wrap" style={{ width: size, height: size }}>
      <progress className="learn-ring" value={v} max={100} aria-label={label}
        style={{ ['--value' as string]: v, ['--size' as string]: `${size}px`, ['--thickness' as string]: `${thickness}px` }} />
      <span className="learn-ring-content text-xs font-bold tabular-nums" aria-hidden>{children ?? `${v}%`}</span>
    </div>
  );
}

/* ── Stat tile ───────────────────────────────────────────────────────────── */

const TILE = {
  primary: { fg: 'var(--primary)', bg: 'color-mix(in srgb, var(--primary) 12%, var(--bg-card))' },
  success: { fg: 'var(--color-success)', bg: 'color-mix(in srgb, var(--color-success) 12%, var(--bg-card))' },
  warning: { fg: 'var(--color-warning)', bg: 'color-mix(in srgb, var(--color-warning) 14%, var(--bg-card))' },
  danger: { fg: 'var(--color-danger)', bg: 'color-mix(in srgb, var(--color-danger) 12%, var(--bg-card))' },
};
export function StatTile({ icon, label, value, sub, tone = 'primary', index = 0 }: { icon: ReactNode; label: string; value: ReactNode; sub?: string; tone?: keyof typeof TILE; index?: number }) {
  return (
    <div className="learn-stagger flex items-center gap-3 rounded-2xl border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', ['--sibling-index' as string]: index + 1 }}>
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: TILE[tone].bg, color: TILE[tone].fg }} aria-hidden>{icon}</span>
      <span className="min-w-0">
        <span className="block text-xl font-bold leading-tight tabular-nums">{value}</span>
        <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>{label}{sub ? ` · ${sub}` : ''}</span>
      </span>
    </div>
  );
}

export function StreakBadge({ days }: { days: number }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold"
      style={{ backgroundColor: 'rgba(255,255,255,.2)', color: '#fff' }}>
      <Flame className="h-3.5 w-3.5" aria-hidden /> {days}-day streak
    </span>
  );
}

/* ── Course card ─────────────────────────────────────────────────────────── */

export interface CourseCardData {
  key: string | number;
  title: string;
  category?: string | null;
  level?: string | null;
  imageUrl?: string | null;
  lessons?: number;
  minutes?: number;
  pct?: number | null;
  dueLabel?: string | null;
  overdue?: boolean;
  mandatory?: boolean;
  pathTitle?: string | null;
  statusLabel?: string | null;
  nextLesson?: string | null;
  description?: string | null;
}

export const fmtMinutes = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m} min`);

export function CourseCard({ c, actionLabel, onAction, actionVariant = 'primary', index = 0 }: { c: CourseCardData; actionLabel: string; onAction: () => void; actionVariant?: 'primary' | 'secondary'; index?: number }) {
  const done = (c.pct ?? 0) >= 100;
  return (
    <article className="learn-card learn-stagger flex flex-col overflow-hidden rounded-2xl border" style={{ borderColor: c.overdue ? 'var(--color-danger)' : 'var(--border-main)', backgroundColor: 'var(--bg-card)', ['--sibling-index' as string]: index + 1 }}>
      <CourseCover title={c.title} category={c.category} imageUrl={c.imageUrl}>
        <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
          {c.mandatory && <span className="learn-chip">Mandatory</span>}
          {c.category && <span className="learn-chip">{c.category}</span>}
        </div>
        {c.statusLabel && <span className="learn-chip absolute bottom-3 left-3">{c.statusLabel}</span>}
      </CourseCover>
      <div className="flex flex-1 flex-col gap-2 p-4">
        {c.pathTitle && <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--primary)' }}>{c.pathTitle}</span>}
        <h3 className="text-base font-bold leading-snug">{c.title}</h3>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" style={{ color: 'var(--text-muted)' }}>
          {c.lessons != null && <span className="inline-flex items-center gap-1"><BookOpen className="h-3.5 w-3.5" aria-hidden />{c.lessons} lessons</span>}
          {c.minutes != null && c.minutes > 0 && <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5" aria-hidden />{fmtMinutes(c.minutes)}</span>}
          {c.level && <span className="capitalize">{c.level.toLowerCase()}</span>}
        </p>
        {c.description && <p className="line-clamp-2 text-sm" style={{ color: 'var(--text-muted)' }}>{c.description}</p>}
        {c.nextLesson && !done && <p className="text-xs"><span style={{ color: 'var(--text-muted)' }}>Next: </span><span className="font-medium">{c.nextLesson}</span></p>}
        <div className="mt-auto space-y-3 pt-1">
          {c.pct != null && (
            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span style={{ color: c.overdue ? 'var(--color-danger)' : 'var(--text-muted)' }}>{c.dueLabel ?? (done ? 'Completed' : '')}</span>
                <span className="font-semibold tabular-nums">{Math.round(c.pct)}%</span>
              </div>
              <div className="learn-bar"><span style={{ width: `${Math.min(100, c.pct)}%`, backgroundColor: c.overdue ? 'var(--color-danger)' : done ? 'var(--color-success)' : 'var(--primary)' }} /></div>
            </div>
          )}
          {c.pct == null && c.dueLabel && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{c.dueLabel}</p>}
          <Button variant={actionVariant} className={`w-full rounded-xl ${actionVariant === 'primary' ? 'learn-press' : ''}`} onClick={onAction}>{actionLabel}</Button>
        </div>
      </div>
    </article>
  );
}

/* ── Lesson path (course player) ─────────────────────────────────────────── */

const TYPE_ICON: Record<string, typeof PlayCircle> = { VIDEO: PlayCircle, DOCUMENT: FileText, LINK: Link2, TEXT: BookOpen, QUIZ: HelpCircle, FINAL_TEST: Trophy };
export const TYPE_LABEL: Record<string, string> = { VIDEO: 'Video', DOCUMENT: 'Document', LINK: 'Link', TEXT: 'Reading', QUIZ: 'Test', FINAL_TEST: 'Final test' };

export interface PathLesson { id: number; title: string; type: string; minutes: number; state: 'done' | 'current' | 'open' | 'locked'; selected: boolean; detail?: string | null }

export function LessonPath({ lessons, onSelect }: { lessons: PathLesson[]; onSelect: (id: number) => void }) {
  return (
    <ol className="learn-path">
      {lessons.map((l, i) => {
        const Icon = TYPE_ICON[l.type] ?? BookOpen;
        const node = l.state === 'done' ? <Check className="h-4 w-4" aria-hidden />
          : l.state === 'locked' ? <Lock className="h-3.5 w-3.5" aria-hidden />
          : l.type === 'FINAL_TEST' ? <Trophy className="h-4 w-4" aria-hidden /> : <span className="text-xs font-bold">{i + 1}</span>;
        return (
          <li key={l.id} className={`learn-path-step learn-path-step--${l.state}`}>
            <button type="button" disabled={l.state === 'locked'} onClick={() => onSelect(l.id)}
              aria-current={l.selected ? 'step' : undefined}
              title={l.state === 'locked' ? 'Opens when the lesson before it is done' : undefined}
              className="flex w-full items-center gap-3 rounded-2xl p-2 text-left transition-colors duration-200 disabled:cursor-not-allowed motion-reduce:transition-none"
              style={{ backgroundColor: l.selected ? 'color-mix(in srgb, var(--primary) 10%, var(--bg-card))' : undefined }}>
              <span className={`learn-node${l.state === 'current' ? ' learn-node--pulse' : ''}`}>{node}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold" style={{ color: l.state === 'locked' ? 'var(--text-muted)' : 'var(--text-primary)' }}>{l.title}</span>
                <span className="flex items-center gap-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  <Icon className="h-3 w-3" aria-hidden />{TYPE_LABEL[l.type] ?? l.type}{l.minutes ? ` · ${l.minutes} min` : ''}{l.detail ? ` · ${l.detail}` : ''}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
