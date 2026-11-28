/**
 * Pluto as the course guide (Online Learning BRD §6 "Pluto as guide"): one
 * short message and at most one highlighted button for the next step. It is
 * shown between steps only — never over a playing video or an open test.
 * The numbers in its messages come from the lesson settings.
 */

'use client';

import AssistantRobot from '@/components/assistant/AssistantRobot';
import { Button } from '@/components/ui';
import './learning.css';

interface Props {
  message: string;
  /** Smaller second line (e.g. the score). */
  detail?: string;
  actionLabel?: string;
  onAction?: () => void;
  tone?: 'info' | 'success' | 'warning';
}

const BORDER = { info: 'var(--primary)', success: 'var(--color-success)', warning: 'var(--color-warning)' };

export default function PlutoGuide({ message, detail, actionLabel, onAction, tone = 'info' }: Props) {
  return (
    <div className="learn-enter flex items-center gap-3 rounded-2xl border-2 p-3" style={{ borderColor: BORDER[tone], backgroundColor: 'var(--bg-card)' }} role="status">
      <div className="relative h-14 w-14 shrink-0" aria-hidden>
        <AssistantRobot className="h-full w-full" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold leading-snug">{message}</p>
        {detail && <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>{detail}</p>}
      </div>
      {actionLabel && onAction && (
        <Button variant="primary" className="learn-press shrink-0 rounded-xl" onClick={onAction}>{actionLabel}</Button>
      )}
    </div>
  );
}
