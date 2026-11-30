'use client';

/**
 * What Pluto should say and how it should feel right now, from the signed-in
 * employee's own data. Read-only, and reuses three existing self-service
 * feeds (my-dashboard, my-approval-history, my-holidays) — no new API.
 *
 * Logins without an employee record (admins, HR-only) get the general tip.
 * The result is cached for five minutes so moving between pages does not
 * re-fetch.
 */

import { useEffect, useState } from 'react';
import type { RobotScreen } from './AssistantRobot';

export type PlutoMood = 'wave' | 'jump' | 'love' | 'surprised' | 'think' | 'happy' | 'dance';

export interface PlutoTip {
  text: string;
  /** Where clicking the bubble goes; absent = open the chat. */
  href?: string;
}

export interface PlutoStatus {
  tips: PlutoTip[];
  /** Reaction Pluto favours while this status holds. */
  mood: PlutoMood | null;
  /** Pluto holds a file while requests are waiting on someone. */
  carrying: boolean;
  /** Requests waiting on someone (0 when none or unknown). */
  pending: number;
  /** What the chest screen shows; absent = its usual dials. */
  screen?: RobotScreen;
  /** Party hat: the employee's birthday, or a holiday today. */
  hat?: boolean;
}

const GENERAL: PlutoStatus = {
  tips: [{ text: 'Ask me to open any page' }],
  mood: null,
  carrying: false,
  pending: 0,
};

/** Nothing to say until we know who is signed in and their data has loaded. */
const LOADING: PlutoStatus = { tips: [], mood: null, carrying: false, pending: 0 };

interface Viewer {
  employeeId: number | null;
  essServicesEnabled?: boolean;
  hrmsAttendancePunchEnabled?: boolean;
}

const TTL_MS = 5 * 60_000;
let cache: { key: string; at: number; status: PlutoStatus } | null = null;

const getJson = <T,>(url: string): Promise<T | null> =>
  fetch(url).then((r) => (r.ok ? (r.json() as Promise<T>) : null)).catch(() => null);

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

async function load(viewer: Viewer): Promise<PlutoStatus> {
  const now = new Date();
  const todayIso = now.toLocaleDateString('en-CA');
  const [dash, history, hol] = await Promise.all([
    getJson<{
      today: { inTime: string | null; outTime: string | null } | null;
      requests: Record<string, number>;
      profile?: { firstName?: string };
      birthdayToday?: boolean;
    }>(`/api/workforce/my-dashboard?year=${now.getFullYear()}&month=${now.getMonth() + 1}`),
    getJson<{ data: { moduleLabel: string; status: string; hrActionAt: string | null; managerActionAt: string | null }[] }>(
      '/api/workforce/my-approval-history',
    ),
    getJson<{ holidays: { date: string; name: string }[] }>(`/api/workforce/my-holidays?year=${now.getFullYear()}`),
  ]);

  const tips: PlutoTip[] = [];
  let mood: PlutoMood | null = null;
  let screen: RobotScreen | undefined;
  let hat = false;
  const services = viewer.essServicesEnabled !== false;

  // 1. A decision in the last two days is the best news to lead with.
  const recent = (history?.data ?? [])
    .filter((r) => r.status === 'approved' || r.status === 'rejected')
    .map((r) => ({ ...r, at: r.hrActionAt ?? r.managerActionAt }))
    .filter((r): r is typeof r & { at: string } => !!r.at && now.getTime() - new Date(r.at).getTime() < 48 * 3_600_000)
    .sort((a, b) => b.at.localeCompare(a.at))[0];
  if (recent) {
    const approved = recent.status === 'approved';
    tips.push({ text: `Your ${recent.moduleLabel} request was ${approved ? 'approved' : 'rejected'}`, href: '/ess/approval-history' });
    mood = approved ? 'happy' : 'surprised';
    screen = approved ? { kind: 'tick' } : { kind: 'cross' };
  }

  // 2. Requests still waiting on someone.
  // Same count as the Services overview: open rows in the history feed plus the
  // request types that feed does not list.
  const untracked = dash ? ['compOff', 'shiftChange', 'loan', 'encashment'].reduce((n, k) => n + (Number(dash.requests[k]) || 0), 0) : 0;
  const waiting = !dash
    ? 0
    : history
      ? history.data.filter((r) => /^pending/i.test(r.status)).length + untracked
      : Object.values(dash.requests).reduce((n, v) => n + (Number(v) || 0), 0);
  if (waiting > 0) {
    tips.push({ text: `${plural(waiting, 'request')} waiting for approval`, href: services ? '/ess/services' : '/ess/approval-history' });
    mood ??= 'think';
    // The pending count stays on the chest; a fresh decision only flashes in the bubble.
    screen = { kind: 'count', value: waiting };
  }

  // 3. Clock-in / clock-out nudge, only where the web punch is switched on.
  if (dash && viewer.hrmsAttendancePunchEnabled) {
    const hour = now.getHours();
    if (!dash.today?.inTime && hour >= 8 && hour < 12) {
      tips.push({ text: 'You have not clocked in yet today', href: '/ess/attendance-punch' });
    } else if (dash.today?.inTime && !dash.today.outTime && hour >= 18) {
      tips.push({ text: 'Remember to clock out', href: '/ess/attendance-punch' });
    }
  }

  // 4. Holidays: today, tomorrow, or coming up within a month.
  const next = (hol?.holidays ?? [])
    .filter((h) => h.date.slice(0, 10) >= todayIso)
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  if (next) {
    const days = Math.round((Date.parse(next.date.slice(0, 10)) - Date.parse(todayIso)) / 86_400_000);
    if (days === 0) {
      tips.unshift({ text: `Happy ${next.name}!`, href: '/ess/holiday-calendar' });
      mood = 'dance';
      hat = true;
      screen = { kind: 'party' };
    } else if (days <= 30) {
      tips.push({ text: days === 1 ? `${next.name} is tomorrow` : `${next.name} in ${days} days`, href: '/ess/holiday-calendar' });
    }
  }

  // 5. Birthday beats everything.
  if (dash?.birthdayToday) {
    const name = dash.profile?.firstName;
    tips.unshift({ text: name ? `Happy birthday, ${name}!` : 'Happy birthday!' });
    mood = 'dance';
    hat = true;
    screen = { kind: 'party' };
  }

  if (tips.length === 0) tips.push({ text: 'All caught up — nothing waiting on you' });
  return { tips, mood, carrying: waiting > 0, pending: waiting, screen, hat };
}

export function usePlutoStatus(viewer: Viewer | null): PlutoStatus {
  const [status, setStatus] = useState<PlutoStatus>(LOADING);
  const employeeId = viewer?.employeeId ?? null;

  useEffect(() => {
    if (!viewer || !employeeId) return;
    const key = String(employeeId);
    if (cache && cache.key === key && Date.now() - cache.at < TTL_MS) {
      const cached = cache.status;
      const id = requestAnimationFrame(() => setStatus(cached));
      return () => cancelAnimationFrame(id);
    }
    let cancelled = false;
    void load(viewer).then((s) => {
      cache = { key, at: Date.now(), status: s };
      if (!cancelled) setStatus(s);
    });
    return () => {
      cancelled = true;
    };
    // Re-read only when the signed-in employee changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employeeId]);

  if (!viewer) return LOADING;
  return employeeId ? status : GENERAL;
}
