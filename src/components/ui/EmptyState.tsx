'use client';

import { ReactNode } from 'react';
import AssistantRobot from '@/components/assistant/AssistantRobot';

interface EmptyStateProps {
  title: string;
  description?: string;
  icon?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
  /** Opt-in: show Pluto (the assistant mascot) instead of the icon. */
  mascot?: boolean;
}

const DefaultIcon = () => (
  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 8v13H3V8" />
    <path d="M1 3h22v5H1z" />
    <path d="M10 12h4" />
  </svg>
);

/** Friendly placeholder for empty tables/queues. */
export default function EmptyState({ title, description, icon, action, compact, mascot }: EmptyStateProps) {
  return (
    <div className={`flex flex-col items-center justify-center text-center ${compact ? 'py-6' : 'py-10'}`}>
      {mascot ? (
        <AssistantRobot quiet className={compact ? 'mb-1 h-20 w-20' : 'mb-2 h-28 w-28'} />
      ) : (
        <div
          className="mb-3 flex h-12 w-12 items-center justify-center rounded-full"
          style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
        >
          {icon ?? <DefaultIcon />}
        </div>
      )}
      <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
        {title}
      </p>
      {description && (
        <p className="mt-1 max-w-sm text-xs" style={{ color: 'var(--text-muted)' }}>
          {description}
        </p>
      )}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
