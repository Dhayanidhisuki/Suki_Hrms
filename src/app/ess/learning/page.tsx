'use client';

/**
 * Learning home (Online Learning BRD §6). Layout follows the Stitch "operator home"
 * design (docs/STITCH_PROMPT_LEARNING_2026-11-29.md, E1) — mobile first, one column on
 * a phone and two on a desktop:
 *   1. My target — skills at job level, main skill, Pluto's next step.
 *   2. Action required — a practical check waiting on the supervisor, else an overdue course.
 *   3. Continue learning — the next course big (cover, % done, Resume), other open
 *      courses, then classroom sessions and due dates.
 *   4. My skills — up to four skill cards (level → level needed, status), link to My Skills.
 *   5. Learning paths, explore courses, weekly hours, goals (unchanged data).
 * Data: GET /api/my-learning/home (src/lib/learning/learningHome.ts) and, for the
 * skill cards, GET /api/my-skills (optional — falls back to the home's skill dots).
 * The app's menu, header and layout stay as they are (FR-30); the content uses the
 * learning screens' rounded containers and press-down buttons (FR-31).
 */

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle, ArrowRight, BookOpen, CalendarClock, ChevronRight, ClipboardCheck, Clock, Compass, Flame, Play, Route,
  Sparkles, Target, Trophy, UserRound, Wrench,
} from 'lucide-react';
import { Alert, Button, EmptyState, InfoTip, PageHeader } from '@/components/ui';
import { CourseCard, CourseCover, ProgressRing, coverFromUrl } from '@/components/learning/LearnUI';
import PlutoGuide from '@/components/learning/PlutoGuide';
import { HomeCard, fmtDate, fmtMinutes, fmtSeconds, type Home } from '@/components/learning/home/HomeParts';
import WeeklyHours from '@/components/learning/home/WeeklyHours';
import '@/components/learning/learning.css';

type LoadState = 'loading' | 'ready' | 'no-employee' | 'failed';

/** GET /api/my-skills — the same rows as the My Skills page. */
interface UnderWay { kind: 'ONLINE' | 'CLASSROOM' | 'SIGN_OFF'; title: string; progressPct: number | null; dueDate: string | null; enrollmentId: number | null }
interface MySkill {
  skillId: number; name: string; category: string | null;
  current: number; currentName: string | null; required: number; requiredName: string | null;
  gap: number; expired: boolean; validUntil: string | null; practical: boolean; underWay: UnderWay[];
}

function Skeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <div className="grid gap-4 lg:grid-cols-2">{[0, 1].map((i) => <div key={i} className="learn-skeleton h-48 rounded-2xl" />)}</div>
      <div className="grid gap-4 lg:grid-cols-2">{[0, 1].map((i) => <div key={i} className="learn-skeleton h-64 rounded-2xl" />)}</div>
    </div>
  );
}

/** Small uppercase section heading with an icon and an optional right-hand note. */
function SectionTitle({ icon, children, right, tone }: { icon: ReactNode; children: ReactNode; right?: ReactNode; tone?: 'danger' }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-primary)' }}>
        <span aria-hidden style={{ color: tone === 'danger' ? 'var(--color-danger)' : 'var(--primary)' }}>{icon}</span>{children}
      </h2>
      {right}
    </div>
  );
}

const Pill = ({ children, tone }: { children: ReactNode; tone: 'primary' | 'success' | 'warning' | 'danger' | 'muted' }) => {
  const s = tone === 'primary' ? { backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }
    : tone === 'muted' ? { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }
    : { backgroundColor: `var(--color-${tone}-bg)`, color: `var(--color-${tone}-text)` };
  return <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold" style={s}>{children}</span>;
};

