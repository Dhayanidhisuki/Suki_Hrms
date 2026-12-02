'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import { Check, Clock, X } from 'lucide-react';
import type { BadgeTone } from '@/components/ui';
import fx from './RequestProgress.module.css';

/**
 * Where a request stands in its approval chain, drawn from the fields the
 * approval-history feed already returns (`/api/workforce/my-approval-history`).
 * Presentational only — no fetching, no actions.
 */
export interface RequestProgressRow {
  status: string;
  appliedAt: string;
  managerActionBy: string | null;
  managerActionAt: string | null;
  managerRejectionReason: string | null;
  hrActionBy: string | null;
  hrActionAt: string | null;
  hrRejectionReason: string | null;
}

/** `stopped`: the request ended without a decision (withdrawn / cancelled). */
type StepState = 'done' | 'current' | 'todo' | 'rejected' | 'stopped';

export interface RequestStep {
  key: 'submitted' | 'manager' | 'final';
  label: string;
  state: StepState;
  /** Who acted and when, or what is being waited on. */
  detail: string | null;
}

export const REQUEST_STATUS_LABEL: Record<string, string> = {
  pending_manager: 'Pending Manager',
  pending_hr: 'Pending Approval',
  'pending approval': 'Pending Approval',
  pending: 'Pending',
  draft: 'Draft',
  returned: 'Returned for Changes',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
  revoked: 'Revoked by Admin',
};

export const REQUEST_STATUS_TONE: Record<string, BadgeTone> = {
  pending_manager: 'warning',
  pending_hr: 'info',
  'pending approval': 'info',
  pending: 'warning',
  draft: 'neutral',
  returned: 'warning',
  approved: 'success',
  rejected: 'danger',
  cancelled: 'neutral',
  revoked: 'danger',
};

const stamp = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : null;

const who = (name: string | null, at: string | null) => [stamp(at), name].filter(Boolean).join(' · ') || null;

/**
 * Submitted → Manager → Final approval. The manager step is left out when the
 * request went straight to the final approver (no manager action recorded and
 * it is no longer waiting on one), so a one-stage flow is not drawn as two.
 */
export function requestSteps(row: RequestProgressRow): RequestStep[] {
  // A draft has not gone to anyone yet.
  if (row.status === 'draft') {
    return [{ key: 'submitted', label: 'Not submitted yet', state: 'todo', detail: null }];
  }

  const steps: RequestStep[] = [
    { key: 'submitted', label: 'Submitted', state: 'done', detail: stamp(row.appliedAt) },
  ];

  const rejectedByManager = row.status === 'rejected' && !!row.managerRejectionReason && !row.hrActionAt;
  const managerActed = !!row.managerActionAt;

  if (row.status === 'pending_manager') {
    steps.push({ key: 'manager', label: 'Reporting manager', state: 'current', detail: 'Waiting for a decision' });
  } else if (rejectedByManager) {
    steps.push({ key: 'manager', label: 'Rejected by manager', state: 'rejected', detail: who(row.managerActionBy, row.managerActionAt) });
    return steps;
  } else if (managerActed) {
    steps.push({ key: 'manager', label: 'Approved by manager', state: 'done', detail: who(row.managerActionBy, row.managerActionAt) });
  }

  if (row.status === 'approved') {
    steps.push({ key: 'final', label: 'Approved', state: 'done', detail: who(row.hrActionBy, row.hrActionAt) });
  } else if (row.status === 'rejected') {
    steps.push({ key: 'final', label: 'Rejected', state: 'rejected', detail: who(row.hrActionBy, row.hrActionAt) });
  } else if (row.status === 'pending_manager') {
    steps.push({ key: 'final', label: 'Final approval', state: 'todo', detail: null });
  } else if (isOpenRequest(row.status)) {
    // pending_hr, and the workflow engine's own wording ("pending approval").
    steps.push({ key: 'final', label: 'Final approval', state: 'current', detail: 'Waiting for a decision' });
  } else if (row.status === 'cancelled') {
    steps.push({ key: 'final', label: 'Withdrawn', state: 'stopped', detail: 'Ended without a decision' });
  } else if (row.status === 'revoked') {
    // Was approved, then the Admin withdrew the approval.
    steps.push({ key: 'final', label: 'Approved, then revoked by Admin', state: 'rejected', detail: who(row.hrActionBy, row.hrActionAt) });
  }
  return steps;
}

