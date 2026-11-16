/**
 * Browser half of the session policy (security audit 2026-11-07, H1).
 * Shared by SessionGuard, the login page and the sign-out buttons.
 *
 * - Per-tab sign-in marker (sessionStorage): closing the tab — or the browser
 *   restoring a closed tab later — needs a fresh sign-in. Reloads and in-app
 *   navigation keep the marker. A new tab opened while another signed-in tab
 *   is still open is let in after a quick BroadcastChannel handshake.
 * - Last user activity (localStorage, shared by all tabs) drives the 30-minute
 *   idle sign-out and the activity-only token renewal.
 */

export const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
export const IDLE_WARNING_MS = 60 * 1000;
export const REFRESH_EVERY_MS = 5 * 60 * 1000;
/** A reload/navigation re-mounts the page within this window; longer means the tab was closed. */
export const RELOAD_GRACE_MS = 60 * 1000;

const TAB_KEY = 'hrms-tab-signed-in';
const HIDDEN_AT_KEY = 'hrms-tab-hidden-at';
export const ACTIVITY_KEY = 'hrms-last-activity';
export const REFRESH_KEY = 'hrms-last-refresh';
export const CHANNEL = 'hrms-session';

function safe<T>(fn: () => T, fallback: T): T {
  try { return fn(); } catch { return fallback; }
}

export function markTabSignedIn() {
  safe(() => {
    sessionStorage.setItem(TAB_KEY, '1');
    sessionStorage.removeItem(HIDDEN_AT_KEY);
    localStorage.setItem(ACTIVITY_KEY, String(Date.now()));
    localStorage.setItem(REFRESH_KEY, String(Date.now()));
  }, undefined);
}

export function clearTabMarker() {
  safe(() => { sessionStorage.removeItem(TAB_KEY); sessionStorage.removeItem(HIDDEN_AT_KEY); }, undefined);
  clearRememberedFilters();
}

/** Prefixes of the list-page filters remembered per tab (FilterMemory, usePersistedState). */
const FILTER_KEY_PREFIXES = ['filters:', 'filterstate:'];

/**
 * Forget every page's remembered filters in this tab. Called on sign-out and
 * again on sign-in, so the next session (same user or another one) always
 * starts with each page's default filters.
 */
export function clearRememberedFilters() {
  safe(() => {
    const keys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && FILTER_KEY_PREFIXES.some((p) => k.startsWith(p))) keys.push(k);
    }
    keys.forEach((k) => sessionStorage.removeItem(k));
  }, undefined);
}

export function noteTabHidden() {
  safe(() => sessionStorage.setItem(HIDDEN_AT_KEY, String(Date.now())), undefined);
}

/** True when this tab was signed in and is only being reloaded / navigated. */
export function tabMarkerValid(): boolean {
  return safe(() => {
    if (sessionStorage.getItem(TAB_KEY) !== '1') return false;
    const hiddenAt = Number(sessionStorage.getItem(HIDDEN_AT_KEY) || 0);
    return !hiddenAt || Date.now() - hiddenAt < RELOAD_GRACE_MS;
  }, false);
}

export function lastActivity(): number {
  return safe(() => Number(localStorage.getItem(ACTIVITY_KEY) || 0), 0);
}

/** Ask other open tabs whether a signed-in tab exists; resolves false after `waitMs`. */
export function anotherTabSignedIn(waitMs = 400): Promise<boolean> {
  if (typeof BroadcastChannel === 'undefined') return Promise.resolve(false);
  return new Promise((resolve) => {
    const ch = new BroadcastChannel(CHANNEL);
    const done = (v: boolean) => { clearTimeout(t); ch.close(); resolve(v); };
    ch.onmessage = (e) => { if (e.data?.type === 'alive') done(true); };
    const t = setTimeout(() => done(false), waitMs);
    ch.postMessage({ type: 'ping' });
  });
}

function broadcast(type: string) {
  safe(() => { const ch = new BroadcastChannel(CHANNEL); ch.postMessage({ type }); ch.close(); }, undefined);
}

let leaving = false;

/** True once this tab has started signing out — its own "signed-out" broadcast must not redirect it a second time. */
export function isSigningOut() {
  return leaving;
}

/**
 * Sign out and go to the login page.
 *  - 'device' (Sign Out button): this browser only — its cookie and location
 *    pass are cleared. Other people / devices signed in with the same login
 *    keep working (a shared HR login was signing everyone out mid-work).
 *  - 'everywhere': revokes every session of this user on the server.
 *  - 'browser' (idle timeout, reopened tab): clears this browser's cookie only.
 */
export async function signOut(mode: 'device' | 'everywhere' | 'browser', reason?: 'expired') {
  if (leaving) return;
  leaving = true;
  try {
    await fetch(mode === 'everywhere' ? '/api/auth/logout' : `/api/auth/logout?scope=${mode}`, { method: 'POST' });
  } catch { /* still leave */ }
  clearTabMarker();
  broadcast('signed-out');
  window.location.replace(reason ? `/login?${reason}=1` : '/login');
}

/** Redirect to login without calling the server (it already said the session is gone). */
export function sessionGone() {
  if (leaving) return;
  leaving = true;
  clearTabMarker();
  broadcast('signed-out');
  window.location.replace('/login?expired=1');
}
