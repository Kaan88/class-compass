import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LookPath, changedLookPath, lookChanges, overlaps } from '../../../../shared/themePackage/customLook.ts';
import { reasonOf } from '../../../lib/errors.ts';
import { call } from '../../../lib/api.ts';
import { lookTabGeneration } from '../../../lib/lookTab.ts';
import * as D from '../../../../shared/contracts/themeDesigns.ts';
import * as B from '../../../../shared/contracts/themeLooks.ts';
import { atPath, editOf, keepDraft, readDraft, reapply, sameSnapshot, setAtPath, type EditInput, type Pending, type SavedLook, type Snapshot } from './draft.ts';
import { lookDetails } from './feedback.tsx';
import { prepareDraft } from './prepareDraft.ts';

export const LOOK_EDIT_PAUSE_MS = 650;
export type Target = Pick<D.LookTarget, 'kind' | 'id'> & { role: 'teacher' | 'admin' };
export const getLook = ({ role, kind, id }: Target) => call(kind === 'build'
  ? role === 'teacher' ? B.teacherBuildLook : B.adminBuildLook
  : role === 'teacher' ? D.teacherDesignLook : D.adminDesignLook, { id });
const patchLook = ({ role, kind }: Target, input: EditInput) => call(kind === 'build'
  ? role === 'teacher' ? B.teacherEditBuildLook : B.adminEditBuildLook
  : role === 'teacher' ? D.teacherEditDesignLook : D.adminEditDesignLook, input);

function restorePath(snapshot: Snapshot, base: Snapshot, path: string): Snapshot {
  return {
    look: setAtPath(snapshot.look, path, atPath(base.look, path)),
    pins: [...new Set([...snapshot.pins.filter((pin) => !overlaps(pin, path)), ...base.pins.filter((pin) => overlaps(pin, path))])],
  };
}

