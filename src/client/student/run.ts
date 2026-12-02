/**
 * The save runner of the student screens (S14d, D-151), on its own since S26c (D-191): My goals (part
 * of the page's first load) needs only this, while the text checks in `common.tsx` belong to the
 * writing screens, which are lazy chunks.
 *
 * S47d (D-275): a save that could not reach the server (no connection, a busy or failing server) keeps
 * the child's words, because the screen stays as it is, and leaves a "could not be saved" failure here
 * with its Try again. The page shell shows it in place (`SaveFailed.tsx`, role alert) instead of the
 * error toast, until a save works, Try again is pressed or the child goes to another screen. A refusal (the
 * server said why, e.g. a kind-words check) is not a failure of this kind: its toast says what to change.
 */
import { useCallback, useRef, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../lib/api.ts';
import { errorText } from '../lib/errors.ts';
import { useI18n } from '../lib/i18n.tsx';
import { showToast } from '../lib/toast.ts';
import { STUDENT_PAGE_KEY } from './keys.ts';

/** True when the request got no answer about itself: offline, timed out, a busy or a failing server. */
export function couldNotReach(err: unknown): boolean {
  if (err instanceof TypeError) return true;
  if (err instanceof ApiError) return err.status === 0 || err.status === 408 || err.status === 429 || err.status >= 500;
  return false;
}

export interface SaveFailure {
  /** Does the save again (a form's own Save, so what follows a save, e.g. going back, follows too). */
  retry: () => void;
  /** Leave could not reach the server: its own line, "You have not left yet." (S49, D-290). */
  leave?: boolean;
}

let failure: SaveFailure | null = null;
const listeners = new Set<() => void>();

export function setSaveFailure(next: SaveFailure | null) {
  if (failure === next) return;
  failure = next;
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** The save that could not be done just now, or null. */
export const useSaveFailure = () =>
  useSyncExternalStore(
    subscribe,
    () => failure,
    () => null,
  );

/**
 * Try again with the form as it is now (S47 review): a form calls `keep(save)` on every render and
 * passes `retry` to `run`. Try again then does the latest Save, which reads the words the child has
 * typed since and only the files still waiting, never the Save of the render where it failed (that
 * one still held files already saved, or words since changed).
 */
export function useLatestSave(): { keep: (save: () => unknown) => void; retry: () => void } {
  const latest = useRef<() => unknown>(() => undefined);
  const retry = useCallback(() => void latest.current(), []);
  const keep = useCallback((save: () => unknown) => {
    latest.current = save;
  }, []);
  return { keep, retry };
}

export type StudentRun = <T>(fn: () => Promise<T>, success?: string, retry?: () => void) => Promise<T | undefined>;

/**
 * Run a student action and refresh the page (a revoked link then shows the "no longer works" page).
 * A failure resolves to undefined and says why: a refusal in a translated error toast, no answer in place. `retry` is what Try again does
 * when the server could not be reached: a form passes its own Save; without it the same request is
 * sent again.
 */
export function useStudentRun(): StudentRun {
  const { t } = useI18n();
  const qc = useQueryClient();
  const run: StudentRun = async (fn, success, retry) => {
    setSaveFailure(null);
    try {
      const r = await fn();
      if (success) showToast({ message: success, kind: 'success' });
      return r;
    } catch (err) {
      // No answer: the line in place says it, with Try again (a toast at the bottom would cover it).
      if (couldNotReach(err)) setSaveFailure({ retry: retry ?? (() => void run(fn, success)) });
      else showToast({ message: errorText(t, err), kind: 'error' });
      return undefined;
    } finally {
      void qc.invalidateQueries({ queryKey: STUDENT_PAGE_KEY });
    }
  };
  return run;
}
