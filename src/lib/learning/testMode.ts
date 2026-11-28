/**
 * "A protected test is open" — a tiny client-side flag. The lesson test sets
 * it while a learner is answering; Pluto (AssistantWidget) hides itself while
 * it is on (Online Learning BRD FR-15). Client-safe, no imports.
 */

import { useSyncExternalStore } from 'react';

let active = false;
const listeners = new Set<() => void>();

export function setTestMode(on: boolean) {
  if (active === on) return;
  active = on;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

export function useTestMode(): boolean {
  return useSyncExternalStore(subscribe, () => active, () => false);
}
