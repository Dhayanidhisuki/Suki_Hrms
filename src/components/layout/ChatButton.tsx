'use client';

import { MessageCircle } from 'lucide-react';

/**
 * Topbar entry to Chat, sized and badged like the notification bell. Toggles
 * the docked ChatPanel; open state and the unread count (polled by
 * ChatMessageToaster) live in AppShell, so they survive navigation.
 */
export default function ChatButton({ open, unread, onToggle }: { open: boolean; unread: number; onToggle: () => void }) {
  const countText = unread > 99 ? '99+' : unread > 0 ? String(unread) : null;

  return (
    <button
      type="button"
      onClick={onToggle}
      title="Chat"
      aria-label={countText ? `Chat, ${unread} unread` : 'Chat'}
      aria-expanded={open}
      className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full border transition hover:bg-[color:var(--bg-hover)]"
      style={{
        borderColor: open ? 'var(--primary)' : 'var(--border-main)',
        color: open || countText ? 'var(--text-primary)' : 'var(--text-muted)',
      }}
    >
      <MessageCircle size={18} />
      {countText && (
        <span
          className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[10px] font-bold ring-2"
          style={{ background: 'var(--color-danger)', color: '#fff', ['--tw-ring-color' as string]: 'var(--bg-card)' }}
        >
          {countText}
        </span>
      )}
    </button>
  );
}
