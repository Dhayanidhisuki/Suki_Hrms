/**
 * "Continue learning" — up to three open courses, Pluto's next step first.
 * The first row has the Continue button; the others show their due date.
 */

'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FileText, GraduationCap, HelpCircle, Link2, PlayCircle } from 'lucide-react';
import { Button } from '@/components/ui';
import { HomeCard, fmtDate, type HomeCourse } from './HomeParts';

const isTest = (t: string | null) => t === 'QUIZ' || t === 'FINAL_TEST';

function TypeIcon({ type }: { type: string | null }) {
  const cls = 'h-5 w-5';
  if (isTest(type)) return <HelpCircle className={cls} />;
  if (type === 'VIDEO') return <PlayCircle className={cls} />;
  if (type === 'LINK') return <Link2 className={cls} />;
  if (type === 'DOCUMENT' || type === 'TEXT') return <FileText className={cls} />;
  return <GraduationCap className={cls} />;
}

export default function ContinueLearning({ items }: { items: HomeCourse[] }) {
  const router = useRouter();
  return (
    <HomeCard title="Continue learning" icon={<GraduationCap className="h-4 w-4" style={{ color: 'var(--primary)' }} />}
      action={<Link href="/ess/my-courses" className="text-xs font-semibold" style={{ color: 'var(--primary)' }}>All my courses →</Link>}>
      {items.length === 0 ? (
        <p className="py-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Nothing to continue. Courses HR or your manager assigns appear here — or join one below.</p>
      ) : (
        <ul className="divide-y" style={{ borderColor: 'var(--border-main)' }}>
          {items.map((c, i) => {
            const next = c.nextLesson ? `${isTest(c.nextType) ? 'Next test' : 'Next'}: ${c.nextLesson}` : 'All lessons done';
            return (
              <li key={c.enrollmentId} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0" style={{ borderColor: 'var(--border-main)' }}>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full" aria-hidden
                  style={{ backgroundColor: isTest(c.nextType) ? 'var(--color-warning-bg)' : 'var(--primary-subtle)', color: isTest(c.nextType) ? 'var(--color-warning)' : 'var(--primary)' }}>
                  <TypeIcon type={c.nextType} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{c.title}</span>
                  <span className="block truncate text-xs" style={{ color: 'var(--text-muted)' }}>{next} · {Math.round(c.pct)}% done</span>
                </span>
                {i === 0 ? (
                  <Button variant="primary" size="sm" className="learn-press shrink-0 rounded-xl" onClick={() => router.push(`/ess/my-courses?open=${c.enrollmentId}`)}>
                    {c.pct > 0 ? 'Continue' : 'Start'}
                  </Button>
                ) : (
                  <Link href={`/ess/my-courses?open=${c.enrollmentId}`} className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold tabular-nums"
                    style={c.overdue
                      ? { backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger-text)' }
                      : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
                    {c.dueDate ? `${c.overdue ? 'Overdue' : 'Due'} ${fmtDate(c.dueDate)}` : 'No due date'}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </HomeCard>
  );
}
