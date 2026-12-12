"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Pin,
  Cake,
  Package,
  Rocket,
  Award,
  PartyPopper,
  UserPlus,
  AlertTriangle,
  FileText,
  Megaphone,
  Info,
  Eye,
  type LucideIcon,
} from "lucide-react";
import { FilePreviewModal } from "@/components/ui";
import { AcknowledgementLetter, isAckPending, type AckAnnouncement } from "./AcknowledgementLetter";

interface UnreadAnnouncement extends AckAnnouncement {
  expiresAt: string | null;
  readAt?: string | null;
}

interface CategoryTheme {
  icon: LucideIcon;
  cardBg: string;
  iconBg: string;
  iconColor: string;
  titleColor: string;
  labelColor: string;
  bodyColor: string;
  buttonBg: string;
  buttonColor: string;
  border?: string;
}

const NEUTRAL: CategoryTheme = {
  icon: Info,
  cardBg: "var(--bg-card)",
  iconBg: "var(--text-primary)",
  iconColor: "var(--bg-card)",
  titleColor: "var(--text-primary)",
  labelColor: "var(--text-muted)",
  bodyColor: "var(--text-secondary)",
  buttonBg: "var(--text-primary)",
  buttonColor: "var(--bg-card)",
};

/**
 * One theme per category: icon + accent colors only. The card markup itself
 * (AnnouncementCard below) is shared by every category, so adding a new
 * category here is the only step needed to give it its own look.
 */
const CATEGORY_THEME: Record<string, CategoryTheme> = {
  POLICY: { ...NEUTRAL, icon: FileText },
  CIRCULAR: { ...NEUTRAL, icon: Megaphone },
  GENERAL: { ...NEUTRAL, icon: Info },
  BIRTHDAY: {
    icon: Cake,
    cardBg: "linear-gradient(135deg, #8B7FE8 0%, #5EC9C9 100%)",
    iconBg: "rgba(255,255,255,0.22)",
    iconColor: "#fff",
    titleColor: "#fff",
    labelColor: "rgba(255,255,255,0.78)",
    bodyColor: "rgba(255,255,255,0.92)",
    buttonBg: "#fff",
    buttonColor: "#5B4FCF",
  },
  ASSET: {
    icon: Package,
    cardBg: "linear-gradient(135deg, #1E2A52 0%, #3A4A8C 100%)",
    iconBg: "rgba(255,255,255,0.14)",
    iconColor: "#fff",
    titleColor: "#fff",
    labelColor: "rgba(255,255,255,0.65)",
    bodyColor: "rgba(255,255,255,0.88)",
    buttonBg: "#8FE3DC",
    buttonColor: "#0B3D39",
  },
  ANNIVERSARY: {
    icon: Award,
    cardBg: "linear-gradient(135deg, #D4A94A 0%, #8B5E3C 100%)",
    iconBg: "rgba(255,255,255,0.2)",
    iconColor: "#fff",
    titleColor: "#fff",
    labelColor: "rgba(255,255,255,0.78)",
    bodyColor: "rgba(255,255,255,0.92)",
    buttonBg: "#fff",
    buttonColor: "#8B5E3C",
  },
  HOLIDAY: {
    icon: PartyPopper,
    cardBg: "linear-gradient(135deg, #E8604C 0%, #E8A33D 100%)",
    iconBg: "rgba(255,255,255,0.22)",
    iconColor: "#fff",
    titleColor: "#fff",
    labelColor: "rgba(255,255,255,0.8)",
    bodyColor: "rgba(255,255,255,0.92)",
    buttonBg: "#fff",
    buttonColor: "#C2410C",
  },
  WELCOME: {
    icon: UserPlus,
    cardBg: "linear-gradient(135deg, #34A974 0%, #1E7A8C 100%)",
    iconBg: "rgba(255,255,255,0.2)",
    iconColor: "#fff",
    titleColor: "#fff",
    labelColor: "rgba(255,255,255,0.78)",
    bodyColor: "rgba(255,255,255,0.92)",
    buttonBg: "#fff",
    buttonColor: "#166534",
  },
  URGENT: {
    icon: AlertTriangle,
    cardBg: "#ffffff",
    iconBg: "#FEE2E2",
    iconColor: "#DC2626",
    titleColor: "#0f172a",
    labelColor: "#DC2626",
    bodyColor: "#334155",
    buttonBg: "#DC2626",
    buttonColor: "#ffffff",
    border: "2px solid #DC2626",
  },
  CAMPAIGN: {
    icon: Rocket,
    cardBg: "#ffffff",
    iconBg: "#DC2626",
    iconColor: "#ffffff",
    titleColor: "#0f172a",
    labelColor: "#94a3b8",
    bodyColor: "#475569",
    buttonBg: "#DC2626",
    buttonColor: "#ffffff",
  },
};

