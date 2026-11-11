"use client";

/**
 * Keeps on-duty location sharing going on the sign-in page.
 *
 * After the 30-minute idle sign-out a tracked, punched-in employee lands on
 * /login; without this their route on Day 360 would break there. The session
 * is NOT kept alive — this uses the location pass (src/lib/locationPass.ts),
 * a separate httpOnly cookie that can only add location points and that the
 * server re-checks on every use (still tracked, agreed, punched in, account
 * unchanged). When the server says the pass is no longer active, it stops.
 *
 * Like LocationTracker, it only works while this page is open in the browser.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { MapPin } from "lucide-react";

const PASS_URL = "/api/ess/location/pass";

export default function OnDutyLocationSender() {
  const [active, setActive] = useState(false);
  const [intervalSeconds, setIntervalSeconds] = useState(300);
  const [blocked, setBlocked] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  // Is there a live pass in this browser? (The cookie is httpOnly, so ask the server.)
  useEffect(() => {
    let cancelled = false;
    fetch(PASS_URL)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { active?: boolean; intervalSeconds?: number } | null) => {
        if (cancelled || !j) return;
        if (j.intervalSeconds) setIntervalSeconds(j.intervalSeconds);
        setActive(!!j.active);
      })
      .catch(() => { /* offline — nothing to send */ });
    return () => { cancelled = true; };
  }, []);

  const sendPosition = useCallback(() => {
    if (!("geolocation" in navigator)) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setBlocked(false);
        fetch(PASS_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy }),
        })
          .then((r) => (r.ok ? r.json() : null))
          // Punched out, tracking switched off, signed out everywhere…: stop.
          .then((j: { active?: boolean } | null) => { if (j && j.active === false) setActive(false); })
          .catch(() => { /* offline — try again at the next interval */ });
      },
      (err) => { if (err.code === err.PERMISSION_DENIED) setBlocked(true); },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 60_000 },
    );
  }, []);

  useEffect(() => {
    if (timer.current) { clearInterval(timer.current); timer.current = null; }
    if (!active) return;
    sendPosition();
    timer.current = setInterval(sendPosition, Math.max(60, intervalSeconds) * 1000);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [active, intervalSeconds, sendPosition]);

  if (!active) return null;
  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-[60] flex max-w-[min(92vw,360px)] items-center gap-2 rounded-full border border-[#dbe7f6] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-md"
      title="You are still punched in. Your location is shared with your company until you punch out. Sign in to use HRMS."
    >
      <MapPin size={14} className={blocked ? "text-amber-600" : "text-emerald-600"} />
      {blocked ? "On duty — location is blocked in this browser" : "On duty — location sharing is still on"}
    </div>
  );
}