/** Still waiting on someone — every status the feeds use for that starts with "pending". */
export function isOpenRequest(status: string): boolean {
  return /^pending/i.test(status);
}

const DOT: Record<StepState, { bg: string; fg: string; border: string }> = {
  done: { bg: 'var(--color-success)', fg: '#fff', border: 'var(--color-success)' },
  current: { bg: 'var(--bg-card)', fg: 'var(--color-warning)', border: 'var(--color-warning)' },
  rejected: { bg: 'var(--color-danger)', fg: '#fff', border: 'var(--color-danger)' },
  todo: { bg: 'var(--bg-subtle)', fg: 'var(--text-muted)', border: 'var(--border-main)' },
  stopped: { bg: 'var(--bg-subtle)', fg: 'var(--text-muted)', border: 'var(--border-main)' },
};

function StepDot({ state, size }: { state: StepState; size: number }) {
  const c = DOT[state];
  const icon = Math.round(size * 0.58);
  return (
    <span
      className="grid shrink-0 place-items-center rounded-full border-2"
      style={{ width: size, height: size, backgroundColor: c.bg, color: c.fg, borderColor: c.border }}
      aria-hidden
    >
      {state === 'done' && <Check style={{ width: icon, height: icon }} strokeWidth={3} />}
      {state === 'current' && <Clock style={{ width: icon, height: icon }} strokeWidth={2.5} />}
      {(state === 'rejected' || state === 'stopped') && <X style={{ width: icon, height: icon }} strokeWidth={3} />}
    </span>
  );
}

/**
 * Mini Pluto — the assistant mascot (components/assistant/AssistantRobot.tsx)
 * redrawn small for the track: same glossy dark shell, blue trim, goggle eyes
 * and antenna, with jointed legs and arms so it can run. The antenna light
 * takes the request's colour (blue on the way, green approved, red rejected).
 * All motion is CSS (RequestProgress.module.css).
 */
function Runner() {
  const leg = (cls: string) => (
    <g className={`${fx.thigh} ${cls}`}>
      <line x1="20" y1="30" x2="20" y2="37" className={fx.limb} />
      <g className={fx.shin}>
        <line x1="20" y1="37" x2="20" y2="43.6" className={fx.limb} />
        <path d="M19.2 44.6 H25" className={fx.foot} />
      </g>
    </g>
  );
  const arm = (cls: string) => (
    <g className={`${fx.upperArm} ${cls}`}>
      <line x1="20" y1="23" x2="20" y2="28" className={fx.armLine} />
      <g className={fx.foreArm}>
        <line x1="20" y1="28" x2="20" y2="32" className={fx.armLine} />
        <circle cx="20" cy="33.2" r="2.1" className={fx.hand} />
      </g>
    </g>
  );
  return (
    <svg className={fx.person} width="36" height="46" viewBox="2 -2 36 50" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <g className={fx.body}>
        <g className={fx.far}>
          {arm(fx.back)}
          {leg(fx.back)}
        </g>
        {/* body with chest panel */}
        <rect x="13" y="20" width="15" height="11.5" rx="4.2" className={fx.shell} />
        <rect x="16" y="22.6" width="9" height="5" rx="1.6" className={fx.panel} />
        {/* head: antenna, shell, visor band, ears, goggle eyes, mouth */}
        <g className={fx.headGroup}>
          <line x1="21" y1="3" x2="21" y2="0.4" className={fx.antennaStem} />
          <circle cx="21" cy="-0.2" r="1.9" className={fx.antenna} />
          <rect x="7.5" y="3" width="27" height="17.5" rx="7.5" className={fx.shell} />
          <path d="M8.2 11.2 q12.8 -4.4 25.6 0 v2.2 q-12.8 -4 -25.6 0 z" className={fx.visor} />
          <circle cx="7.4" cy="11.6" r="2" className={fx.ear} />
          <circle cx="34.6" cy="11.6" r="2" className={fx.ear} />
          {[16.2, 26.6].map((cx) => (
            <g key={cx}>
              <circle cx={cx} cy="10.8" r="5" className={fx.goggle} />
              <circle cx={cx} cy="10.8" r="3.6" fill="#fff" />
              <circle cx={cx + 1} cy="11.1" r="2.1" className={fx.pupil} />
              <circle cx={cx + 0.2} cy="10.2" r="0.75" fill="#fff" />
            </g>
          ))}
          <path d="M18.6 17 q2.8 2.2 5.6 0" className={fx.mouth} />
          <path d="M18.8 18.2 q2.6 -2 5.2 0" className={fx.mouthSad} />
        </g>
        {leg(fx.front)}
        {arm(fx.front)}
      </g>
    </svg>
  );
}

