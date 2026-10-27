/** Client-side types and fetch helpers for ESS > Chat (/api/chat/*). */

export interface ChatMe { userId: number; employeeId: number | null; canCreateGroups: boolean; canModerate: boolean }

export interface ChatPersonOpt { userId: number; employeeId: number | null; name: string; code: string | null; department: string | null; isHr: boolean; isMyReport: boolean }

export interface ChatGroupRow {
  id: number;
  kind: 'GROUP' | 'DIRECT';
  name: string | null;
  description: string | null;
  isArchived: boolean;
  memberCount: number;
  isMember: boolean;
  myRole: string | null;
  unread: number;
  lastMessageAt: string | null;
  lastMessage: { sender: string; text: string; mine: boolean; at: string } | null;
}

export interface ChatMember { userId: number; role: string; lastReadAt: string | null; name: string; code: string | null; department: string | null; isHr: boolean; removable: boolean }

export interface ChatGroupDetail {
  id: number;
  kind: 'GROUP' | 'DIRECT';
  name: string | null;
  description: string | null;
  isArchived: boolean;
  createdAt: string;
  createdBy: { userId: number; name: string } | null;
  canAdmin: boolean;
  /** Company Admin only — permanent delete. */
  canDelete?: boolean;
  isMember: boolean;
  myUserId: number;
  hrSeesAll: boolean;
  members: ChatMember[];
}

export interface ChatMessageRow {
  id: number;
  senderUserId: number;
  senderName: string;
  mine: boolean;
  body: string | null;
  attachment: { url: string; name: string | null; type: string | null; size: number | null } | null;
  editedAt: string | null;
  deleted: boolean;
  createdAt: string;
}

export interface MessagesPage { messages: ChatMessageRow[]; reads: { userId: number; lastReadAt: string | null }[]; hasMore: boolean }

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error ?? `Request failed (${res.status})`);
  return json as T;
}

export const jsonInit = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?';

/** Stable pastel per name for avatars. */
export function avatarColor(seed: string) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h} 55% 45%)`;
}

export function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

export function fmtListTime(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return fmtTime(iso);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

export function dayLabel(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}

export const fmtBytes = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

export const MAX_ATTACHMENT = 5 * 1024 * 1024;
export const ACCEPT_ATTACHMENT = 'image/jpeg,image/png,image/webp,application/pdf';
