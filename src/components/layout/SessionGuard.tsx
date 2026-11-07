"use client";

/**
 * SessionGuard — browser side of the session policy (security audit
 * 2026-11-07, H1). Wraps every signed-in page (AppShell).
 *
 * 1. Reopened tab → sign in again. Until this tab proves it is a signed-in
 *    tab being reloaded (sessionStorage marker) or another signed-in tab
 *    answers on the BroadcastChannel, nothing of the page is shown. Otherwise
 *    the cookie is cleared and the user lands on /login — so closing the tab
 *    (or the browser restoring it later) never reopens the last page.
 * 2. Idle timeout → after 29 minutes without keyboard/mouse/touch activity in
 *    any tab, a warning; at 30 minutes, sign-out. The server's 30-minute
 *    token expiry enforces the same limit even if this code never runs.
 * 3. Activity-only renewal → the token is renewed (POST /api/auth/refresh)
 *    at most every 5 minutes, and only after real user activity, so
 *    background polling can never keep an idle session alive.
 * 4. Any API reply marked x-session-expired (proxy.ts) → straight to /login.
 * 5. Sign-out in one tab signs out every tab.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { OverlayModal, Button } from "@/components/ui";
import {
  ACTIVITY_KEY, CHANNEL, IDLE_TIMEOUT_MS, IDLE_WARNING_MS, REFRESH_EVERY_MS, REFRESH_KEY,
  anotherTabSignedIn, isSigningOut, lastActivity, markTabSignedIn, noteTabHidden, sessionGone, signOut, tabMarkerValid,
} from "@/lib/sessionClient";

let fetchPatched = false;

function patchFetch() {
  if (fetchPatched || typeof window === "undefined") return;
  fetchPatched = true;
  const original = window.fetch.bind(window);
  window.fetch = async (...args: Parameters<typeof fetch>) => {
    const res = await original(...args);
    if (res.status === 401 && res.headers.get("x-session-expired") === "1") sessionGone();
    return res;
  };
}

export default function SessionGuard({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [warnLeft, setWarnLeft] = useState<number | null>(null);
  const refreshing = useRef(false);

  // 1. Is this tab allowed in?
  useEffect(() => {
    patchFetch();
    let cancelled = false;
    const check = async () => {
      if (tabMarkerValid()) {
        markTabSignedIn();
        if (!cancelled) setReady(true);
        return;
      }
      if (await anotherTabSignedIn()) {
        markTabSignedIn();
        if (!cancelled) setReady(true);
        return;
      }
      void signOut("browser");
    };
    void check();

    const onPageShow = (e: PageTransitionEvent) => {
      // Restored from the back/forward cache: decide again.
      if (e.persisted && !tabMarkerValid()) void signOut("browser");
    };
    window.addEventListener("pagehide", noteTabHidden);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      cancelled = true;
      window.removeEventListener("pagehide", noteTabHidden);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  // Answer other tabs' "is anyone signed in?" and follow their sign-out.
  useEffect(() => {
    if (!ready || typeof BroadcastChannel === "undefined") return;
    const ch = new BroadcastChannel(CHANNEL);
    ch.onmessage = (e) => {
      if (e.data?.type === "ping") ch.postMessage({ type: "alive" });
      // A BroadcastChannel also delivers to other listeners in the SAME tab, so
      // ignore our own sign-out (it is already redirecting with its reason).
      if (e.data?.type === "signed-out" && !isSigningOut()) window.location.replace("/login");
    };
    return () => ch.close();
  }, [ready]);

  const renew = useCallback(async () => {
    if (refreshing.current) return;
    refreshing.current = true;
    try {
      localStorage.setItem(REFRESH_KEY, String(Date.now()));
      await fetch("/api/auth/refresh", { method: "POST" });
    } catch { /* the next activity retries */ } finally {
      refreshing.current = false;
    }
  }, []);

  // 2 + 3. Activity tracking, renewal and idle timeout.
  useEffect(() => {
    if (!ready) return;
    let lastWrite = 0;
    const onActivity = () => {
      const now = Date.now();
      if (now - lastWrite < 10_000) return;
      lastWrite = now;
      try { localStorage.setItem(ACTIVITY_KEY, String(now)); } catch { /* private mode */ }
      const lastRefresh = Number(localStorage.getItem(REFRESH_KEY) || 0);
      if (now - lastRefresh > REFRESH_EVERY_MS) void renew();
    };
    const events = ["mousedown", "keydown", "scroll", "touchstart", "wheel", "pointermove"] as const;
    events.forEach((ev) => window.addEventListener(ev, onActivity, { passive: true }));

    const tick = setInterval(() => {
      const idle = Date.now() - (lastActivity() || Date.now());
      if (idle >= IDLE_TIMEOUT_MS) {
        void signOut("browser", "expired");
      } else if (idle >= IDLE_TIMEOUT_MS - IDLE_WARNING_MS) {
        setWarnLeft(Math.ceil((IDLE_TIMEOUT_MS - idle) / 1000));
      } else {
        setWarnLeft(null);
      }
    }, 1000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, onActivity));
      clearInterval(tick);
    };
  }, [ready, renew]);

  const stay = () => {
    try { localStorage.setItem(ACTIVITY_KEY, String(Date.now())); } catch { /* ignore */ }
    setWarnLeft(null);
    void renew();
  };

  if (!ready) {
    // Show nothing of the page until this tab is confirmed signed in.
    return <div className="min-h-screen bg-[var(--bg-app)]" aria-busy="true" />;
  }

  return (
    <>
      {children}
      <OverlayModal
        open={warnLeft !== null}
        title="Are you still there?"
        subtitle="For security, you will be signed out after 30 minutes of inactivity."
        onClose={stay}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => void signOut("everywhere")}>Sign out now</Button>
            <Button variant="primary" onClick={stay}>Stay signed in</Button>
          </div>
        }
      >
        <p className="text-sm text-[var(--text-primary)]">
          Signing out in <strong>{warnLeft ?? 0}</strong> seconds.
        </p>
      </OverlayModal>
    </>
  );
}
