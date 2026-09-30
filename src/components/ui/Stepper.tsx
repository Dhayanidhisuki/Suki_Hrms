'use client';

import { useEffect, useRef } from 'react';

export interface StepDef {
  key: string;
  label: string;
  /** Compact label used on narrow widths (below `sm`). Falls back to `label`. */
  short?: string;
  /** Count badge shown on steps that aren't the active one (e.g. field count). Omit to show none. */
  count?: number;
  /** Marks the step with a danger dot — e.g. it holds a field that failed validation. */
  hasError?: boolean;
}

interface StepperProps {
  steps: StepDef[];
  activeKey: string;
  /** Steps at or before this index are considered complete (get a checkmark once passed). */
  completedKeys: string[];
}

/**
 * Horizontal step indicator — pill for the active step, plain circle badge
 * for the rest, connected by a line. Scrolls horizontally when it doesn't
 * fit, keeping the active step in view. Purely presentational; step
 * navigation logic (validation, which step is active) lives in the page
 * that uses it.
 */
export default function Stepper({ steps, activeKey, completedKeys }: StepperProps) {
  const activeRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [activeKey]);

  return (
    <div className="-mx-1 overflow-x-auto px-1 pb-1">
      <div className="flex min-w-max items-center sm:min-w-full">
        {steps.map((step, i) => {
          const isActive = step.key === activeKey;
          const isComplete = completedKeys.includes(step.key);
          const showCount = !isActive && !isComplete && !step.hasError && step.count !== undefined;
          return (
            <div key={step.key} className="flex items-center" style={{ flex: i < steps.length - 1 ? 1 : undefined }}>
              <div
                ref={isActive ? activeRef : undefined}
                className="flex items-center gap-2 whitespace-nowrap rounded-full px-4 py-1.5 text-sm font-medium transition"
                style={
                  isActive
                    ? { backgroundColor: 'var(--primary)', color: 'var(--primary-foreground, #fff)' }
                    : isComplete
                    ? { backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }
                    : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }
                }
                aria-current={isActive ? 'step' : undefined}
              >
                {step.short ? (
                  <>
                    <span className="sm:hidden">{step.short}</span>
                    <span className="hidden sm:inline">{step.label}</span>
                  </>
                ) : (
                  <span>{step.label}</span>
                )}
                {step.hasError ? (
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: 'var(--color-danger)', boxShadow: isActive ? '0 0 0 2px rgba(255,255,255,0.7)' : undefined }}
                    title="This step has a field that needs attention"
                  />
                ) : isComplete && !isActive ? (
                  <span
                    className="flex h-4 w-4 items-center justify-center rounded-full text-[10px]"
                    style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-foreground, #fff)' }}
                    aria-hidden
                  >
                    ✓
                  </span>
                ) : showCount ? (
                  <span
                    className="flex h-4 w-4 items-center justify-center rounded-full text-[10px]"
                    style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }}
                    aria-hidden
                  >
                    {step.count}
                  </span>
                ) : isActive && step.count !== undefined ? (
                  <span
                    className="flex h-4 w-4 items-center justify-center rounded-full text-[10px]"
                    style={{ backgroundColor: 'rgba(255,255,255,0.25)', color: 'var(--primary-foreground, #fff)' }}
                    aria-hidden
                  >
                    {step.count}
                  </span>
                ) : null}
              </div>
              {i < steps.length - 1 && (
                <div className="mx-2 h-px min-w-[12px] flex-1" style={{ backgroundColor: 'var(--border-main)' }} aria-hidden />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
