/**
 * Course completion celebration (Online Learning BRD FR-27) — a confetti burst
 * and a card, in the style of the birthday popup. Shown once per completed
 * course: right away, or at the learner's next visit if they were away when
 * HR accepted the final test. Confetti is skipped for reduced motion.
 */

'use client';

import { useEffect, useMemo } from 'react';
import { Trophy } from 'lucide-react';
import { Button } from '@/components/ui';

const COLORS = ['#f97316', '#facc15', '#22c55e', '#3b82f6', '#a855f7', '#ec4899'];

interface Props { enrollmentId: number; title: string; onClose: () => void }

export default function CourseCelebration({ enrollmentId, title, onClose }: Props) {
  // Mark it seen as soon as it shows — closing the tab must not replay it forever.
  useEffect(() => {
    void fetch(`/api/my-courses/${enrollmentId}/celebrated`, { method: 'POST' }).catch(() => {});
  }, [enrollmentId]);

  const pieces = useMemo(
    () => Array.from({ length: 80 }, (_, i) => ({
      left: (i * 37) % 100,
      delay: ((i * 53) % 100) / 70,
      duration: 2.4 + ((i * 29) % 100) / 50,
      color: COLORS[i % COLORS.length],
      size: 6 + (i % 4) * 2,
      round: i % 3 === 0,
      drift: ((i * 17) % 60) - 30,
    })),
    [],
  );

  return (
    <>
      <style jsx global>{`
        @keyframes course-fall {
          0% { transform: translate3d(0, -10vh, 0) rotate(0deg); opacity: 1; }
          85% { opacity: 1; }
          100% { transform: translate3d(var(--drift), 105vh, 0) rotate(720deg); opacity: 0; }
        }
        @keyframes course-pop {
          0% { transform: scale(.6); opacity: 0; }
          70% { transform: scale(1.04); opacity: 1; }
          100% { transform: scale(1); }
        }
        @media (prefers-reduced-motion: reduce) {
          .course-confetti { display: none; }
          .course-card { animation: none !important; }
        }
      `}</style>
      <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 backdrop-blur-sm" style={{ background: 'rgba(15,23,42,.45)' }}
        role="dialog" aria-modal="true" aria-labelledby="course-done-title" onClick={onClose}>
        <div className="course-confetti pointer-events-none fixed inset-0 overflow-hidden" aria-hidden>
          {pieces.map((c, i) => (
            <span key={i} style={{
              position: 'absolute', top: -20, left: `${c.left}%`, width: c.size, height: c.round ? c.size : c.size * 0.45,
              background: c.color, borderRadius: c.round ? '50%' : 2,
              animation: `course-fall ${c.duration}s cubic-bezier(.3,.6,.5,1) ${c.delay}s 2 both`,
              ['--drift' as string]: `${c.drift}vw`,
            }} />
          ))}
        </div>
        <div className="course-card relative w-full max-w-sm rounded-3xl p-6 text-center shadow-2xl"
          style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-main)', animation: 'course-pop .45s ease-out' }}
          onClick={(e) => e.stopPropagation()}>
          <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full" style={{ backgroundColor: 'var(--primary-light)' }}>
            <Trophy className="h-8 w-8" style={{ color: 'var(--primary)' }} />
          </div>
          <h2 id="course-done-title" className="text-lg font-bold">Course completed!</h2>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
            Well done — you finished <strong style={{ color: 'var(--text-primary)' }}>{title}</strong>. It is now in your training history.
          </p>
          <Button className="mt-4 w-full" variant="primary" onClick={onClose}>Thank you</Button>
        </div>
      </div>
    </>
  );
}
