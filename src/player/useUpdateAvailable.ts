import { useEffect, useState } from 'react';
import { getAppInfo } from '../data/app-info';
import type { UpdateReport } from '../shared/release-updates';
import { applyUpdateCheck } from './update-check-state';
import type { UpdateCheckState } from './update-check-state';

/** A release rarely lands twice an hour, and the first check happens at launch. */
const POLL_MS = 45 * 60 * 1000;
/** A failed lookup is retried soon instead of waiting for the next long poll. */
const RETRY_MS = 90 * 1000;
/** Shared across every caller so the release API is asked once per launch. */
let state: UpdateCheckState = {};
let pending: Promise<UpdateReport> | undefined;
const listeners = new Set<(value: boolean) => void>();

export function lastSuccessfulUpdateCheck() { return state.lastSuccessfulAt; }

export function checkUpdates(): Promise<UpdateReport> {
  if (pending) return pending;
  pending = Promise.resolve().then(() => window.luma?.updates?.check()).catch(() => undefined).then((value) => {
    const report: UpdateReport = value ?? { state: 'unavailable', mode: 'manual' };
    const previous = state;
    state = applyUpdateCheck(state, report, Date.now());
    if (previous.available !== state.available && state.available !== undefined) {
      for (const listener of listeners) listener(state.available);
    }
    return report;
  }).finally(() => { pending = undefined; });
  return pending;
}

/**
 * True while GitHub reports a newer release than the installed build. Only a real
 * installation asks: a source build has no release to point at, and its own update
 * screen must keep answering whatever the user asks it there.
 */
export function useUpdateAvailable(enabled = true) {
  const [available, setAvailable] = useState(state.available ?? false);
  useEffect(() => {
    if (!enabled || !window.luma?.updates) return;
    let active = true, timer = 0, retry = 0;
    // Every look at the window is a cheap moment to ask again: a release published
    // while Luma sat in the background must light the badge without a restart.
    const refresh = () => {
      window.clearTimeout(retry);
      void checkUpdates().then((report) => {
        // Only an answer we never got is worth repeating soon; a clear "current"
        // waits for the next long poll instead of hammering the release API.
        if (!active || report.state !== 'unavailable') return;
        retry = window.setTimeout(refresh, RETRY_MS);
      });
    };
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    void getAppInfo().then((info) => {
      if (!active || info.mode !== 'desktop') return;
      listeners.add(setAvailable);
      if (state.available !== undefined) setAvailable(state.available);
      refresh();
      timer = window.setInterval(refresh, POLL_MS);
      document.addEventListener('visibilitychange', onVisible);
      window.addEventListener('online', refresh);
    }, () => {});
    return () => {
      active = false;
      listeners.delete(setAvailable);
      window.clearInterval(timer);
      window.clearTimeout(retry);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', refresh);
    };
  }, [enabled]);
  return available;
}
