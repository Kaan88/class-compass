import type { z } from 'zod';
import type { LookEdit } from '../../../../shared/contracts/themeLooks.ts';
import { applyCornerEdit, changedLookPath, lookChanges, scopedLook, LookSettings, type LookHistory, validateLook } from '../../../../shared/themePackage/customLook.ts';
import { inspectPalette } from '../../../../shared/themePackage/customPalette.ts';
import { PACKAGE_COLOR_TOKENS } from '../../../../shared/themePackage/tokens.ts';
import type { Db } from '../../../db/client.ts';
import { conflict, invalid } from '../../../lib/errors.ts';
import { promptGuard } from './privacy.ts';

export type Edit = z.infer<typeof LookEdit>['edit'];
type BuiltinLabels = { original: LookSettings; name: LookSettings['name'] };

export function checkLookLabels(db: Db, look: Pick<LookSettings, 'name' | 'description'>, before?: LookSettings, builtin?: BuiltinLabels) {
  const guard = promptGuard(db, { singleLetterLabels: false });
  for (const field of ['name', 'description'] as const) {
    for (const lang of ['en', 'tr'] as const) {
      const label = look[field][lang];
      if (label === before?.[field][lang] || label === builtin?.original[field][lang]) continue;
      guard([label], false, [field + '.' + lang], field === 'name' ? builtin?.name[lang] : undefined);
    }
  }
}

/** Keep pins during model edits but explain when the requested look cannot coexist with them. */
export function proposedLook(before: LookSettings, patch: unknown, fields: readonly string[], pins: readonly string[], replaceGroups = false) {
  const project = (locks: readonly string[]) => LookSettings.safeParse(scopedLook(before, patch, fields, locks, replaceGroups));
  const proposed = project(pins);
  const requested = pins.length ? project([]) : proposed;
  const keptPins = requested.success ? pins.filter((path) => {
    if (changedLookPath(before, requested.data, path) &&
        (!proposed.success || changedLookPath(requested.data, proposed.data, path))) return true;
    // If a differently sized list cannot be merged, say which float pin held back the list.
    return path.startsWith('ambient.moves.') && proposed.success &&
      changedLookPath(before, requested.data, 'ambient.moves') &&
      !changedLookPath(before, proposed.data, 'ambient.moves') &&
      before.ambient?.moves?.length !== requested.data.ambient?.moves?.length;
  }) : [];
  const blocksScheme = keptPins.includes('scheme') && requested.success &&
    (requested.data.scheme ?? 'light') !== (before.scheme ?? 'light');
  const blockingPins: string[] = blocksScheme ? ['scheme'] : [];
  if (!blocksScheme && keptPins.length && requested.success &&
      (!proposed.success || !validateLook(proposed.data).pkg) && validateLook(requested.data).pkg) {
    // Start from the valid full proposal; keep each old pin if doing so still leaves a valid look.
    const retained: string[] = [];
    for (const pin of keptPins) {
      const trial = project([...retained, pin]);
      if (trial.success && validateLook(trial.data).pkg) retained.push(pin);
      else blockingPins.push(pin);
    }
  }
  return { proposed, keptPins, blockingPins };
}

export function revisedLook(db: Db, before: LookSettings, history: LookHistory | undefined, edit: Edit, manual: boolean, version = history?.version ?? 1, builtin?: BuiltinLabels) {
  const locked = history?.locked ?? [];
  const next = edit.kind === 'set' ? applyCornerEdit(before, edit.look) : edit.kind === 'reset' ? history?.original : history?.previous;
  if (!next) throw conflict('There is no earlier look to restore', { reason: 'THEME_LOOK_NO_HISTORY' });
  const changes = lookChanges(before, next);
  checkLookLabels(db, next, before, builtin);
  const { report, pkg } = validateLook(next);
  if (!pkg) {
    const errors = report.errors.slice(0, 20).map(({ code, path, params }) => ({ code, path, params }));
    const tokens = PACKAGE_COLOR_TOKENS.filter((token) => changes.includes('colors.' + token))
      .filter((token) => errors.some(({ path, params }) => path === 'colors.' + token ||
        ['a', 'b', 'fg', 'bg', 'or'].some((field) => params?.[field] === token)));
    const suggestions = tokens.slice(0, 6).map((token) => ({ token, ...inspectPalette(next, token) }));
    throw invalid('The look does not pass the theme rules', { reason: 'THEME_LOOK_INVALID', errors, suggestions });
  }
  let nextLocks = locked;
  if (edit.kind === 'reset') nextLocks = history?.originalLocks ?? [];
  if (edit.kind === 'undo') nextLocks = history?.previousLocks ?? [];
  if (manual && edit.kind === 'set') {
    const pins = edit.pins ?? [], release = new Set(edit.releasePins ?? []);
    if (pins.some((path) => release.has(path)) || [...release].some((path) => !locked.includes(path))) {
      throw invalid('A pin cannot be set and released together, and only existing pins can be released', { reason: 'THEME_LOOK_PINS' });
    }
    nextLocks = locked.filter((path) => !release.has(path));
    const named = (path: string) => pins.some((pin) => pin === path || path.startsWith(pin + '.'));
    const kept = nextLocks.filter((path) => changedLookPath(before, next, path) && !named(path) &&
      changes.some((change) => (change.startsWith(path + '.') || path.startsWith(change + '.')) && !named(change)));
    if (kept.length) throw conflict('Review the hand-set values before changing them', { reason: 'THEME_LOOK_LOCKED', pins: kept });
    nextLocks = [...new Set([...nextLocks, ...pins])];
  }
  if (!changes.length && nextLocks.length === locked.length && nextLocks.every((path) => locked.includes(path))) {
    return { next, history: undefined };
  }
  return { next, history: { ...history, original: history?.original ?? before, previous: before, previousLocks: locked,
    locked: nextLocks, version: version + 1 } satisfies LookHistory };
}