/** 1 — who I am against my job's skill target, and Pluto's next step. */
function TargetCard({ data, onGo }: { data: Home; onGo: (enrollmentId: number) => void }) {
  const c = data.cards;
  const met = c.skillsTotal - c.skillGaps;
  const pct = c.skillsTotal ? Math.round((met / c.skillsTotal) * 100) : 0;
  const s = data.mainSkill;
  const initial = (data.firstName ?? '?').trim().charAt(0).toUpperCase() || '?';
  return (
    <HomeCard className="h-full">
      <div className="flex items-start gap-3">
        <span className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-xl font-bold" aria-hidden
          style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>{initial}</span>
        <div className="min-w-0 flex-1">
          <div className="text-xl font-bold leading-tight" style={{ color: 'var(--text-primary)' }}>{data.firstName ? `Hi, ${data.firstName}` : 'Welcome'}</div>
          {s && (
            <Link href="/ess/my-skills" className="mt-1 inline-flex max-w-full" title={c.skillGaps ? 'The skill your job needs most — the biggest gap' : 'Your highest-level skill'}>
              <Pill tone={c.skillGaps ? 'warning' : 'success'}>
                <span className="truncate">{s.name}</span>{s.level ? ` · L${s.level}${s.levelName ? ` ${s.levelName}` : ''}` : ' · not rated yet'}
              </Pill>
            </Link>
          )}
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <Pill tone="muted"><Flame className="h-3 w-3" aria-hidden />{data.streakDays} day{data.streakDays === 1 ? '' : 's'} streak</Pill>
            <Pill tone="muted"><Clock className="h-3 w-3" aria-hidden />{fmtSeconds(c.secondsThisWeek)} this week</Pill>
            {c.bestScorePct != null && <Pill tone="muted"><Trophy className="h-3 w-3" aria-hidden />Best test {c.bestScorePct}%</Pill>}
          </div>
        </div>
      </div>

      <div className="mt-4 rounded-2xl p-3" style={{ backgroundColor: 'var(--bg-subtle)' }}>
        <div className="flex items-center justify-between gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
          <span className="flex items-center gap-2"><Target className="h-4 w-4" style={{ color: 'var(--primary)' }} aria-hidden />My job&apos;s skill target</span>
          <span style={{ color: 'var(--primary)' }}>{c.skillsTotal ? `${pct}%` : '—'}</span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--border-main)' }}
          role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Skills at the level your job needs">
          <div className="h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${pct}%`, backgroundColor: 'var(--primary)' }} />
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
          <span className="flex items-center gap-1.5"><ClipboardCheck className="h-3.5 w-3.5" style={{ color: 'var(--color-success)' }} aria-hidden />
            {c.skillsTotal ? `${met} of ${c.skillsTotal} skills at job level` : 'No skills set for your job yet'}</span>
          {c.skillGaps > 0 && <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>{c.skillGaps} to go</span>}
        </div>
      </div>

      <div className="mt-3">
        {data.nextStep ? (
          <PlutoGuide
            tone={data.nextStep.overdue ? 'warning' : 'info'}
            message={data.nextStep.pct > 0 ? `Continue "${data.nextStep.title}".` : `Start "${data.nextStep.title}".`}
            detail={[data.nextStep.nextLesson ? `Next: ${data.nextStep.nextLesson}` : null, data.nextStep.dueDate ? `due ${fmtDate(data.nextStep.dueDate)}${data.nextStep.overdue ? ' — overdue' : ''}` : null].filter(Boolean).join(' · ')}
            actionLabel={data.nextStep.pct > 0 ? 'Continue' : 'Start'}
            onAction={() => onGo(data.nextStep!.enrollmentId)}
          />
        ) : (
          <PlutoGuide message="You are all caught up. Pick a course below to keep learning." />
        )}
      </div>
    </HomeCard>
  );
}

