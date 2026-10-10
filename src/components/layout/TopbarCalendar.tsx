"use client";

/**
 * Mini calendar popover hanging off the topbar date pill. Picking a day
 * fetches that date's rows from /api/workforce/attendance/daily — the same
 * endpoint the dashboard Attendance panel drives — and shows a compact
 * present/late/leave/absent split plus a link into Daily Attendance.
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  summarize,
  type DaySummary,
} from "@/components/dashboard/overview/AttendanceTodayPanel";

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

const toIso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;

/** Monday-start cells covering the month — always 6 rows so the popover
 *  doesn't change height when paging between months. */
function monthDays(year: number, month: number): Date[] {
  const offset = (new Date(year, month, 1).getDay() + 6) % 7;
  const start = new Date(year, month, 1 - offset);
  return Array.from(
    { length: 42 },
    (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
  );
}

/** Meaning-carrying slice colours — same literals the gauge panel uses. */
const CHIPS: Array<{ key: keyof DaySummary; label: string; color?: string }> = [
  { key: "present", label: "Present", color: "#22c55e" },
  { key: "late", label: "Late arrivals", color: "#f97316" },
  { key: "onLeave", label: "On Leave", color: "#facc15" },
  { key: "absent", label: "Absent", color: "#f26b6b" },
  { key: "unmarked", label: "Not marked" },
];

export default function TopbarCalendar() {
  const today = new Date();
  const todayIso = toIso(today);
  const [view, setView] = useState({ year: today.getFullYear(), month: today.getMonth() });
  const [selected, setSelected] = useState(todayIso);
  const [summary, setSummary] = useState<DaySummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const cache = useRef(new Map<string, DaySummary>());

  useEffect(() => {
    const hit = cache.current.get(selected);
    if (hit) {
      setSummary(hit);
      setError(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/workforce/attendance/daily?date=${selected}`)
      .then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `Request failed (${res.status})`);
        }
        return res.json();
      })
      .then((json) => {
        const s = summarize(json.data ?? []);
        cache.current.set(selected, s);
        if (!cancelled) setSummary(s);
      })
      .catch((e) => {
        if (!cancelled) {
          setSummary(null);
          setError(e instanceof Error ? e.message : "Could not load");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selected]);

  const shiftMonth = (delta: number) => {
    const d = new Date(view.year, view.month + delta, 1);
    setView({ year: d.getFullYear(), month: d.getMonth() });
  };

  const atCurrentMonth =
    view.year === today.getFullYear() && view.month === today.getMonth();

  const monthLabel = new Date(view.year, view.month, 1).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
  });
  const selectedLabel = new Date(`${selected}T00:00:00`).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  return (
    <div className="absolute right-0 top-full z-50 mt-2 w-[280px] rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-3 shadow-xl">
      {/* Month header */}
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-bold" style={{ color: "var(--text-primary)" }}>
          {monthLabel}
        </span>
        <span className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            aria-label="Previous month"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg border border-[var(--border-main)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--primary)]"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            disabled={atCurrentMonth}
            aria-label="Next month"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg border border-[var(--border-main)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </span>
      </div>

      {/* Weekday header + day grid */}
      <div className="grid grid-cols-7 gap-0.5">
        {WEEKDAYS.map((w) => (
          <span
            key={w}
            className="flex h-5 items-center justify-center text-[9.5px] font-semibold uppercase"
            style={{ color: "var(--text-muted)" }}
          >
            {w}
          </span>
        ))}
        {monthDays(view.year, view.month).map((d) => {
          const iso = toIso(d);
          const inMonth = d.getMonth() === view.month;
          const future = iso > todayIso;
          const isSelected = iso === selected;
          const isToday = iso === todayIso;
          return (
            <button
              key={iso}
              type="button"
              disabled={future}
              onClick={() => {
                setSelected(iso);
                if (!inMonth) setView({ year: d.getFullYear(), month: d.getMonth() });
              }}
              className={`flex h-7 items-center justify-center rounded-lg text-[11.5px] tabular-nums transition-colors ${
                isSelected
                  ? "bg-[var(--primary)] font-bold text-white"
                  : future
                    ? "cursor-not-allowed opacity-30"
                    : "cursor-pointer hover:bg-[var(--bg-hover)]"
              } ${!inMonth && !isSelected ? "opacity-50" : ""}`}
              style={
                isToday && !isSelected
                  ? { color: "var(--primary)", fontWeight: 700, boxShadow: "inset 0 0 0 1px var(--primary)" }
                  : !isSelected
                    ? { color: "var(--text-secondary)" }
                    : undefined
              }
            >
              {d.getDate()}
            </button>
          );
        })}
      </div>

      {/* Selected day's attendance split */}
      <div className="mt-3 border-t pt-2.5" style={{ borderColor: "var(--border-main)" }}>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[11px] font-semibold" style={{ color: "var(--text-secondary)" }}>
            {selectedLabel}
          </span>
          {selected !== todayIso && (
            <button
              type="button"
              onClick={() => {
                setSelected(todayIso);
                setView({ year: today.getFullYear(), month: today.getMonth() });
              }}
              className="cursor-pointer text-[10.5px] font-semibold"
              style={{ color: "var(--primary)" }}
            >
              Today
            </button>
          )}
        </div>
        {loading ? (
          <p className="py-2 text-center text-[11px]" style={{ color: "var(--text-muted)" }}>
            Loading…
          </p>
        ) : error ? (
          <p className="py-2 text-center text-[11px]" style={{ color: "var(--color-warning)" }}>
            {error}
          </p>
        ) : summary ? (
          <div className="grid grid-cols-2 gap-x-3 gap-y-1">
            {CHIPS.map(({ key, label, color }) => (
              <span
                key={key}
                className="flex items-center justify-between gap-1 text-[11px]"
                style={{ color: "var(--text-muted)" }}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  {color && (
                    <i className="h-2 w-2 shrink-0 rounded-sm" style={{ background: color }} />
                  )}
                  <span className="truncate">{label}</span>
                </span>
                <b className="tabular-nums" style={{ color: "var(--text-primary)" }}>
                  {summary[key]}
                </b>
              </span>
            ))}
          </div>
        ) : null}
        <Link
          href={`/workforce/attendance/daily?date=${selected}`}
          className="mt-2 block text-[11px] font-semibold hover:underline"
          style={{ color: "var(--primary)" }}
        >
          Open in Daily Attendance →
        </Link>
      </div>
    </div>
  );
}
