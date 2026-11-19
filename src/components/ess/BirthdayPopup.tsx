"use client";

/**
 * Birthday popup (2026-11-19): on a day with a birthday in the company, every
 * signed-in user gets a confetti burst and a card with the birthday people's
 * photos and names — once per day per browser. The birthday person sees
 * "Happy Birthday, <name>!" about themselves.
 *
 * Mounted in AppShell beside AnnouncementPopup, one layer below it, so an
 * unread announcement shows first and the birthday card after it.
 * Data: GET /api/workforce/celebrations/today; photos from its ./photo route.
 */

import { useEffect, useMemo, useState } from "react";
import { Cake, X } from "lucide-react";

interface Person {
  id: number;
  name: string;
  firstName: string;
  designation: string | null;
  department: string | null;
  hasPhoto: boolean;
  isMe: boolean;
}

const COLORS = ["#f43f5e", "#f59e0b", "#10b981", "#3b82f6", "#8b5cf6", "#ec4899", "#14b8a6", "#facc15"];
const seenKey = (date: string, ids: number[]) => `hrms-bday-popup:${date}:${ids.join(",")}`;

function readSeen(key: string): boolean {
  try { return window.localStorage.getItem(key) === "1"; } catch { return false; }
}
function writeSeen(key: string) {
  try { window.localStorage.setItem(key, "1"); } catch { /* private window — shows again next load */ }
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

function Face({ p, size }: { p: Person; size: number }) {
  const [broken, setBroken] = useState(false);
  const ring = { width: size, height: size, border: "4px solid #fde68a", boxShadow: "0 6px 18px rgba(244,63,94,.25)" };
  if (p.hasPhoto && !broken) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- served by our own API route
      <img
        src={`/api/workforce/celebrations/today/photo?id=${p.id}`}
        alt={p.name}
        onError={() => setBroken(true)}
        className="mx-auto rounded-full object-cover"
        style={ring}
      />
    );
  }
  return (
    <div
      className="mx-auto flex items-center justify-center rounded-full font-bold text-white"
      style={{ ...ring, background: "linear-gradient(135deg,#f43f5e,#8b5cf6)", fontSize: Math.round(size / 2.6) }}
      aria-hidden
    >
      {initials(p.name)}
    </div>
  );
}

/** Falling confetti pieces, pure CSS — skipped for users who prefer reduced motion. */
function Confetti() {
  const pieces = useMemo(
    () => Array.from({ length: 90 }, (_, i) => ({
      left: (i * 37) % 100,
      delay: ((i * 53) % 100) / 60,
      duration: 2.6 + ((i * 29) % 100) / 45,
      color: COLORS[i % COLORS.length],
      size: 6 + (i % 4) * 2,
      round: i % 3 === 0,
      drift: ((i * 17) % 60) - 30,
    })),
    [],
  );
  return (
    <div className="bday-confetti pointer-events-none fixed inset-0 overflow-hidden" aria-hidden>
      {pieces.map((c, i) => (
        <span
          key={i}
          style={{
            position: "absolute",
            top: -20,
            left: `${c.left}%`,
            width: c.size,
            height: c.round ? c.size : c.size * 0.45,
            background: c.color,
            borderRadius: c.round ? "50%" : 2,
            animation: `bday-fall ${c.duration}s cubic-bezier(.3,.6,.5,1) ${c.delay}s 2 both`,
            ["--drift" as string]: `${c.drift}vw`,
          }}
        />
      ))}
    </div>
  );
}

