"use client";

/**
 * On-duty location sharing for employees with Field Tracking switched on
 * (src/lib/locationTracking.ts). Mounted once in the app shell.
 *
 *  - Asks for the employee's agreement first; nothing is sent without it.
 *  - Sends a position every few minutes, only between punch-in and
 *    punch-out, and only while HRMS is open in the browser (a web page cannot
 *    track a locked phone or a closed browser).
 *  - Shows a small "Location sharing on" badge whenever it is sending.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { Button } from "@/components/ui";

interface State { enabled: boolean; consented: boolean; onDuty: boolean; intervalSeconds: number }

const DISMISS_KEY = "hrms-location-consent-later";

export default function LocationTracker() {
  const [state, setState] = useState<State | null>(null);
  const [askConsent, setAskConsent] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/ess/location");
      if (!res.ok) { setState(null); return; }
      const s = (await res.json()) as State;
      setState(s);
      let later = false;
      try { later = sessionStorage.getItem(DISMISS_KEY) === "1"; } catch { /* ignore */ }
      setAskConsent(s.enabled && !s.consented && !later);
    } catch { /* offline — try again later */ }
  }, []);

  // Status now, every minute, and right after a punch.
  useEffect(() => {
    // Polling an external source (the server) after mount is the point here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
    // Only while the tab is in view (2026-12-05) — background tabs were asking every minute;
    // coming back to the tab refreshes at once. Position pings below are unaffected.
    const t = setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 60_000);
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    const onPunch = () => void refresh();
    window.addEventListener("hrms:punch", onPunch);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      window.removeEventListener("hrms:punch", onPunch);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  const sending = !!state?.enabled && !!state.consented && !!state.onDuty;

  const sendPosition = useCallback(() => {
    if (!("geolocation" in navigator)) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setBlocked(false);
        void fetch("/api/ess/location/ping", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy }),
        }).catch(() => {});
      },
      (err) => { if (err.code === err.PERMISSION_DENIED) setBlocked(true); },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 60_000 },
    );
  }, []);

  useEffect(() => {
    if (timer.current) { clearInterval(timer.current); timer.current = null; }
    if (!sending || !state) return;
    sendPosition();
    timer.current = setInterval(sendPosition, Math.max(60, state.intervalSeconds) * 1000);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [sending, state, sendPosition]);

  const answer = async (agree: boolean) => {
    if (!agree) {
      try { sessionStorage.setItem(DISMISS_KEY, "1"); } catch { /* ignore */ }
      setAskConsent(false);
      return;
    }
    const res = await fetch("/api/ess/location", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ agree: true }) });
    if (res.ok) { setState((await res.json()) as State); setAskConsent(false); }
  };

  if (askConsent) {
    return (
      <div role="dialog" aria-label="Location sharing" className="fixed bottom-4 left-4 z-[60] w-[min(92vw,380px)] rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 shadow-xl">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--primary)]/10 text-[var(--primary)]"><MapPin size={16} /></span>
          <div className="space-y-2">
            <p className="text-sm font-semibold text-[var(--text-primary)]">Share your location while on duty?</p>
            <p className="text-xs leading-relaxed text-[var(--text-muted)]">
              Your company has turned on field tracking for you. While you are punched in, HRMS sends your location every few minutes so your manager can see your route and km travelled for allowances.
              Nothing is sent before punch-in or after punch-out. You can withdraw this from your profile.
            </p>
            <div className="flex gap-2 pt-1">
              <Button variant="primary" size="sm" onClick={() => void answer(true)}>I agree</Button>
              <Button variant="secondary" size="sm" onClick={() => void answer(false)}>Not now</Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!sending) return null;
  return (
    <div className="fixed bottom-4 left-4 z-[55] flex items-center gap-1.5 rounded-full border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-medium shadow-md" title="Your location is shared with your company while you are on duty">
      <span className={`h-2 w-2 rounded-full ${blocked ? "bg-[var(--color-warning)]" : "bg-[var(--color-success)]"}`} />
      <span className="text-[var(--text-primary)]">{blocked ? "Location blocked — allow it in the browser" : "Location sharing on"}</span>
    </div>
  );
}