/** 2 — what needs the employee today: a practical check with the supervisor, else an overdue course. */
function ActionRequired({ data, onGo }: { data: Home; onGo: (enrollmentId: number) => void }) {
  const checks = data.schedule.filter((r) => r.kind === 'CHECK');
  const overdue = data.courses.filter((c) => c.overdue);
  const count = checks.length + overdue.length;
  const check = checks[0];
  const late = !check ? overdue[0] : undefined;
  return (
    <HomeCard className="h-full">
      <SectionTitle icon={<AlertCircle className="h-4 w-4" />} tone={count ? 'danger' : undefined}
        right={count ? <Pill tone="danger">{count} pending</Pill> : undefined}>Action required</SectionTitle>
      {check ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5"><Pill tone="primary">Practical check</Pill><Pill tone="success">Training passed</Pill></div>
          {/* detail is "Skill · Level n" — the level the check would raise the employee to. */}
          <div className="text-lg font-bold leading-snug" style={{ color: 'var(--text-primary)' }}>{check.detail ? check.detail.replace(/ · Level (\d+)$/, ' → L$1') : check.title}</div>
          <div className="grid grid-cols-2 gap-2 rounded-2xl p-3 text-xs" style={{ backgroundColor: 'var(--bg-subtle)' }}>
            <div className="flex items-start gap-2">
              <CalendarClock className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--primary)' }} aria-hidden />
              <span><span className="block" style={{ color: 'var(--text-muted)' }}>Asked on</span><span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{fmtDate(check.date)}</span></span>
            </div>
            <div className="flex items-start gap-2">
              <UserRound className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--primary)' }} aria-hidden />
              <span><span className="block" style={{ color: 'var(--text-muted)' }}>Checked by</span><span className="font-semibold" style={{ color: 'var(--text-primary)' }}>Your supervisor</span></span>
            </div>
          </div>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Your supervisor will watch you do the job and tick the checklist. Passing raises your level.</p>
          <Link href="/ess/my-skills" className="learn-press flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold"
            style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-foreground)' }}>
            View my skills <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
          {count > 1 && <p className="text-center text-xs" style={{ color: 'var(--text-muted)' }}>+{count - 1} more waiting</p>}
        </div>
      ) : late ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5"><Pill tone="danger">Overdue course</Pill>{late.mandatory && <Pill tone="warning">Mandatory</Pill>}</div>
          <div className="text-lg font-bold leading-snug" style={{ color: 'var(--text-primary)' }}>{late.title}</div>
          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>Was due {fmtDate(late.dueDate)} · {Math.round(late.pct)}% done{late.nextLesson ? ` · next: ${late.nextLesson}` : ''}</div>
          <Button variant="primary" className="learn-press w-full justify-center rounded-xl py-3" onClick={() => onGo(late.enrollmentId)}>
            {late.pct > 0 ? 'Continue now' : 'Start now'} <ArrowRight className="h-4 w-4" aria-hidden />
          </Button>
          {count > 1 && <p className="text-center text-xs" style={{ color: 'var(--text-muted)' }}>+{count - 1} more overdue</p>}
        </div>
      ) : (
        // Compact when there is nothing to do, so a phone doesn't scroll past an empty block.
        <div className="flex items-center gap-3 rounded-2xl p-3 lg:flex-col lg:justify-center lg:gap-2 lg:py-8 lg:text-center" style={{ backgroundColor: 'var(--color-success-bg)' }}>
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--color-success)' }} aria-hidden>
            <ClipboardCheck className="h-5 w-5" />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Nothing needs you today</span>
            <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>No practical check is waiting and no course is overdue.</span>
          </span>
        </div>
      )}
    </HomeCard>
  );
}

