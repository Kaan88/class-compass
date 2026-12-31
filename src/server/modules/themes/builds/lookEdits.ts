import type { z } from 'zod';
import type { LookEdit } from '../../../../shared/contracts/themeLooks.ts';
import { changedLookPath, lookChanges, overlaps, type LookHistory, type LookSettings, validateLook } from '../../../../shared/themePackage/customLook.ts';
import { inspectPalette } from '../../../../shared/themePackage/customPalette.ts';
import { PACKAGE_COLOR_TOKENS } from '../../../../shared/themePackage/tokens.ts';
import type { Db } from '../../../db/client.ts';
import { conflict, invalid } from '../../../lib/errors.ts';
import { promptGuard } from './privacy.ts';

export type Edit = z.infer<typeof LookEdit>['edit'];
export function checkLookLabels(db: Db, look: Pick<LookSettings, 'name' | 'description'>, before?: LookSettings) {
  const guard = promptGuard(db, { singleLetterLabels: false });
  for (const field of ['name', 'description'] as const) {
    for (const lang of ['en', 'tr'] as const) {
      if (look[field][lang] !== before?.[field][lang]) guard([look[field][lang]], false, [field + '.' + lang]);
    }
  }
}

export function revisedLook(db: Db, before: LookSettings, history: LookHistory | undefined, edit: Edit, manual: boolean) {
  const locked = history?.locked ?? [];
  const next = edit.kind === 'set' ? edit.look : edit.kind === 'reset' ? history?.original : history?.previous;
  if (!next) throw conflict('There is no earlier look to restore', { reason: 'THEME_LOOK_NO_HISTORY' });
  const changes = lookChanges(before, next);
  checkLookLabels(db, next, before);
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
    if (pins.some((path) => !changedLookPath(before, next, path) || release.has(path)) ||
        [...release].some((path) => !locked.includes(path))) {
      throw invalid('Pins must identify changed values or existing pins to release', { reason: 'THEME_LOOK_PINS' });
    }
    nextLocks = locked.filter((path) => !release.has(path));
    const kept = nextLocks.filter((path) => changes.some((change) => overlaps(path, change) &&
      !pins.some((pin) => pin === change || change.startsWith(pin + '.'))));
    if (kept.length) throw conflict('Review the hand-set values before changing them', { reason: 'THEME_LOOK_LOCKED', pins: kept });
    nextLocks = [...new Set([...nextLocks, ...pins])];
  }
  return { next, history: { ...history, original: history?.original ?? before, previous: before, previousLocks: locked,
    locked: nextLocks } satisfies LookHistory };
}