function themeFor(category: string): CategoryTheme {
  return CATEGORY_THEME[category] ?? NEUTRAL;
}

interface CardProps {
  current: UnreadAnnouncement;
  queue: UnreadAnnouncement[];
  index: number;
  busy: boolean;
  isLast: boolean;
  onConfirm: () => void;
  /** Opens the attachment (image, PDF, …) full-size in the file preview. */
  onPreview: () => void;
}

/** Name the attachment downloads under — the last path segment of its URL. */
function attachmentName(url: string) {
  return decodeURIComponent(url.split("?")[0].split("/").pop() || "attachment");
}

/**
 * The file preview sits on the page-level overlay layer, below this popup's
 * z-[80] backdrop — so while it is open the card is swapped out for it rather
 * than stacked under it, and closing the preview brings the card back.
 */
function AttachmentPreview({ item, onClose }: { item: UnreadAnnouncement; onClose: () => void }) {
  if (!item.attachmentUrl) return null;
  return (
    <FilePreviewModal
      open
      onClose={onClose}
      title={item.title}
      source={item.attachmentUrl}
      fileName={attachmentName(item.attachmentUrl)}
    />
  );
}

/**
 * Single compact card template shared by every announcement category — only
 * the icon and accent colors (CATEGORY_THEME) change. Replaces the old set of
 * near-duplicate per-category components (illustrated scroll, celebration
 * gradient, two-panel campaign banner) with one tighter design, so every
 * category gets the same polish — including the attachment image, which only
 * the old default card used to show.
 */
function AnnouncementCard({ current, queue, index, busy, isLast, onConfirm, onPreview }: CardProps) {
  const theme = themeFor(current.category);
  const Icon = theme.icon;
  const isUrgent = current.category === "URGENT";
  const confirmLabel = busy ? "…" : isLast ? "Confirm" : isUrgent ? "Acknowledge" : "Next";

  return (
    <div
      className="w-full max-w-[320px] rounded-[22px] px-6 pb-6 pt-7 text-center shadow-[0_24px_48px_-12px_rgba(0,0,0,0.4)]"
      style={{ background: theme.cardBg, border: theme.border, animation: "announcement-pop .3s ease-out" }}
    >
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl" style={{ background: theme.iconBg }}>
        <Icon size={26} strokeWidth={2} color={theme.iconColor} />
      </div>

      <p className="mt-3 text-[10px] font-bold uppercase tracking-[0.08em]" style={{ color: theme.labelColor }}>
        {current.category}
        {current.priority === "IMPORTANT" && (
          <>
            {" "}
            ·{" "}
            <span className="inline-flex items-center gap-1" style={{ color: theme.titleColor }}>
              <Pin size={10} strokeWidth={2.5} /> IMPORTANT
            </span>
          </>
        )}
      </p>

      <h2 className="mt-1 text-lg font-bold leading-snug" style={{ color: theme.titleColor }}>
        {current.title}
      </h2>

      <p className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed" style={{ color: theme.bodyColor }}>
        {current.body}
      </p>

      {current.attachmentUrl && current.attachmentMimeType?.startsWith("image/") && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={current.attachmentUrl}
          alt=""
          className="mt-3 max-h-32 w-full rounded-xl border object-cover"
          style={{ borderColor: "rgba(0,0,0,0.08)" }}
        />
      )}

      {current.attachmentUrl && (
        <button
          type="button"
          onClick={onPreview}
          className="mt-2 inline-flex items-center gap-1 text-xs font-semibold underline-offset-2 hover:underline"
          style={{ color: theme.titleColor }}
        >
          <Eye size={13} strokeWidth={2.25} /> Preview attachment
        </button>
      )}

      {queue.length > 1 && (
        <p className="mt-3 text-[11px] font-semibold" style={{ color: theme.labelColor }}>
          {index + 1} of {queue.length}
        </p>
      )}

      <button
        type="button"
        onClick={onConfirm}
        disabled={busy}
        className="mt-5 w-full rounded-xl py-2.5 text-sm font-bold uppercase tracking-wide transition-transform active:scale-[0.98] disabled:opacity-70"
        style={{ background: theme.buttonBg, color: theme.buttonColor }}
      >
        {confirmLabel}
      </button>
    </div>
  );
}

