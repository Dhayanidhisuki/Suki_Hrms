/**
 * Chat as a right-side panel opened from the Topbar. On sm+ it is docked as a
 * column of the AppShell, so the page narrows beside it instead of being
 * covered and stays usable. Expanded (and always on a phone) it is a
 * full-screen view instead — docking a wide panel squeezed the page into an
 * unreadable strip. Modals (z-[60]) and the confirm dialog (z-50) still open
 * on top of it.
 */

'use client';

import { Suspense } from 'react';
import { Maximize2, MessageCircle, Minimize2, X } from 'lucide-react';
import ChatPage from './ChatPage';

/** Docked width — AppShell also uses it to keep the assistant launcher clear of the panel. */
export const CHAT_PANEL_WIDTH = '440px';

export default function ChatPanel({ open, expanded, openRequest, onToggleExpand, onClose }: {
  open: boolean; expanded: boolean; openRequest: { groupId: number; seq: number } | null; onToggleExpand: () => void; onClose: () => void;
}) {
  if (!open) return null;

  return (
    <aside
      role="complementary"
      aria-label="Chat"
      className={`fixed inset-0 z-[45] flex flex-col ${expanded ? '' : 'border-l sm:sticky sm:inset-auto sm:top-0 sm:z-auto sm:h-screen sm:w-[440px] sm:shrink-0'}`}
      style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-app)' }}
    >
      <header className="flex shrink-0 items-center gap-2 border-b px-4 py-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
        <span className="grid h-8 w-8 place-items-center rounded-full" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>
          <MessageCircle size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-bold text-[var(--text-primary)]">Chat</div>
          <div className="truncate text-[11px] text-[var(--text-muted)]">Team groups and direct messages</div>
        </div>
        <button
          type="button"
          onClick={onToggleExpand}
          title={expanded ? 'Exit full screen' : 'Full screen'}
          aria-label={expanded ? 'Exit full screen' : 'Full screen'}
          className="hidden rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] sm:block"
        >
          {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
        <button
          type="button"
          onClick={onClose}
          title="Close chat"
          aria-label="Close chat"
          className="rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <X size={18} />
        </button>
      </header>
      <div className={`min-h-0 w-full flex-1 p-3 ${expanded ? 'mx-auto max-w-[1400px] sm:p-5' : ''}`}>
        <Suspense fallback={null}>
          <ChatPage variant="panel" expanded={expanded} openRequest={openRequest} />
        </Suspense>
      </div>
    </aside>
  );
}
