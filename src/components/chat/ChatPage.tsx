/**
 * ESS > Chat — list of groups and direct chats on the left, the open
 * conversation on the right (one pane at a time on a phone). Polls the open
 * conversation every few seconds and the list every 10 s; the server
 * decides who sees what (src/lib/chat.ts).
 */

'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Button, EmptyState, FilePreviewModal, PageHeader, Spinner, useConfirm, useToast } from '@/components/ui';
import { ArrowLeft, Check, Eye, FileText, Info, MessageSquarePlus, Paperclip, Pencil, Plus, Search, Send, Trash2, Users, X } from 'lucide-react';
import { GroupInfoModal, NewDirectModal, NewGroupModal } from './ChatModals';
import {
  ACCEPT_ATTACHMENT, MAX_ATTACHMENT, api, avatarColor, dayLabel, fmtBytes, fmtListTime, fmtTime, initials, jsonInit,
  type ChatGroupRow, type ChatMe, type ChatMessageRow, type MessagesPage,
} from './chatApi';

const MESSAGE_POLL_MS = 4000;
const LIST_POLL_MS = 10000;
const EDIT_WINDOW_MS = 5 * 60 * 1000;

/**
 * `page` is the /ess/chat route (selection in the URL so notification links
 * open a thread). `panel` is the Topbar side panel: selection is local so the
 * page underneath keeps its URL, and it shows one pane at a time unless
 * `expanded` gives it room for both.
 */