export function useLookDraft(target: Target, starter: SavedLook, storageKey: string, onSaved?: () => void | Promise<unknown>, onPending?: (pending: boolean) => void) {
  const [stored] = useState(() => readDraft(storageKey));
  const [accountGeneration] = useState(lookTabGeneration);
  const [saved, setSaved] = useState(starter);
  const [draft, setDraft] = useState<Snapshot>(stored?.version === starter.version && starter.editable ? stored.draft : starter);
  const [conflict, setConflict] = useState<Pending | null>(() => {
    if (!stored || (stored.version === starter.version && starter.editable)) return null;
    // Compared as it would be saved: a space or Enter kept at the end of a text is no change.
    const { snapshot, blocked } = prepareDraft(stored.base, stored.draft);
    return !blocked.length && (sameSnapshot(stored.base, snapshot) || sameSnapshot(starter, snapshot)) ? null : stored;
  });
  const [writing, setWriting] = useState(false);
  const [problem, setProblem] = useState<unknown>(null);
  const [refused, setRefused] = useState(new Map<string, unknown>());
  const [storageFailed, setStorageFailed] = useState(false);
  const [before, setBefore] = useState<Snapshot[]>([]);
  const [after, setAfter] = useState<Snapshot[]>([]);
  const mounted = useRef(false);
  const busy = useRef(false);
  const burst = useRef<{ field: string; at: number } | null>(null);
  const latest = useRef({ saved, draft, conflict, onSaved, refused });
  useEffect(() => { latest.current = { saved, draft, conflict, onSaved, refused }; }, [saved, draft, conflict, onSaved, refused]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const prepared = useMemo(() => prepareDraft(saved, draft, [...refused.keys()]), [saved, draft, refused]);
  const ready = !sameSnapshot(saved, prepared.snapshot);
  const dirty = ready || prepared.blocked.length > 0;

  const forHistory = (value: Snapshot) => {
    const { saved: base, refused: fields } = latest.current;
    return [...fields].reduce((snapshot, [path, error]) => reasonOf(error) === 'NAME_IN_PROMPT'
      ? restorePath(snapshot, base, path) : snapshot, value);
  };

  const persist = useCallback((base: SavedLook, value: Snapshot, clash?: Pending | null) => {
    if (lookTabGeneration() !== accountGeneration) return;
    const pending = clash ?? { version: base.version, base: { look: base.look, pins: base.pins }, draft: value };
    const withheld = [...latest.current.refused.keys()];
    // A label the server refused stays only in the mounted field, never in tab storage or history.
    const privatePaths = withheld.filter((path) => reasonOf(latest.current.refused.get(path)) === 'NAME_IN_PROMPT');
    const cleaned = privatePaths.reduce((snapshot, path) => restorePath(snapshot, pending.base, path), pending.draft);
    const committed = prepareDraft(pending.base, cleaned, withheld).snapshot;
    setStorageFailed(!keepDraft(storageKey, sameSnapshot(pending.base, cleaned) ? null : { ...pending, draft: cleaned, committed }));
  }, [accountGeneration, storageKey]);

  const change = (value: Snapshot, action?: string | false) => {
    const { saved: base, draft: old } = latest.current;
    if (sameSnapshot(old, value)) return;
    const at = performance.now();
    const previous = burst.current;
    burst.current = action ? { field: action, at } : null;
    if (action !== false) {
      if (!action || previous?.field !== action || at - previous.at >= LOOK_EDIT_PAUSE_MS) {
        const snapshot = forHistory(old);
        setBefore((steps) => [...steps.slice(-29), snapshot]);
      }
      setAfter([]);
    }
    const kept = new Map([...latest.current.refused].filter(([path]) => !changedLookPath(old.look, value.look, path)));
    latest.current.draft = value;
    latest.current.refused = kept;
    setRefused(kept);
    setDraft(value);
    setProblem(null);
    persist(base, value);
    const { snapshot, blocked: remaining } = prepareDraft(base, value, [...kept.keys()]);
    onPending?.(busy.current || Boolean(latest.current.conflict) || !sameSnapshot(base, snapshot) || remaining.length > 0);
  };

  const receive = useCallback((next: SavedLook, sent?: Snapshot) => {
    const current = latest.current;
    const remaining = sent && !sameSnapshot(sent, current.draft)
      ? reapply({ base: sent, version: current.saved.version, draft: current.draft }, next)
      : next;
    latest.current = { ...current, saved: next, draft: remaining, conflict: null };
    setSaved(next);
    setDraft(remaining);
    setConflict(null);
    setProblem(null);
    persist(next, remaining);
    return current.onSaved?.();
  }, [persist]);

  const newer = useCallback((next: SavedLook) => {
    const current = latest.current;
    if (next.version === current.saved.version && next.editable === current.saved.editable) {
      // Picture changes can affect notices without changing the look version.
      setSaved(next);
      return;
    }
    const { snapshot, blocked } = prepareDraft(current.saved, current.draft, [...current.refused.keys()]);
    const settled = !blocked.length && (sameSnapshot(current.saved, snapshot) || sameSnapshot(next, snapshot));
    const draftToKeep = current.conflict ?? (settled ? null : { version: current.saved.version, base: current.saved, draft: current.draft });
    latest.current = { ...current, saved: next, draft: next, conflict: draftToKeep };
    setSaved(next);
    setDraft(next);
    setConflict(draftToKeep);
    burst.current = null;
    setBefore([]);
    setAfter([]);
    setProblem(null);
    persist(next, next, draftToKeep);
    void current.onSaved?.();
  }, [persist]);

  const perform = useCallback(async (operation: () => Promise<SavedLook>, sent?: Snapshot) => {
    if (busy.current || lookTabGeneration() !== accountGeneration) return;
    busy.current = true;
    setWriting(true);
    try {
      const next = await operation();
      if (mounted.current && lookTabGeneration() === accountGeneration) await receive(next, sent);
    } catch (error) {
      if (lookTabGeneration() !== accountGeneration) return;
      const reason = reasonOf(error);
      const { field, errors, pins } = lookDetails(error);
      const privateField = reason === 'NAME_IN_PROMPT' && field && /^(name|description)\.(en|tr)$/u.test(field) ? field : null;
      if (privateField && sent) {
        const rejectedLabel = atPath(sent.look, privateField);
        const redact = (item: Snapshot, base: Snapshot) => String(atPath(item.look, privateField)).trim() === rejectedLabel
          ? restorePath(item, base, privateField) : item;
        const pending = readDraft(storageKey);
        if (pending) {
          const cleaned = redact(pending.draft, pending.base);
          if (cleaned !== pending.draft) keepDraft(storageKey, sameSnapshot(pending.base, cleaned) ? null :
            { ...pending, draft: cleaned, committed: prepareDraft(pending.base, cleaned).snapshot });
        }
        if (mounted.current) {
          const base = latest.current.saved;
          const forget = (items: Snapshot[]) => items.map((item) => redact(item, base));
          setBefore(forget);
          setAfter(forget);
        }
      }
      if (!mounted.current) return;
      const current = latest.current;
      const rejected = privateField ? [privateField] : reason === 'THEME_LOOK_INVALID' ?
        errors?.flatMap(({ path, params }) => [path, ...['fg', 'bg', 'a', 'b'].flatMap((key) =>
          typeof params?.[key] === 'string' ? ['colors.' + params[key]] : [])]) :
        reason === 'THEME_LOOK_LOCKED' ? pins : undefined;
      const sentPaths = sent ? lookChanges(current.saved.look, sent.look) : [];
      const blocked = sentPaths.filter((path) => LookPath.safeParse(path).success &&
        rejected?.some((key) => overlaps(key, path)) &&
        (path === privateField ? String(atPath(current.draft.look, path)).trim() === atPath(sent?.look, path) :
          JSON.stringify(atPath(current.draft.look, path)) === JSON.stringify(atPath(sent?.look, path))));
      if (blocked.length) {
        const next = new Map(current.refused);
        for (const path of blocked) next.set(path, error);
        current.refused = next;
        setRefused(next);
        persist(current.saved, current.draft);
      } else if (!privateField || !sent) setProblem(error);
      if (reason === 'THEME_LOOK_CHANGED' || reason === 'THEME_LOOK_WAITING') {
        try {
          const next = await getLook(target);
          if (mounted.current && lookTabGeneration() === accountGeneration) newer(next);
        } catch { /* Retain draft and let Retry ask again. */ }
      }
    } finally {
      busy.current = false;
      if (mounted.current) setWriting(false);
    }
  }, [target, newer, receive, persist, storageKey, accountGeneration]);

  const pending = dirty || writing || Boolean(conflict);
  useEffect(() => { onPending?.(pending); }, [pending, onPending]);
  // Do not observe parent picture polling while a write is in flight.
  useEffect(() => {
    if (starter !== saved && !writing && starter.version >= saved.version) newer(starter);
  }, [starter, saved, writing, newer]);

  const flush = useCallback(() => {
    const current = latest.current;
    if (!current.saved.editable || current.conflict || busy.current) return;
    const sent = prepareDraft(current.saved, current.draft, [...current.refused.keys()]).snapshot;
    if (sameSnapshot(current.saved, sent)) return;
    void perform(() => patchLook(target, editOf(current.saved, sent)), sent);
  }, [perform, target]);

  const clearConflict = (apply: boolean) => {
    const current = latest.current;
    const pending = current.conflict;
    if (!pending) return;
    latest.current.conflict = null;
    setConflict(null);
    if (apply) change(reapply(pending, current.saved));
    persist(current.saved, latest.current.draft);
  };
  const undo = () => {
    const previous = before.at(-1);
    if (!previous) return;
    setBefore(before.slice(0, -1));
    setAfter([...after, forHistory(latest.current.draft)]);
    change(previous, false);
  };
  const redo = () => {
    const next = after.at(-1);
    if (!next) return;
    setAfter(after.slice(0, -1));
    setBefore([...before, forHistory(latest.current.draft)]);
    change(next, false);
  };
  const external = (operation: () => Promise<SavedLook>, preserveDraft = true) => {
    burst.current = null;
    const old = latest.current.draft;
    const history = forHistory(old);
    const sent = preserveDraft ? latest.current.saved : old;
    void perform(async () => {
      const next = await operation();
      if (mounted.current && !sameSnapshot(next, old)) {
        setBefore((steps) => [...steps.slice(-29), history]);
        setAfter([]);
      }
      return next;
    }, sent);
  };
  const discard = () => {
    if (latest.current.conflict) return clearConflict(false);
    change(latest.current.saved, false);
    setBefore([]);
    setAfter([]);
    setProblem(null);
  };
  const useSaved = (path: string) => {
    const { saved, draft, refused } = latest.current;
    // If a list contains one bad entry, keep the other entries that can save.
    const usable = prepareDraft(saved, draft, [...refused.keys()]).snapshot;
    change(restorePath(draft, usable, path));
  };
  const restore = (kind: 'reset' | 'undo') => external(() =>
    patchLook(target, { id: target.id, version: saved.version, edit: { kind } }), false);

  return { saved, draft, conflict, writing, problem, dirty, ready, blocked: prepared.blocked, preview: prepared.snapshot.look,
    refused, storageFailed, canUndo: before.length > 0, canRedo: after.length > 0,
    undo, redo, change, clearConflict, restore, discard, useSaved, external, flush };
}