export function BirthdayPopup() {
  const [people, setPeople] = useState<Person[]>([]);
  const [key, setKey] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/workforce/celebrations/today");
        if (!res.ok) return;
        const json = (await res.json()) as { date: string; people: Person[] };
        if (cancelled || !json.people?.length) return;
        const k = seenKey(json.date, json.people.map((p) => p.id));
        if (readSeen(k)) return;
        setPeople(json.people);
        setKey(k);
        // A short pause so the page settles (and an announcement, if any, opens first).
        setTimeout(() => !cancelled && setOpen(true), 900);
      } catch {
        /* no popup — never block the page */
      }
    })();
    return () => { cancelled = true; };
  }, []);

  if (!open || !people.length) return null;

  const close = () => {
    if (key) writeSeen(key);
    setOpen(false);
  };
  const me = people.find((p) => p.isMe);
  const others = people.filter((p) => !p.isMe);
  const title = me
    ? `Happy Birthday, ${me.firstName}!`
    : others.length === 1 ? `It's ${others[0].firstName}'s birthday today!` : "Birthdays today!";
  const message = me
    ? others.length
      ? `Wishing you a wonderful year ahead — and you share the day with ${others.map((p) => p.firstName).join(", ")}!`
      : "Wishing you a wonderful year ahead, full of good health, happiness and success."
    : "Take a moment to wish them a wonderful day.";
  const shown = me ? [me, ...others] : others;
  const size = shown.length > 2 ? 76 : 104;

  return (
    <>
      <style jsx global>{`
        @keyframes bday-fall {
          0% { transform: translate3d(0, -10vh, 0) rotate(0deg); opacity: 1; }
          85% { opacity: 1; }
          100% { transform: translate3d(var(--drift), 105vh, 0) rotate(720deg); opacity: 0; }
        }
        @keyframes bday-pop {
          0% { transform: scale(.6); opacity: 0; }
          70% { transform: scale(1.04); opacity: 1; }
          100% { transform: scale(1); }
        }
        @media (prefers-reduced-motion: reduce) {
          .bday-confetti { display: none; }
          .bday-card { animation: none !important; }
        }
      `}</style>
      <div
        className="fixed inset-0 z-[79] flex items-center justify-center p-4 backdrop-blur-sm"
        style={{ background: "rgba(15,23,42,.45)" }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="bday-title"
        onClick={close}
      >
        <Confetti />
        <div
          className="bday-card relative w-full max-w-[380px] rounded-[24px] px-6 pb-6 pt-7 text-center shadow-[0_24px_48px_-12px_rgba(0,0,0,0.45)]"
          style={{ background: "linear-gradient(180deg,#fff7ed 0%,#ffffff 55%)", border: "1px solid #fed7aa", animation: "bday-pop .45s ease-out" }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={close}
            aria-label="Close"
            className="absolute right-3 top-3 rounded-full p-1.5 transition-colors hover:bg-black/5"
            style={{ color: "#9a3412" }}
          >
            <X size={18} />
          </button>
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl" style={{ background: "#ffe4e6" }}>
            <Cake size={24} color="#e11d48" />
          </div>
          <p className="mt-2 text-[22px] leading-none" aria-hidden>🎉🎂🎈</p>
          <h2 id="bday-title" className="mt-2 text-xl font-bold leading-snug" style={{ color: "#9f1239" }}>{title}</h2>

          <div className="mt-4 flex flex-wrap justify-center gap-x-5 gap-y-4">
            {shown.map((p) => (
              <div key={p.id} className="w-[132px]">
                <Face p={p} size={size} />
                <p className="mt-2 text-sm font-bold" style={{ color: "#111827" }}>{p.name}</p>
                {(p.designation || p.department) && (
                  <p className="text-[11px] leading-snug" style={{ color: "#6b7280" }}>
                    {[p.designation, p.department].filter(Boolean).join(" · ")}
                  </p>
                )}
              </div>
            ))}
          </div>

          <p className="mt-4 text-[13px] leading-relaxed" style={{ color: "#7c2d12" }}>{message}</p>

          <button
            type="button"
            onClick={close}
            className="mt-5 w-full rounded-xl py-2.5 text-sm font-bold uppercase tracking-wide text-white transition-transform active:scale-[0.98]"
            style={{ background: "linear-gradient(90deg,#f43f5e,#f97316)" }}
          >
            {me ? "Thank you!" : "Celebrate"}
          </button>
        </div>
      </div>
    </>
  );
}