export default function ChatPage({ variant = 'page', expanded = false, openRequest = null }: {
  variant?: 'page' | 'panel';
  expanded?: boolean;
  /** Panel only: open this conversation (a chat popup was clicked). `seq` makes a repeat click on the same chat count. */
  openRequest?: { groupId: number; seq: number } | null;
} = {}) {
  const toast = useToast();
  const { confirm } = useConfirm();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const isPanel = variant === 'panel';
  const [panelSelectedId, setPanelSelectedId] = useState<number | null>(openRequest?.groupId ?? null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- following an outside request, not derived state
    if (openRequest) setPanelSelectedId(openRequest.groupId);
  }, [openRequest]);
  const selectedId = isPanel ? panelSelectedId : Number(params.get('g')) || null;
  const select = useCallback((id: number | null) => {
    if (isPanel) setPanelSelectedId(id);
    else router.replace(id ? `${pathname}?g=${id}` : pathname, { scroll: false });
  }, [isPanel, router, pathname]);

  const [me, setMe] = useState<ChatMe | null | undefined>(undefined);
  const [groups, setGroups] = useState<ChatGroupRow[] | null>(null);
  const [filter, setFilter] = useState('');
  const [newGroup, setNewGroup] = useState(false);
  const [newDirect, setNewDirect] = useState(false);
  const [info, setInfo] = useState(false);

  useEffect(() => {
    api<ChatMe>('/api/chat/me').then(setMe).catch(() => setMe(null));
  }, []);

  const loadGroups = useCallback(async () => {
    try {
      const j = await api<{ data: ChatGroupRow[] }>('/api/chat/groups');
      setGroups(j.data);
    } catch {
      setGroups((g) => g ?? []);
    }
  }, []);
  useEffect(() => {
    if (me === undefined || me === null) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-then-set, not a synchronous setState
    void loadGroups();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void loadGroups(); }, LIST_POLL_MS);
    return () => clearInterval(t);
  }, [me, loadGroups]);

  const selected = groups?.find((g) => g.id === selectedId) ?? null;
  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (groups ?? []).filter((g) => !q || (g.name ?? '').toLowerCase().includes(q) || (g.lastMessage?.text ?? '').toLowerCase().includes(q));
  }, [groups, filter]);

  if (me === undefined) return <div className="flex justify-center py-16"><Spinner /></div>;
  if (me === null) {
    return (
      <div className="space-y-4">
        {!isPanel && <PageHeader eyebrow="Self Service" title="Chat" />}
        <EmptyState title="Chat is not available for this login" description="Chat works for company logins — sign in with your employee or HR account." />
      </div>
    );
  }

  const actions = (
    <>
      <Button size="sm" variant="secondary" onClick={() => setNewDirect(true)}><MessageSquarePlus className="mr-1 h-4 w-4" />New message</Button>
      {me.canCreateGroups && <Button size="sm" variant="primary" onClick={() => setNewGroup(true)}><Plus className="mr-1 h-4 w-4" />New group</Button>}
    </>
  );
  // Which pane shows: the page splits at lg+, the panel only when expanded —
  // otherwise one pane at a time, phone style. Literal class names so
  // Tailwind sees them.
  const layout = !isPanel
    ? { grid: 'lg:grid-cols-[320px_minmax(0,1fr)]', list: selectedId ? 'hidden lg:flex' : 'flex', conv: selectedId ? 'flex' : 'hidden lg:flex', back: 'lg:hidden' }
    : expanded
      ? { grid: 'grid-cols-[360px_minmax(0,1fr)]', list: 'flex', conv: 'flex', back: 'hidden' }
      : { grid: '', list: selectedId ? 'hidden' : 'flex', conv: selectedId ? 'flex' : 'hidden', back: '' };

  return (
    <div className={isPanel ? 'flex h-full min-h-0 flex-col gap-3' : 'space-y-4'}>
      {isPanel ? (
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">{actions}</div>
      ) : (
        <PageHeader
          eyebrow="Self Service"
          title="Chat"
          description="Team groups and direct messages. You only see the chats you are part of."
          actions={actions}
        />
      )}

      <div
        className={`grid gap-4 ${layout.grid} ${isPanel ? 'min-h-0 flex-1' : ''}`}
        style={isPanel ? undefined : { height: 'calc(100vh - 230px)', minHeight: 480 }}
      >
        {/* Conversation list */}
        <section className={`min-h-0 flex-col overflow-hidden rounded-2xl border ${layout.list}`} style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          <div className="border-b p-3" style={{ borderColor: 'var(--border-main)' }}>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input className="form-control h-9 w-full pl-8" placeholder="Search chats…" value={filter} onChange={(e) => setFilter(e.target.value)} />
            </div>
          </div>
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
            {groups === null ? (
              <div className="flex justify-center py-10"><Spinner /></div>
            ) : visible.length === 0 ? (
              <div className="px-4 py-10 text-center text-sm text-[var(--text-muted)]">
                {groups.length === 0 ? (me.canCreateGroups ? 'No chats yet — create a group or start a message.' : 'No chats yet. Your manager or HR can add you to a group, or start a message.') : 'No chats match.'}
              </div>
            ) : (
              visible.map((g) => <GroupRow key={g.id} g={g} active={g.id === selectedId} onClick={() => select(g.id)} />)
            )}
          </div>
        </section>

        {/* Conversation */}
        <section className={`min-h-0 flex-col overflow-hidden rounded-2xl border ${layout.conv}`} style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          {!selectedId ? (
            <div className="flex flex-1 items-center justify-center p-8">
              <EmptyState title="Pick a chat" description="Choose a group or a person on the left, or start a new one." />
            </div>
          ) : (
            <Conversation
              key={selectedId}
              groupId={selectedId}
              summary={selected}
              onBack={() => select(null)}
              backClass={layout.back}
              onInfo={() => setInfo(true)}
              onActivity={loadGroups}
              confirm={confirm}
              toast={toast}
            />
          )}
        </section>
      </div>

      <NewGroupModal open={newGroup} onClose={() => setNewGroup(false)} onCreated={(id) => { void loadGroups(); select(id); }} />
      <NewDirectModal open={newDirect} onClose={() => setNewDirect(false)} onOpened={(id) => { void loadGroups(); select(id); }} />
      <GroupInfoModal groupId={selectedId} open={info} onClose={() => setInfo(false)} onChanged={loadGroups} onLeft={() => { select(null); void loadGroups(); }} />
    </div>
  );
}