const POPUP_KEYFRAMES = (
  <style jsx global>{`
    @keyframes announcement-pop {
      from { opacity: 0; transform: scale(0.94) translateY(8px); }
      to { opacity: 1; transform: scale(1) translateY(0); }
    }
  `}</style>
);

/**
 * AnnouncementViewModal — re-opens a single announcement (read or unread) in
 * the same card used for the unread popup, so "view" from the feed list looks
 * identical to how it first appeared. Does not post a read receipt — that
 * already happened (or wasn't needed) by the time this opens.
 */
export function AnnouncementViewModal({ item, onClose }: { item: UnreadAnnouncement; onClose: () => void }) {
  const [previewing, setPreviewing] = useState(false);
  if (previewing) return <AttachmentPreview item={item} onClose={() => setPreviewing(false)} />;
  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 backdrop-blur-sm"
      style={{ background: "rgba(15, 17, 20, 0.55)" }}
      role="dialog"
      aria-modal="true"
      aria-label={`Announcement: ${item.title}`}
      onClick={onClose}
    >
      <div onClick={(e) => e.stopPropagation()}>
        <AnnouncementCard current={item} queue={[item]} index={0} busy={false} isLast onConfirm={onClose} onPreview={() => setPreviewing(true)} />
      </div>
      {POPUP_KEYFRAMES}
    </div>
  );
}

/**
 * AnnouncementPopup — unread-announcement card shown on the ESS dashboard.
 *
 * Acknowledgement (2026-12-12): an announcement that asks for agreement opens
 * as the sealed-envelope letter instead of the card. REQUIRED ones come first
 * and return on every page load until agreed (they cannot be closed);
 * REQUESTED ones appear once, with "Later", and then wait on the ESS list.
 * Fetches the employee's announcements, surfaces the unread ones one card at
 * a time, and posts a read receipt when the employee confirms. Nothing
 * renders when there is nothing unread, so the dashboard is untouched for a
 * caught-up employee.
 *
 * The card's accent color and icon follow the announcement's category
 * (CATEGORY_THEME) — the layout itself is the same compact template for
 * every category.
 */
export function AnnouncementPopup() {
  const [queue, setQueue] = useState<UnreadAnnouncement[]>([]);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void (async () => {
      try {
        const res = await fetch("/api/workforce/my-announcements");
        if (!res.ok) return;
        const json = await res.json();
        const items: UnreadAnnouncement[] = json.data ?? [];
        const required = items.filter((a) => a.ackMode === "REQUIRED" && isAckPending(a));
        const rest = items.filter((a) => a.readAt === null && !required.includes(a));
        const unread = [...required, ...rest];
        if (json.canMarkRead !== false && unread.length > 0) setQueue(unread);
      } catch {
        // A silent miss is fine — the announcements page still shows the list.
      }
    })();
  }, []);

  const current = queue[index];

  const confirm = useCallback(async () => {
    if (!current || busy) return;
    setBusy(true);
    try {
      await fetch(`/api/workforce/my-announcements/${current.id}/read`, { method: "POST" });
    } finally {
      setBusy(false);
      setIndex((i) => i + 1);
    }
  }, [current, busy]);

  if (!current) return null;

  const isLast = index === queue.length - 1;

  // Stays mounted after "I agree" (the letter keeps its own saved state) until Continue.
  if (isAckPending(current)) {
    return (
      <AcknowledgementLetter
        key={current.id}
        item={current}
        sealed
        blocking
        position={queue.length > 1 ? `${index + 1} of ${queue.length}` : undefined}
        onAcknowledged={() => {}}
        onClose={() => void confirm()}
      />
    );
  }

  if (previewing) return <AttachmentPreview item={current} onClose={() => setPreviewing(false)} />;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 backdrop-blur-sm"
      style={{ background: "rgba(15, 17, 20, 0.55)" }}
      role="dialog"
      aria-modal="true"
      aria-label={`Announcement: ${current.title}`}
    >
      <AnnouncementCard current={current} queue={queue} index={index} busy={busy} isLast={isLast} onConfirm={() => void confirm()} onPreview={() => setPreviewing(true)} />
      {POPUP_KEYFRAMES}
    </div>
  );
}