const STATION_COLOR: Record<StepState, string> = {
  done: 'var(--color-success)',
  current: 'var(--color-warning)',
  rejected: 'var(--color-danger)',
  stopped: 'var(--text-muted)',
  todo: 'var(--border-main)',
};

/**
 * How far along the rail the rider is, 0–100. Waiting on a step means the
 * rider is on the way to it (half-way from the previous station); a decided
 * request has arrived at its last station.
 */
function riderPosition(steps: RequestStep[]): number {
  const last = steps.length - 1;
  if (last <= 0) return 0;
  const waiting = steps.findIndex((s) => s.state === 'current');
  if (waiting > 0) return ((waiting - 0.5) / last) * 100;
  const reached = steps.reduce((at, s, i) => (s.state === 'todo' ? at : i), 0);
  return (reached / last) * 100;
}

/**
 * Compact 3D tracker for cards and list rows: a raised rail with a station
 * per approval step and mini Pluto, who runs in from "Submitted" to where the
 * request stands — still running while it waits, a hop when it is approved.
 */
export function RequestProgressInline({ row }: { row: RequestProgressRow }) {
  const steps = requestSteps(row);
  const last = Math.max(1, steps.length - 1);
  const target = riderPosition(steps);
  const final = steps[steps.length - 1]?.state;
  const mood = steps.some((s) => s.state === 'current') ? fx.riding : final === 'done' ? fx.arrived : final === 'rejected' || final === 'stopped' ? fx.stopped : '';

  // Start at the first station, then ride to the target once mounted.
  const [started, setStarted] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setStarted(true));
    return () => cancelAnimationFrame(id);
  }, []);

  return (
    <div>
      <div className={fx.wrap} style={{ '--p': started ? target : 0 } as CSSProperties}>
        <div className={fx.rail}>
          <span className={`${fx.fill} ${final === 'rejected' ? fx.rejected : ''}`} />
          {steps.map((s, i) => (
            <span
              key={s.key}
              className={`${fx.station} ${s.state === 'todo' ? fx.todo : ''} ${s.state === 'current' ? fx.current : ''}`}
              style={{ left: `${(i / last) * 100}%`, '--s': STATION_COLOR[s.state] } as CSSProperties}
              aria-hidden
            >
              {s.state === 'done' && <Check style={{ width: 11, height: 11 }} strokeWidth={3.5} />}
              {s.state === 'current' && <Clock style={{ width: 11, height: 11 }} strokeWidth={3} />}
              {(s.state === 'rejected' || s.state === 'stopped') && <X style={{ width: 11, height: 11 }} strokeWidth={3.5} />}
            </span>
          ))}
          <span className={`${fx.rider} ${mood}`} aria-hidden>
            <Runner />
          </span>
        </div>
      </div>
      <div className="mt-3 flex justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
        {steps.map((s) => (
          <span key={s.key} style={s.state === 'current' ? { color: 'var(--text-primary)', fontWeight: 600 } : undefined}>
            {s.key === 'submitted' ? 'Submitted' : s.key === 'manager' ? 'Manager' : 'Final'}
          </span>
        ))}
      </div>
      <span className="sr-only">
        {steps.map((s) => `${s.label}: ${s.state === 'done' ? 'done' : s.state === 'current' ? 'waiting' : s.state === 'todo' ? 'not started' : s.state}`).join(', ')}
      </span>
    </div>
  );
}

/** Full vertical tracker with who acted and when — for a detail panel. */
export function RequestProgressTimeline({ row }: { row: RequestProgressRow }) {
  const steps = requestSteps(row);
  return (
    <ol>
      {steps.map((s, i) => (
        <li key={s.key} className="relative flex gap-3 pb-5 last:pb-0">
          {i < steps.length - 1 && (
            <span
              className="absolute left-[13px] top-7 bottom-0 w-0.5"
              style={{ backgroundColor: s.state === 'done' ? 'var(--color-success)' : 'var(--border-main)' }}
              aria-hidden
            />
          )}
          <StepDot state={s.state} size={28} />
          <div className="min-w-0 pt-0.5">
            <p className="text-sm font-semibold" style={{ color: s.state === 'todo' ? 'var(--text-muted)' : 'var(--text-primary)' }}>
              {s.label}
            </p>
            {s.detail && (
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {s.detail}
              </p>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