function GroupRow({ g, active, onClick }: { g: ChatGroupRow; active: boolean; onClick: () => void }) {
  const name = g.name ?? 'Chat';
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 border-b px-3 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
      style={{ borderColor: 'var(--border-main)', backgroundColor: active ? 'var(--primary-light)' : undefined }}
    >
      <span className="relative grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-bold text-white" style={{ backgroundColor: g.kind === 'DIRECT' ? avatarColor(name) : 'var(--primary)' }}>
        {g.kind === 'DIRECT' ? initials(name) : <Users className="h-5 w-5" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className={`truncate text-sm ${g.unread ? 'font-bold' : 'font-medium'}`} style={{ color: 'var(--text-primary)' }}>{name}</span>
          {g.lastMessage && <span className="shrink-0 text-[10px]" style={{ color: g.unread ? 'var(--primary)' : 'var(--text-muted)' }}>{fmtListTime(g.lastMessage.at)}</span>}
        </span>
        <span className="flex items-center justify-between gap-2">
          <span className={`truncate text-xs ${g.unread ? 'font-semibold text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`}>
            {g.lastMessage ? `${g.lastMessage.mine ? 'You' : g.kind === 'GROUP' ? g.lastMessage.sender.split(' ')[0] : ''}${g.lastMessage.mine || g.kind === 'GROUP' ? ': ' : ''}${g.lastMessage.text}` : g.kind === 'GROUP' ? `${g.memberCount} members` : 'Say hello'}
          </span>
          {g.unread > 0 && <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full px-1.5 text-[10px] font-bold text-white" style={{ backgroundColor: 'var(--primary)' }}>{g.unread > 99 ? '99+' : g.unread}</span>}
          {g.isArchived && <span className="text-[10px] text-[var(--text-muted)]">archived</span>}
        </span>
      </span>
    </button>
  );
}

type ConfirmFn = ReturnType<typeof useConfirm>['confirm'];
type ToastApi = ReturnType<typeof useToast>;

function Conversation({ groupId, summary, onBack, backClass, onInfo, onActivity, confirm, toast }: {
  groupId: number; summary: ChatGroupRow | null; onBack: () => void; backClass: string; onInfo: () => void; onActivity: () => void; confirm: ConfirmFn; toast: ToastApi;
}) {
  const [messages, setMessages] = useState<ChatMessageRow[] | null>(null);
  const [reads, setReads] = useState<{ userId: number; lastReadAt: string | null }[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [editing, setEditing] = useState<{ id: number; body: string } | null>(null);
  const [previewAttachment, setPreviewAttachment] = useState<ChatMessageRow['attachment']>(null);
  // The chat was deleted, or this login was removed from it (e.g. an old
  // notification link) — show that plainly instead of an error toast.
  const [gone, setGone] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const stickToBottom = useRef(true);

  const scrollToBottom = () => { const el = listRef.current; if (el) el.scrollTop = el.scrollHeight; };

  // Initial page, then poll for newer messages.
  useEffect(() => {
    let cancelled = false;
    let isGone = false;
    let lastId = 0;
    const first = async () => {
      try {
        const p = await api<MessagesPage>(`/api/chat/groups/${groupId}/messages`);
        if (cancelled) return;
        setMessages(p.messages); setReads(p.reads); setHasMore(p.hasMore);
        lastId = p.messages.at(-1)?.id ?? 0;
        requestAnimationFrame(scrollToBottom);
        onActivity();
      } catch (e) {
        if (cancelled) return;
        setMessages([]);
        if (e instanceof Error && e.message === 'Not found') { isGone = true; setGone(true); }
        else toast.error(e instanceof Error ? e.message : 'Could not load messages');
      }
    };
    const poll = async () => {
      if (isGone || document.visibilityState !== 'visible') return;
      try {
        const p = await api<MessagesPage>(`/api/chat/groups/${groupId}/messages?after=${lastId}`);
        if (cancelled) return;
        setReads(p.reads);
        if (p.messages.length) {
          lastId = p.messages.at(-1)!.id;
          setMessages((m) => [...(m ?? []), ...p.messages]);
          if (stickToBottom.current) requestAnimationFrame(scrollToBottom);
          onActivity();
        }
      } catch { /* next tick */ }
    };
    void first();
    const t = setInterval(poll, MESSAGE_POLL_MS);
    return () => { cancelled = true; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId]);

  // Edits / deletes by others, and "seen by": refresh the visible page occasionally.
  const refreshVisible = useCallback(async () => {
    const first = messages?.[0]?.id;
    if (!first) return;
    try {
      const p = await api<MessagesPage>(`/api/chat/groups/${groupId}/messages?after=${first - 1}&limit=200`);
      setMessages(p.messages); setReads(p.reads);
    } catch { /* ignore */ }
  }, [groupId, messages]);

  const loadMore = async () => {
    const firstId = messages?.[0]?.id;
    if (!firstId || loadingMore) return;
    setLoadingMore(true);
    const el = listRef.current; const prevH = el?.scrollHeight ?? 0;
    try {
      const p = await api<MessagesPage>(`/api/chat/groups/${groupId}/messages?before=${firstId}`);
      setMessages((m) => [...p.messages, ...(m ?? [])]); setHasMore(p.hasMore);
      requestAnimationFrame(() => { if (el) el.scrollTop = el.scrollHeight - prevH; });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not load earlier messages');
    } finally { setLoadingMore(false); }
  };

  const pickFile = (f: File | null) => {
    if (!f) return setFile(null);
    if (!ACCEPT_ATTACHMENT.split(',').includes(f.type)) return toast.error('Only images (JPG, PNG, WebP) and PDF files can be attached');
    if (f.size > MAX_ATTACHMENT) return toast.error('Attachments are limited to 5 MB');
    setFile(f);
  };

  const send = async () => {
    const body = text.trim();
    if ((!body && !file) || sending) return;
    setSending(true);
    try {
      if (file) {
        const fd = new FormData(); fd.set('body', body); fd.set('file', file);
        await api(`/api/chat/groups/${groupId}/messages`, { method: 'POST', body: fd });
      } else {
        await api(`/api/chat/groups/${groupId}/messages`, jsonInit('POST', { body }));
      }
      setText(''); setFile(null); if (fileRef.current) fileRef.current.value = '';
      stickToBottom.current = true;
      // Pull the new message in straight away instead of waiting for the poll.
      const lastId = messages?.at(-1)?.id ?? 0;
      const p = await api<MessagesPage>(`/api/chat/groups/${groupId}/messages?after=${lastId}`);
      setMessages((m) => [...(m ?? []), ...p.messages]); setReads(p.reads);
      requestAnimationFrame(scrollToBottom);
      onActivity();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not send');
    } finally { setSending(false); }
  };

  const saveEdit = async () => {
    if (!editing) return;
    const body = editing.body.trim();
    if (!body) return;
    try {
      await api(`/api/chat/messages/${editing.id}`, jsonInit('PATCH', { body }));
      setEditing(null);
      await refreshVisible();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not edit'); }
  };
  const remove = async (m: ChatMessageRow) => {
    if (!(await confirm({ title: 'Delete message', message: 'The message will show as deleted for everyone.', confirmLabel: 'Delete', tone: 'danger' }))) return;
    try {
      await api(`/api/chat/messages/${m.id}`, { method: 'DELETE' });
      await refreshVisible(); onActivity();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not delete'); }
  };

  const lastMineId = useMemo(() => [...(messages ?? [])].reverse().find((m) => m.mine && !m.deleted)?.id ?? null, [messages]);
  const seenCount = (m: ChatMessageRow) => reads.filter((r) => r.lastReadAt && new Date(r.lastReadAt) >= new Date(m.createdAt)).length;
  const name = summary?.name ?? 'Chat';
  const isGroup = (summary?.kind ?? 'GROUP') === 'GROUP';
  const archived = !!summary?.isArchived;

  if (gone) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8">
        <EmptyState title="This chat is no longer available" description="It may have been deleted, or you are no longer a member." />
        <Button size="sm" variant="secondary" onClick={onBack}><ArrowLeft className="mr-1 h-4 w-4" />Back to chats</Button>
      </div>
    );
  }

  return (
    <>
      <header className="flex items-center gap-3 border-b px-3 py-2.5" style={{ borderColor: 'var(--border-main)' }}>
        <button type="button" onClick={onBack} className={`rounded-lg p-1.5 hover:bg-[var(--bg-hover)] ${backClass}`} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-bold text-white" style={{ backgroundColor: isGroup ? 'var(--primary)' : avatarColor(name) }}>
          {isGroup ? <Users className="h-4 w-4" /> : initials(name)}
        </span>
        <button type="button" onClick={onInfo} className="min-w-0 flex-1 text-left">
          <div className="truncate text-sm font-semibold text-[var(--text-primary)]">{name}</div>
          <div className="truncate text-[11px] text-[var(--text-muted)]">{isGroup ? `${summary?.memberCount ?? ''} members · HR included` : 'Direct message'}{archived ? ' · archived' : ''}</div>
        </button>
        <button type="button" onClick={onInfo} title="Chat info" className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"><Info className="h-5 w-5" /></button>
      </header>

      <div
        ref={listRef}
        onScroll={(e) => { const el = e.currentTarget; stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}
        className="scroll-thin min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-3"
        style={{ backgroundColor: 'var(--bg-subtle)' }}
      >
        {messages === null ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <>
            {hasMore && (
              <div className="pb-2 text-center">
                <Button size="sm" variant="ghost" onClick={loadMore} disabled={loadingMore}>{loadingMore ? 'Loading…' : 'Load earlier messages'}</Button>
              </div>
            )}
            {messages.length === 0 && <div className="py-10 text-center text-sm text-[var(--text-muted)]">No messages yet — say hello.</div>}
            {messages.map((m, i) => {
              const prev = messages[i - 1];
              const newDay = !prev || dayLabel(prev.createdAt) !== dayLabel(m.createdAt);
              const showSender = isGroup && !m.mine && (!prev || prev.senderUserId !== m.senderUserId || newDay);
              const canEdit = m.mine && !m.deleted && !!m.body && Date.now() - new Date(m.createdAt).getTime() < EDIT_WINDOW_MS;
              return (
                <div key={m.id}>
                  {newDay && (
                    <div className="my-3 flex items-center gap-3 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                      <span className="h-px flex-1" style={{ backgroundColor: 'var(--border-main)' }} />{dayLabel(m.createdAt)}<span className="h-px flex-1" style={{ backgroundColor: 'var(--border-main)' }} />
                    </div>
                  )}
                  <div className={`group flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
                    <div className={`relative max-w-[78%] rounded-2xl px-3 py-2 text-sm shadow-sm ${m.mine ? 'rounded-br-md text-white' : 'rounded-bl-md'}`} style={{ backgroundColor: m.mine ? 'var(--primary)' : 'var(--bg-card)', color: m.mine ? '#fff' : 'var(--text-primary)' }}>
                      {showSender && <div className="mb-0.5 text-[11px] font-semibold" style={{ color: avatarColor(m.senderName) }}>{m.senderName}</div>}
                      {m.deleted ? (
                        <span className="italic opacity-70">Message deleted</span>
                      ) : editing?.id === m.id ? (
                        <div className="min-w-[220px]">
                          <textarea className="form-control w-full text-sm text-[var(--text-primary)]" rows={2} value={editing.body} onChange={(e) => setEditing({ id: m.id, body: e.target.value })} autoFocus />
                          <div className="mt-1 flex justify-end gap-1">
                            <button type="button" onClick={() => setEditing(null)} className="rounded-md bg-black/20 p-1" title="Cancel"><X className="h-3.5 w-3.5" /></button>
                            <button type="button" onClick={saveEdit} className="rounded-md bg-black/20 p-1" title="Save"><Check className="h-3.5 w-3.5" /></button>
                          </div>
                        </div>
                      ) : (
                        <>
                          {m.attachment && (
                            m.attachment.type?.startsWith('image/') ? (
                              <a href={m.attachment.url} target="_blank" rel="noopener noreferrer" className="mb-1 block">
                                {/* eslint-disable-next-line @next/next/no-img-element -- chat attachment from the uploads route */}
                                <img src={m.attachment.url} alt={m.attachment.name ?? 'image'} className="max-h-64 max-w-full rounded-lg object-contain" />
                              </a>
                            ) : (
                              <a href={m.attachment.url} target="_blank" rel="noopener noreferrer" className="mb-1 flex items-center gap-2 rounded-lg px-2 py-1.5" style={{ backgroundColor: m.mine ? 'rgba(255,255,255,0.15)' : 'var(--bg-subtle)' }}>
                                <FileText className="h-5 w-5 shrink-0" />
                                <span className="min-w-0"><span className="block truncate text-xs font-semibold">{m.attachment.name}</span>{m.attachment.size != null && <span className="block text-[10px] opacity-75">PDF · {fmtBytes(m.attachment.size)}</span>}</span>
                              </a>
                            )
                          )}
                          {m.attachment && (
                            <button
                              type="button"
                              onClick={() => setPreviewAttachment(m.attachment)}
                              className="mb-1 inline-flex items-center gap-1 text-[11px] font-semibold underline-offset-2 hover:underline"
                            >
                              <Eye className="h-3 w-3" /> Preview
                            </button>
                          )}
                          {m.body && <div className="whitespace-pre-wrap break-words">{m.body}</div>}
                        </>
                      )}
                      <div className={`mt-0.5 flex items-center justify-end gap-1 text-[10px] ${m.mine ? 'text-white/75' : 'text-[var(--text-muted)]'}`}>
                        {m.editedAt && !m.deleted && <span>edited ·</span>}
                        <span>{fmtTime(m.createdAt)}</span>
                        {m.mine && !m.deleted && m.id === lastMineId && <span>· seen by {seenCount(m)}</span>}
                      </div>
                      {m.mine && !m.deleted && editing?.id !== m.id && (
                        <div className="absolute -left-14 top-1 hidden gap-1 group-hover:flex">
                          {canEdit && <button type="button" title="Edit (within 5 min)" onClick={() => setEditing({ id: m.id, body: m.body ?? '' })} className="rounded-md border bg-[var(--bg-card)] p-1 text-[var(--text-muted)] hover:text-[var(--primary)]" style={{ borderColor: 'var(--border-main)' }}><Pencil className="h-3.5 w-3.5" /></button>}
                          <button type="button" title="Delete" onClick={() => remove(m)} className="rounded-md border bg-[var(--bg-card)] p-1 text-[var(--text-muted)] hover:text-[var(--color-danger)]" style={{ borderColor: 'var(--border-main)' }}><Trash2 className="h-3.5 w-3.5" /></button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>

      <footer className="border-t p-2.5" style={{ borderColor: 'var(--border-main)' }}>
        {archived ? (
          <div className="py-2 text-center text-xs text-[var(--text-muted)]">This group is archived — messages can be read but not posted.</div>
        ) : (
          <>
            {file && (
              <div className="mb-2 inline-flex items-center gap-2 rounded-lg border px-2 py-1 text-xs" style={{ borderColor: 'var(--border-main)' }}>
                <Paperclip className="h-3.5 w-3.5" /><span className="max-w-[240px] truncate">{file.name}</span><span className="text-[var(--text-muted)]">{fmtBytes(file.size)}</span>
                <button type="button" onClick={() => { setFile(null); if (fileRef.current) fileRef.current.value = ''; }} className="rounded p-0.5 hover:bg-[var(--bg-hover)]" aria-label="Remove attachment"><X className="h-3.5 w-3.5" /></button>
              </div>
            )}
            <div className="flex items-end gap-2">
              <input ref={fileRef} type="file" accept={ACCEPT_ATTACHMENT} className="hidden" onChange={(e) => pickFile(e.target.files?.[0] ?? null)} />
              <button type="button" onClick={() => fileRef.current?.click()} title="Attach image or PDF (max 5 MB)" className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--primary)]"><Paperclip className="h-5 w-5" /></button>
              <textarea
                className="form-control max-h-32 min-h-[40px] flex-1 resize-none py-2 text-sm"
                rows={1}
                placeholder="Type a message — Enter to send, Shift+Enter for a new line"
                value={text}
                maxLength={4000}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }}
              />
              <Button variant="primary" onClick={send} disabled={sending || (!text.trim() && !file)} aria-label="Send"><Send className="h-4 w-4" /></Button>
            </div>
          </>
        )}
      </footer>
      {previewAttachment && (
        <FilePreviewModal
          open
          onClose={() => setPreviewAttachment(null)}
          title={previewAttachment.name ?? 'Attachment'}
          source={previewAttachment.url}
          fileName={previewAttachment.name ?? undefined}
        />
      )}
    </>
  );
}
