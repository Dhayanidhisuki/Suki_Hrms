/**
 * How a notification looks, shared by the topbar bell and the Notifications
 * page so both read as one system: the module it came from (icon + colour),
 * a small outcome mark on the avatar's corner, and day grouping.
 */

'use client';

import {
  Bell, BookOpen, CalendarDays, Check, ClipboardCheck, Clock, FileText, Megaphone, MessageCircle, RotateCcw, UserCheck, Users, Wallet, X,
  type LucideIcon,
} from 'lucide-react';
import type { InAppNotification } from '@/lib/notificationMeta';

export type NotificationCategory = {
  key: string;
  label: string;
  /** eventCode prefixes; first match wins, so longer / more specific ones go first. */
  prefixes: string[];
  icon: LucideIcon;
  color: string;
};

export const NOTIFICATION_CATEGORIES: NotificationCategory[] = [
  { key: 'leave', label: 'Leave', prefixes: ['LEAVE_', 'COMP_OFF_'], icon: CalendarDays, color: '#0ea5e9' },
  { key: 'attendance', label: 'Attendance', prefixes: ['PERMISSION_', 'MISPUNCH_', 'OT_', 'SHIFT_CHANGE_', 'WFH_', 'ON_DUTY_', 'ATTENDANCE_'], icon: Clock, color: '#8b5cf6' },
  { key: 'approvals', label: 'Approvals', prefixes: ['WF_'], icon: ClipboardCheck, color: '#f97316' },
  { key: 'visitor', label: 'Visitor & Gate', prefixes: ['VISITOR_', 'GNR_', 'GATE_'], icon: UserCheck, color: '#14b8a6' },
  { key: 'document', label: 'Documents', prefixes: ['DOCUMENT_'], icon: FileText, color: '#64748b' },
  {
    key: 'training',
    label: 'Training',
    prefixes: ['TNA_', 'NOMINATION_', 'TRAINING_', 'CERT_', 'INDUCTION_', 'EFFECTIVENESS_', 'FEEDBACK_', 'PLAN_', 'EXTERNAL_'],
    icon: BookOpen,
    color: '#ec4899',
  },
  { key: 'payroll', label: 'Payroll & F&F', prefixes: ['PAYSLIP_', 'PAYROLL_', 'LOAN_', 'ADVANCE_', 'SALARY_', 'FNF_'], icon: Wallet, color: '#22c55e' },
  { key: 'announcement', label: 'Announcements', prefixes: ['ANNOUNCEMENT_'], icon: Megaphone, color: '#f59e0b' },
  { key: 'people', label: 'People', prefixes: ['EMPLOYEE_', 'INTERVIEW_', 'CANDIDATE_'], icon: Users, color: '#6366f1' },
  { key: 'chat', label: 'Chat', prefixes: ['CHAT_'], icon: MessageCircle, color: '#0891b2' },
];

export const OTHER_CATEGORY: NotificationCategory = { key: 'other', label: 'Other', prefixes: [], icon: Bell, color: '#94a3b8' };

export const categoryOf = (code: string): NotificationCategory =>
  NOTIFICATION_CATEGORIES.find((c) => c.prefixes.some((p) => code.startsWith(p))) ?? OTHER_CATEGORY;

/** The outcome an event code carries, for the avatar's corner mark. */
export function statusMark(code: string): { icon: LucideIcon; color: string; label: string } | null {
  if (code.endsWith('_APPROVED') || code.endsWith('_AUTHORIZED') || code.endsWith('_RESOLVED') || code.endsWith('_VERIFIED')) {
    return { icon: Check, color: 'var(--color-success)', label: 'Approved' };
  }
  if (code.endsWith('_REJECTED')) return { icon: X, color: 'var(--color-danger)', label: 'Rejected' };
  if (code.endsWith('_RETURNED') || code.endsWith('_RESUBMISSION_REQUESTED')) return { icon: RotateCcw, color: 'var(--color-warning)', label: 'Returned' };
  if (code.endsWith('_SUBMITTED') || code.endsWith('_CONFLICT') || code.endsWith('_OVERDUE') || code.endsWith('_UPLOADED')) {
    return { icon: Clock, color: 'var(--color-warning)', label: 'Waiting' };
  }
  return null;
}

/** Module avatar with the outcome mark on its corner. */
export function NotificationAvatar({ code, size = 40 }: { code: string; size?: number }) {
  const cat = categoryOf(code);
  const mark = statusMark(code);
  const CatIcon = cat.icon;
  return (
    <span className="relative shrink-0" title={mark ? `${cat.label} · ${mark.label}` : cat.label}>
      <span
        className="grid place-items-center rounded-xl"
        style={{ width: size, height: size, backgroundColor: `color-mix(in srgb, ${cat.color} 15%, transparent)`, color: cat.color }}
      >
        <CatIcon size={Math.round(size * 0.45)} />
      </span>
      {mark && (
        <span
          className="absolute -bottom-1 -right-1 grid h-[18px] w-[18px] place-items-center rounded-full ring-2"
          style={{ backgroundColor: mark.color, color: '#fff', ['--tw-ring-color' as string]: 'var(--bg-card)' }}
        >
          <mark.icon size={10} strokeWidth={3} />
        </span>
      )}
    </span>
  );
}

/** "Today", "Yesterday", else e.g. "Thu, 29 Oct 2026" — the heading of a day's group. */
export function dayLabel(iso: string): string {
  const d = new Date(iso);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(new Date()) - start(d)) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

/** Rows grouped by local day, in the order given (newest first from the API). */
export function groupByDay(rows: InAppNotification[]): Array<[string, InAppNotification[]]> {
  const m = new Map<string, InAppNotification[]>();
  for (const n of rows) {
    const k = dayLabel(n.createdAt);
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(n);
  }
  return Array.from(m.entries());
}
