/**
 * Employee Self Service — Announcements & Circulars.
 *
 * KUN MoM 23/June/2025: policy updates and internal circulars on the employee
 * portal. Opening an item records a read receipt, which is what lets HR show
 * who has actually seen a policy update.
 *
 * Acknowledgement (2026-12-12): items that ask for agreement show "Acknowledge
 * by …" / "Acknowledged …", a banner counts the ones waiting, and opening one
 * shows the acknowledgement letter (read aloud, languages, I agree).
 */

'use client';

import { Suspense, useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { Alert, Button, EmptyState, PageHeader, SectionCard, Spinner, StatusBadge, useToast } from '@/components/ui';
import { CheckCircle2, PenLine, Pin } from 'lucide-react';
import { AcknowledgementLetter, isAckPending, type AckAnnouncement, type AckRecord } from '@/components/ess/AcknowledgementLetter';
import { AnnouncementBadge, CategoryIcon } from '@/components/ess/AnnouncementBadge';
import motion from './announcements.module.css';
import { AnnouncementViewModal } from '@/components/ess/AnnouncementPopup';

interface Announcement extends AckAnnouncement {
  expiresAt: string | null;
  readAt: string | null;
  attachmentUrl: string | null;
  attachmentMimeType: string | null;
}

function fullDate(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function AnnouncementsList() {
  const toast = useToast();
  const searchParams = useSearchParams();
  // Deep link from the notification bell: /ess/announcements?id=12
  const linkedId = Number(searchParams.get('id')) || null;

  const [items, setItems] = useState<Announcement[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  // False for a login with no Employee row (HR/admin) — they read, but there is
  // nobody to attribute a read receipt to.
  const [canMarkRead, setCanMarkRead] = useState(true);
  const [openId, setOpenId] = useState<number | null>(linkedId);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Discards a stale response rather than letting it clobber a later one —
  // React dev-mode's StrictMode double-invoke otherwise fires two real
  // requests on mount and (on failure) shows the error toast twice. Same
  // fetchSeqRef pattern as Daily Attendance / Shift Change Notifications.
  const fetchSeqRef = useRef(0);
  const fetchData = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/workforce/my-announcements');
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to load announcements');
      }
      const json = await res.json();
      if (seq !== fetchSeqRef.current) return;
      setItems(json.data ?? []);
      setUnreadCount(json.unreadCount ?? 0);
      setCanMarkRead(json.canMarkRead !== false);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const message = err instanceof Error ? err.message : 'Failed to load announcements';
      setError(message);
      toast.error(message);
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  /**
   * Posts the read receipt and updates this row locally — no full refetch,
   * so the list does not jump under the reader's cursor. A no-op once the
   * item is already read.
   */
  const markRead = useCallback(async (item: Announcement) => {
    if (item.readAt || !canMarkRead) return;
    const res = await fetch(`/api/workforce/my-announcements/${item.id}/read`, { method: 'POST' });
    if (!res.ok) return;
    const json = await res.json();
    setItems((prev) => prev.map((a) => (a.id === item.id ? { ...a, readAt: json.readAt } : a)));
    setUnreadCount((n) => Math.max(0, n - 1));
  }, [canMarkRead]);

  // Clicking a row re-opens it in the same popup card it first appeared in,
  // whether or not it's already been read.
  const open = useCallback((item: Announcement) => {
    setOpenId(item.id);
    void markRead(item);
  }, [markRead]);

  // A deep-linked item should count as read even though the user never clicked
  // its header — they arrived on it directly from the bell.
  useEffect(() => {
    if (!linkedId || loading) return;
    const target = items.find((a) => a.id === linkedId);
    if (target) void markRead(target);
    // Intentionally runs only once per load of a deep link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedId, loading]);

  const openItem = items.find((a) => a.id === openId) ?? null;
  const pendingAcks = canMarkRead ? items.filter(isAckPending) : [];

  // Agreeing updates the row in place; the letter stays open on its "Acknowledged" panel.
  const acknowledged = useCallback((id: number, ack: AckRecord) => {
    setItems((prev) => prev.map((a) => (a.id === id ? { ...a, acknowledgement: ack, readAt: a.readAt ?? ack.acknowledgedAt } : a)));
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Self Service"
        title="Announcements &amp; Circulars"
        description="Policy updates and internal circulars from HR."
        actions={
          unreadCount > 0 ? (
            <AnnouncementBadge strong>{unreadCount} unread</AnnouncementBadge>
          ) : undefined
        }
      />

      {!loading && pendingAcks.length > 0 && (
        <Alert tone="warning">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex-1">
              {pendingAcks.length === 1
                ? `"${pendingAcks[0].title}" needs your acknowledgement.`
                : `${pendingAcks.length} announcements need your acknowledgement.`}
            </span>
            <Button size="sm" variant="primary" leftIcon={<PenLine size={14} />} onClick={() => open(pendingAcks[0])}>
              Review now
            </Button>
          </div>
        </Alert>
      )}

      {!loading && !canMarkRead && (
        <Alert tone="info">
          This login has no employee record, so your reading is not recorded against the read receipts.
        </Alert>
      )}

      {loading ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : error ? (
        <Alert tone="danger">{error}</Alert>
      ) : items.length === 0 ? (
        <SectionCard>
          <EmptyState title="No announcements have been published yet." />
        </SectionCard>
      ) : (
        <div className="space-y-3">
          {items.map((a, index) => {
            const isUnread = canMarkRead && !a.readAt;
            return (
              <div
                key={a.id}
                className={`card ${motion.row}`}
                style={{
                  ['--i' as string]: Math.min(index, 12),
                  borderColor: a.priority === 'IMPORTANT' ? 'var(--text-primary)' : 'var(--border-main)',
                  borderWidth: a.priority === 'IMPORTANT' ? '2px' : '1px',
                }}
              >
                <button
                  type="button"
                  onClick={() => open(a)}
                  className="flex w-full flex-wrap items-center gap-2 px-4 py-3 text-left"
                >
                  {/* Unread marker — the dot is the only cue on a narrow screen,
                      so it comes first rather than trailing the row. Filled when
                      unread, an outline ring when read (not invisible). */}
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${isUnread ? motion.unread : ''}`}
                    style={
                      isUnread
                        ? { background: 'var(--text-primary)' }
                        : { background: 'transparent', border: '1.5px solid var(--border-main)' }
                    }
                  />
                  <span
                    className={isUnread ? 'text-sm font-semibold' : 'text-sm font-normal'}
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {a.title}
                  </span>
                  <AnnouncementBadge icon={<CategoryIcon category={a.category} />}>{a.category}</AnnouncementBadge>
                  {a.priority === 'IMPORTANT' && (
                    <AnnouncementBadge strong icon={<Pin size={11} strokeWidth={2.5} />}>
                      IMPORTANT
                    </AnnouncementBadge>
                  )}
                  {canMarkRead && isAckPending(a) && (
                    <StatusBadge tone={a.ackDueAt && new Date(a.ackDueAt) < new Date() ? 'danger' : 'warning'} dot>
                      {a.ackDueAt ? `Acknowledge by ${fullDate(a.ackDueAt)}` : 'Acknowledge'}
                    </StatusBadge>
                  )}
                  {a.acknowledgement && (
                    <StatusBadge tone="success">
                      <CheckCircle2 size={11} strokeWidth={2.5} /> Acknowledged {fullDate(a.acknowledgement.acknowledgedAt)}
                    </StatusBadge>
                  )}
                  <span className="ml-auto text-xs" style={{ color: 'var(--text-muted)' }}>
                    {fullDate(a.publishedAt)}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {openItem && (openItem.ackMode && openItem.ackMode !== 'NONE' ? (
        <AcknowledgementLetter
          key={openItem.id}
          item={openItem}
          canAcknowledge={canMarkRead}
          onAcknowledged={(ack) => acknowledged(openItem.id, ack)}
          onClose={() => setOpenId(null)}
        />
      ) : (
        <AnnouncementViewModal item={openItem} onClose={() => setOpenId(null)} />
      ))}
    </div>
  );
}

/**
 * useSearchParams forces client-side rendering up to the nearest Suspense
 * boundary, and a production build of a static page fails outright without
 * one — dev renders on demand, so the error only shows up at build time.
 */
export default function EssAnnouncementsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      }
    >
      <AnnouncementsList />
    </Suspense>
  );
}
