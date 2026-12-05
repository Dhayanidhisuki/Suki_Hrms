/**
 * Pops a card at the bottom-right when a chat message arrives while the site
 * is open, and owns the unread poll that drives the Topbar chat badge.
 * Clicking a card opens the chat panel on that conversation. No popups while
 * the panel is open — the reader is already looking at chat.
 */

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { MessageCircle, Users, X } from 'lucide-react';
import { api, avatarColor, initials, type ChatGroupRow } from './chatApi';

// 60 s (was 10 s, 2026-12-05 — every open page was asking 6 times a minute);
// coming back to the tab checks at once.
const POLL_MS = 60_000;
const SHOW_MS = 8_000;
const MAX_SHOWN = 3;

interface Popup { key: string; groupId: number; title: string; sender: string; text: string; isGroup: boolean }

export default function ChatMessageToaster({ panelOpen, onUnread, onOpenGroup }: {
  panelOpen: boolean; onUnread: (total: number) => void; onOpenGroup: (groupId: number) => void;
}) {
  const [popups, setPopups] = useState<Popup[]>([]);
  // Latest message time already accounted for, per group. Seeded on the first
  // load so messages that were waiting before the page opened don't pop.
  const seenRef = useRef<Map<number, string> | null>(null);
  const lastTotalRef = useRef<number | null>(null);
  const panelOpenRef = useRef(panelOpen);
  const onUnreadRef = useRef(onUnread);
  useEffect(() => {
    panelOpenRef.current = panelOpen;
    onUnreadRef.current = onUnread;
  });

  useEffect(() => {
    let cancelled = false;

    const scanGroups = async () => {
      const { data } = await api<{ data: ChatGroupRow[] }>('/api/chat/groups');
      if (cancelled) return;
      const first = seenRef.current === null;
      const seen = seenRef.current ?? new Map<number, string>();
      const fresh: Popup[] = [];
      for (const g of data) {
        const m = g.lastMessage;
        if (!m) continue;
        const prev = seen.get(g.id);
        seen.set(g.id, m.at);
        if (first || m.mine || g.unread === 0 || (prev && m.at <= prev)) continue;
        const isGroup = g.kind === 'GROUP';
        fresh.push({ key: `${g.id}-${m.at}`, groupId: g.id, title: g.name ?? 'Chat', sender: m.sender, text: m.text, isGroup });
      }
      seenRef.current = seen;
      if (fresh.length && !panelOpenRef.current) setPopups((p) => [...fresh, ...p].slice(0, MAX_SHOWN));
    };

    const poll = async () => {
      try {
        const res = await fetch('/api/chat/unread');
        if (!res.ok || cancelled) return;
        const total: number = (await res.json())?.total ?? 0;
        if (cancelled) return;
        onUnreadRef.current(total);
        // Only walk the group list when something new may have arrived.
        if (seenRef.current === null || (lastTotalRef.current !== null && total > lastTotalRef.current)) await scanGroups();
        lastTotalRef.current = total;
      } catch {
        // Badge and popups just wait for the next poll.
      }
    };

    void poll();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void poll();
    }, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void poll();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // Opening the panel clears what is showing.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (panelOpen) setPopups([]);
  }, [panelOpen]);

  // Stable, so a card's auto-close timer is not restarted when another card arrives.
  const dismiss = useCallback((key: string) => setPopups((p) => p.filter((x) => x.key !== key)), []);

  if (popups.length === 0) return null;

  return (
    <div className="fixed bottom-24 right-4 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="polite">
      {popups.map((p) => (
        <ChatPopupCard key={p.key} popup={p} onDismiss={dismiss} onOpen={() => { dismiss(p.key); onOpenGroup(p.groupId); }} />
      ))}
    </div>
  );
}

function ChatPopupCard({ popup, onDismiss, onOpen }: { popup: Popup; onDismiss: (key: string) => void; onOpen: () => void }) {
  // Hovering holds the card; it closes itself SHOW_MS after the pointer leaves.
  const [hover, setHover] = useState(false);
  useEffect(() => {
    if (hover) return;
    const t = setTimeout(() => onDismiss(popup.key), SHOW_MS);
    return () => clearTimeout(t);
  }, [hover, onDismiss, popup.key]);

  const avatarName = popup.isGroup ? popup.title : popup.sender;
  return (
    <div
      role="status"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      className="chat-popup-in flex items-start gap-3 rounded-2xl border p-3 shadow-xl"
      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}
    >
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-start gap-3 text-left">
        <span className="relative shrink-0">
          <span
            className="grid h-10 w-10 place-items-center rounded-full text-sm font-bold text-white"
            style={{ backgroundColor: popup.isGroup ? 'var(--primary)' : avatarColor(avatarName) }}
          >
            {popup.isGroup ? <Users className="h-4 w-4" /> : initials(avatarName)}
          </span>
          <span
            className="absolute -bottom-0.5 -right-0.5 grid h-4 w-4 place-items-center rounded-full ring-2"
            style={{ backgroundColor: 'var(--color-info)', color: '#fff', ['--tw-ring-color' as string]: 'var(--bg-card)' }}
          >
            <MessageCircle size={9} strokeWidth={3} />
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-[var(--text-primary)]">{popup.isGroup ? popup.title : popup.sender}</span>
          <span className="mt-0.5 line-clamp-2 text-xs text-[var(--text-muted)]">
            {popup.isGroup && <span className="font-medium text-[var(--text-secondary)]">{popup.sender.split(' ')[0]}: </span>}
            {popup.text}
          </span>
          <span className="mt-1 block text-[10px] font-semibold text-[var(--primary)]">Click to reply</span>
        </span>
      </button>
      <button type="button" onClick={() => onDismiss(popup.key)} aria-label="Dismiss" className="rounded-lg p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]">
        <X size={14} />
      </button>
    </div>
  );
}
