'use client';

// useNow — a shared ticking clock for UI that displays the current time.
//
// Implemented as an external store rather than `useState` + `useEffect` so it
// never calls setState inside an effect (the cascading-render pattern this
// codebase lints against), and so every consumer shares a single interval.
// `getServerSnapshot` returns null, which makes the server render and the
// first client render agree — callers show a placeholder until the first tick.

import { useSyncExternalStore } from 'react';

let current: number = Date.now();
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!timer) {
    timer = setInterval(() => {
      current = Date.now();
      listeners.forEach((l) => l());
    }, 60_000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

const getSnapshot = () => current;
const getServerSnapshot = () => null;

/** Current epoch ms, refreshed once a minute. `null` until mounted. */
export function useNow(): number | null {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
