'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { AlarmClock, ChevronRight, ClipboardCheck, ClipboardList, HardHat, MessageSquareText, ShieldAlert, UserCheck } from 'lucide-react';
import { Chip, DashCard, type ChipTone } from './parts';

export interface WaitingCounts {
  testReviews: number;
  signOffs: number;
  nominations: number;
  overdueCourses: number;
  trainingNeeds: number;
  feedback: number;
  mandatory: number;
}

interface Item { key: string; icon: ReactNode; tone: Exclude<ChipTone, 'neutral' | 'accent'>; title: string; caption: (n: number) => string; count: number; href: string; cta: string }

const TINT: Record<Item['tone'], { bg: string; fg: string }> = {
  info: { bg: 'var(--color-info-bg)', fg: 'var(--color-info)' },
  warning: { bg: 'var(--color-warning-bg)', fg: 'var(--color-warning)' },
  success: { bg: 'var(--color-success-bg)', fg: 'var(--color-success)' },
  danger: { bg: 'var(--color-danger-bg)', fg: 'var(--color-danger)' },
};

const n2 = (n: number, one: string, many: string) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;

/** Approvals and follow-ups that need someone in L&D to act, linked to where they're done. */
export default function WaitingForYou({ counts }: { counts: WaitingCounts | null }) {
  const c = counts;
  const items: Item[] = [
    { key: 'tests', icon: <ClipboardCheck />, tone: 'info', title: 'Test reviews pending', caption: (n) => `${n2(n, 'final test', 'final tests')} to accept or retest`, count: c?.testReviews ?? 0, href: '/approvals/learning/test-review', cta: 'Review' },
    { key: 'signoffs', icon: <HardHat />, tone: 'warning', title: 'Practical sign-offs waiting', caption: (n) => `${n2(n, 'hands-on check', 'hands-on checks')} before a level moves up`, count: c?.signOffs ?? 0, href: '/approvals/learning/practical-signoff', cta: 'Sign off' },
    { key: 'nominations', icon: <UserCheck />, tone: 'success', title: 'Training nominations', caption: (n) => `${n2(n, 'nomination', 'nominations')} awaiting approval`, count: c?.nominations ?? 0, href: '/approvals/learning/nominations', cta: 'Approve' },
    { key: 'overdue', icon: <AlarmClock />, tone: 'danger', title: 'Overdue online courses', caption: (n) => `${n2(n, 'enrolment', 'enrolments')} past the due date`, count: c?.overdueCourses ?? 0, href: '/learning/course-progress', cta: 'View' },
    { key: 'needs', icon: <ClipboardList />, tone: 'info', title: 'Training needs to review', caption: (n) => `${n2(n, 'request', 'requests')} in draft or submitted`, count: c?.trainingNeeds ?? 0, href: '/learning/training-needs', cta: 'Review' },
    { key: 'feedback', icon: <MessageSquareText />, tone: 'warning', title: 'Session feedback missing', caption: (n) => `${n2(n, 'completed session', 'completed sessions')} without feedback`, count: c?.feedback ?? 0, href: '/learning/training-calendar', cta: 'Open' },
    { key: 'mandatory', icon: <ShieldAlert />, tone: 'danger', title: 'Mandatory training pending', caption: (n) => `${n2(n, 'approved nomination', 'approved nominations')} not yet attended`, count: c?.mandatory ?? 0, href: '/learning/nominations', cta: 'View' },
  ];
  // Anything waiting first; the original order otherwise.
  const ordered = [...items.filter((i) => i.count > 0), ...items.filter((i) => i.count === 0)];
  const total = items.reduce((n, i) => n + i.count, 0);

  return (
    <DashCard
      title="Waiting for you"
      subtitle="Approvals and follow-ups needing a response"
      actions={total > 0 ? <Chip tone="warning">{total.toLocaleString('en-IN')} open</Chip> : <Chip tone="success">All clear</Chip>}
    >
      <ul className="space-y-1.5">
        {ordered.map((i) => {
          const t = TINT[i.tone];
          const idle = i.count === 0;
          return (
            <li key={i.key}>
              <Link
                href={i.href}
                className="group flex items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors hover:bg-[var(--bg-hover)]"
                style={{ borderColor: 'var(--border-main)', opacity: idle ? 0.7 : 1 }}
              >
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg [&_svg]:h-[18px] [&_svg]:w-[18px]" style={{ backgroundColor: idle ? 'var(--bg-subtle)' : t.bg, color: idle ? 'var(--text-muted)' : t.fg }}>
                  {i.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{i.title}</span>
                  <span className="block truncate text-xs" style={{ color: 'var(--text-muted)' }}>{idle ? 'Nothing waiting' : i.caption(i.count)}</span>
                </span>
                {!idle && (
                  <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 text-xs font-bold tabular-nums" style={{ backgroundColor: t.bg, color: t.fg }}>
                    {i.count}
                  </span>
                )}
                <span className="inline-flex shrink-0 items-center text-xs font-semibold group-hover:underline" style={{ color: idle ? 'var(--text-muted)' : 'var(--primary)' }}>
                  {i.cta}<ChevronRight size={14} aria-hidden />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </DashCard>
  );
}