/** 3 — the next course big, other open courses, then classroom sessions and due dates. */
function ContinueSection({ data, onGo }: { data: Home; onGo: (enrollmentId: number) => void }) {
  const [first, ...rest] = data.continueList;
  const dated = data.schedule.filter((r) => r.kind !== 'CHECK');
  return (
    <HomeCard className="h-full">
      <SectionTitle icon={<BookOpen className="h-4 w-4" />}
        right={(
          <span className="flex flex-wrap justify-end gap-x-3">
            <Link href="/ess/my-courses" className="text-xs font-semibold" style={{ color: 'var(--primary)' }}>All my courses →</Link>
            {/* Classroom side: session tests, feedback and requests are on My Trainings. */}
            <Link href="/ess/my-trainings" className="text-xs font-semibold" style={{ color: 'var(--primary)' }}>My trainings →</Link>
          </span>
        )}>Continue learning</SectionTitle>
      {!first ? (
        <p className="py-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Nothing to continue. Courses HR or your manager assigns appear here — or join one below.</p>
      ) : (
        <div className="rounded-2xl border p-3" style={{ borderColor: 'var(--border-main)' }}>
          <div className="flex gap-3">
            <div className="w-24 shrink-0 overflow-hidden rounded-xl sm:w-28">
              <CourseCover title={first.title} category={first.category} imageUrl={coverFromUrl(first.videoUrl)} className="aspect-square" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {first.minutesLeft > 0 && <Pill tone="muted">{fmtMinutes(first.minutesLeft)} left</Pill>}
                <span className="text-sm font-bold" style={{ color: 'var(--primary)' }}>{Math.round(first.pct)}% done</span>
              </div>
              <div className="mt-1 line-clamp-2 text-sm font-bold leading-snug" style={{ color: 'var(--text-primary)' }}>{first.title}</div>
              <div className="mt-0.5 truncate text-xs" style={{ color: 'var(--text-muted)' }}>{first.nextLesson ? `Next: ${first.nextLesson}` : 'All lessons done'}</div>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-3">
            <div className="h-2 flex-1 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}
              role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(first.pct)} aria-label={`${first.title} progress`}>
              <div className="h-full rounded-full" style={{ width: `${Math.round(first.pct)}%`, backgroundColor: first.overdue ? 'var(--color-danger)' : 'var(--primary)' }} />
            </div>
            <Button variant="primary" className="learn-press shrink-0 rounded-xl" onClick={() => onGo(first.enrollmentId)}>
              <Play className="h-4 w-4" aria-hidden /> {first.pct > 0 ? 'Resume' : 'Start'}
            </Button>
          </div>
        </div>
      )}

      {rest.length > 0 && (
        <ul className="mt-3 space-y-2">
          {rest.map((c) => (
            <li key={c.enrollmentId}>
              <Link href={`/ess/my-courses?open=${c.enrollmentId}`} className="flex items-center gap-3 rounded-xl border px-3 py-2 transition-colors hover:border-[var(--border-strong)]" style={{ borderColor: 'var(--border-main)' }}>
                <ProgressRing value={Math.round(c.pct)} size={36} thickness={4} label={`${c.title} progress`} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{c.title}</span>
                  <span className="block truncate text-xs" style={{ color: c.overdue ? 'var(--color-danger-text)' : 'var(--text-muted)' }}>
                    {c.dueDate ? `${c.overdue ? 'Overdue' : 'Due'} ${fmtDate(c.dueDate)}` : 'No due date'}
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0" style={{ color: 'var(--text-subtle)' }} aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}

      {dated.length > 0 && (
        <ul className="mt-3 space-y-2">
          {dated.map((r, i) => {
            const d = r.date ? new Date(r.date) : null;
            const row = (
              <>
                <span className="flex w-12 shrink-0 flex-col items-center rounded-lg py-1" style={{ backgroundColor: r.overdue ? 'var(--color-danger-bg)' : 'var(--primary-light)', color: r.overdue ? 'var(--color-danger-text)' : 'var(--primary)' }}>
                  <span className="text-[10px] font-semibold uppercase">{d ? d.toLocaleDateString(undefined, { month: 'short' }) : '—'}</span>
                  <span className="text-lg font-bold leading-none">{d ? d.getDate() : ''}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    {r.kind === 'SESSION' ? <Pill tone="success">Nominated</Pill> : <Pill tone={r.overdue ? 'danger' : 'muted'}>{r.overdue ? 'Course overdue' : 'Course due'}</Pill>}
                    {r.kind === 'SESSION' && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Classroom</span>}
                  </span>
                  <span className="mt-0.5 block truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{r.title}</span>
                  {(r.time || r.detail) && (
                    <span className="block truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                      {[r.time ? `${r.time}${r.endTime ? `–${r.endTime}` : ''}` : null, r.detail].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </span>
              </>
            );
            const box = 'flex items-center gap-3 rounded-xl border px-3 py-2';
            return (
              <li key={i}>
                {r.kind === 'SESSION' ? (
                  <Link href="/ess/my-trainings" className={`${box} transition-colors hover:border-[var(--primary)]`} style={{ borderColor: 'var(--border-main)' }}>
                    {row}
                    <ChevronRight className="h-4 w-4 shrink-0" style={{ color: 'var(--text-subtle)' }} aria-hidden />
                  </Link>
                ) : (
                  <div className={box} style={{ borderColor: 'var(--border-main)' }}>{row}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </HomeCard>
  );
}

type SkillCardData = { id: number; name: string; have: number | null; haveName: string | null; need: number; status: 'signoff' | 'expired' | 'met' | 'short' | 'none'; note: string | null };

const STATUS: Record<SkillCardData['status'], { label: string; tone: 'success' | 'warning' | 'danger' | 'primary' | 'muted'; bar: string }> = {
  signoff: { label: 'Pending sign-off', tone: 'warning', bar: 'var(--color-warning)' },
  expired: { label: 'Expired', tone: 'danger', bar: 'var(--color-danger)' },
  met: { label: 'At job level', tone: 'success', bar: 'var(--color-success)' },
  short: { label: 'Below level', tone: 'primary', bar: 'var(--primary)' },
  none: { label: 'Not rated', tone: 'muted', bar: 'var(--border-strong)' },
};

/** 4 — up to four skills as cards; the full list is on My Skills. */
function SkillCards({ data, skills }: { data: Home; skills: MySkill[] | null }) {
  const cards: SkillCardData[] = skills
    ? skills.map((s) => ({
      id: s.skillId, name: s.name, have: s.current || null, haveName: s.currentName, need: s.required,
      status: s.underWay.some((u) => u.kind === 'SIGN_OFF') ? 'signoff' : s.expired ? 'expired' : !s.current ? 'none' : s.gap <= 0 ? 'met' : 'short',
      note: s.validUntil && s.gap <= 0 && !s.expired ? `valid to ${fmtDate(s.validUntil)}` : null,
    }))
    : data.cards.skillDots.map((d) => ({
      id: d.skillId, name: d.name, have: d.have, haveName: null, need: d.need,
      status: d.tone === 'none' ? 'none' : d.tone === 'met' ? 'met' : 'short', note: null,
    }));
  const shown = cards.slice(0, 4);
  return (
    <HomeCard className="h-full">
      <SectionTitle icon={<Sparkles className="h-4 w-4" />}
        right={cards.length ? <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{shown.length} of {cards.length}</span> : undefined}>My skills</SectionTitle>
      {cards.length === 0 ? (
        <p className="py-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>No skills set for your job yet.</p>
      ) : (
        <>
          <ul className="grid grid-cols-2 gap-3">
            {shown.map((s) => {
              const st = STATUS[s.status];
              const pct = s.need ? Math.min(100, Math.round(((s.have ?? 0) / s.need) * 100)) : 0;
              return (
                <li key={s.id} className="flex flex-col rounded-2xl border p-3" style={{ borderColor: 'var(--border-main)' }}>
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl" aria-hidden
                      style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}><Wrench className="h-4 w-4" /></span>
                    <Pill tone={st.tone}>{st.label}</Pill>
                  </div>
                  <div className="mt-3 line-clamp-2 text-sm font-bold leading-snug" style={{ color: 'var(--text-primary)' }}>{s.name}</div>
                  <div className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                    {s.have ? `L${s.have}${s.haveName ? ` ${s.haveName}` : ''}` : 'Not rated'}
                    {s.status !== 'met' && s.need ? <> <ArrowRight className="inline h-3 w-3" aria-hidden /> <span className="font-semibold" style={{ color: 'var(--primary)' }}>L{s.need}</span></> : null}
                    {s.note ? ` · ${s.note}` : ''}
                  </div>
                  <div className="mt-auto pt-3">
                    <div className="h-1.5 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                      <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: st.bar }} />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          <Link href="/ess/my-skills" className="mt-3 flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-semibold"
            style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>
            View all my skills ({cards.length}) <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </>
      )}
    </HomeCard>
  );
}

export default function LearningHomePage() {
  const [data, setData] = useState<Home | null>(null);
  const [skills, setSkills] = useState<MySkill[] | null>(null);
  const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const router = useRouter();

  const load = useCallback(async () => {
    const [res, sk] = await Promise.all([
      fetch('/api/my-learning/home').catch(() => null),
      fetch('/api/my-skills').catch(() => null),
    ]);
    if (sk?.ok) { const sb = await sk.json().catch(() => null); if (sb?.skills) setSkills(sb.skills); }
    const body = res ? await res.json().catch(() => ({})) : {};
    if (res?.ok) { setData(body); setState('ready'); return; }
    if (res?.status === 403 && /no linked employee/i.test(body.error ?? '')) { setState('no-employee'); return; }
    setError(body.error ?? 'Could not load your learning');
    setState((s) => (s === 'ready' ? s : 'failed'));
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const join = async (courseId: number) => {
    const res = await fetch('/api/my-courses', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ courseId }) });
    if (!res.ok) { setError((await res.json().catch(() => ({}))).error ?? 'Could not join'); return; }
    setNotice('Joined — the course is in your list.');
    await load();
  };

  const go = (enrollmentId: number) => { router.push(`/ess/my-courses?open=${enrollmentId}`); };

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Services" title="Learning" description={<>Your courses, skills, learning time and what is coming up.<InfoTip text="Courses and learning paths appear here when HR or your manager assigns them. Open a course to watch its lessons and take the tests; finish before the due date." /></>} />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && state === 'ready' && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      {state === 'loading' && <Skeleton />}

      {state === 'no-employee' && (
        <HomeCard>
          <EmptyState icon={<UserRound className="h-8 w-8" style={{ color: 'var(--text-muted)' }} />} title="No employee record for this login"
            description="Learning shows an employee's own courses and skills. This login is not linked to an employee, so there is nothing to show here. HR can link it under Employees." />
        </HomeCard>
      )}

      {state === 'failed' && (
        <HomeCard>
          <EmptyState title="Could not load your learning" description={error ?? 'Please try again in a moment.'}
            action={<Button variant="secondary" onClick={() => { setError(null); setState('loading'); void load(); }}>Try again</Button>} />
        </HomeCard>
      )}

      {state === 'ready' && data && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <TargetCard data={data} onGo={go} />
            <ActionRequired data={data} onGo={go} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <ContinueSection data={data} onGo={go} />
            <SkillCards data={data} skills={skills} />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <div className="min-w-0 space-y-4 lg:col-span-2">
              {data.paths.length > 0 && (
                <HomeCard>
                  <SectionTitle icon={<Route className="h-4 w-4" />}>Learning paths</SectionTitle>
                  <ul className="grid gap-3 sm:grid-cols-2">
                    {data.paths.map((p) => (
                      <li key={p.id} className="flex items-center gap-3 rounded-xl border p-3" style={{ borderColor: 'var(--border-main)' }}>
                        <ProgressRing value={p.pct} size={52} thickness={6} label={`${p.title} progress`} />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{p.title}</span>
                          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{p.coursesDone} of {p.coursesTotal} courses{p.minutesLeft ? ` · ${fmtMinutes(p.minutesLeft)} left` : ''}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </HomeCard>
              )}

              <HomeCard>
                <SectionTitle icon={<Compass className="h-4 w-4" />}>Explore courses</SectionTitle>
                {data.catalogue.length === 0 ? (
                  <p className="py-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>No other courses are open to join right now. New ones will show up here.</p>
                ) : (
                  <div className="grid gap-4 sm:grid-cols-2">
                    {data.catalogue.map((c, i) => (
                      <CourseCard key={c.id} index={i} actionVariant="secondary" actionLabel="Join course" onAction={() => void join(c.id)}
                        c={{ key: c.id, title: c.title, category: c.category, level: c.level, imageUrl: coverFromUrl(c.videoUrl), lessons: c._count.modules, minutes: c.estimatedMinutes, mandatory: c.isMandatory, description: c.description, pct: null }} />
                    ))}
                  </div>
                )}
              </HomeCard>
            </div>

            <div className="min-w-0 space-y-4">
              <HomeCard>
                <SectionTitle icon={<Clock className="h-4 w-4" />}>Weekly learning hours</SectionTitle>
                <WeeklyHours weeks={data.weeks} />
                <p className="mt-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>Video actually watched and time in tests.</p>
              </HomeCard>

              <HomeCard>
                <SectionTitle icon={<Target className="h-4 w-4" />}>My goals</SectionTitle>
                {!data.goals ? (
                  <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No goal sheet yet.</p>
                ) : (
                  <div className="space-y-2 text-sm">
                    <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{data.goals.cycle ?? 'Current cycle'} · {data.goals.status.replace(/_/g, ' ').toLowerCase()}</div>
                    {data.goals.kras.map((k, i) => (
                      <div key={i}>
                        <div className="font-medium" style={{ color: 'var(--text-primary)' }}>{k.name ?? 'Goal'}</div>
                        <ul className="list-disc pl-5 text-xs" style={{ color: 'var(--text-muted)' }}>
                          {k.kpis.map((p, j) => <li key={j}>{p.description} — target {p.target} {p.unit}</li>)}
                        </ul>
                      </div>
                    ))}
                    <Link href="/performance/my-goals" className="block text-right text-xs" style={{ color: 'var(--primary)' }}>Open my goals →</Link>
                  </div>
                )}
              </HomeCard>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
