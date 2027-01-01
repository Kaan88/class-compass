import { LookSettings, changedLookPath, lookChanges, overlaps, validateLook } from '../../../../shared/themePackage/customLook.ts';
import { makeSoundPack, soundPackProblems } from '../../../../shared/themePackage/sound.ts';
import { SOUND_PARAM_LIMITS } from '../../../../shared/themePackage/limits.ts';
import { atPath, setAtPath, type Snapshot } from './draft.ts';

const usable = (look: LookSettings): LookSettings | null => {
  const parsed = LookSettings.safeParse(look);
  return parsed.success && validateLook(parsed.data).pkg ? parsed.data : null;
};

const palette = ['colors', 'scheme', 'avatar'];
const domain = (path: string) => palette.some((key) => overlaps(key, path)) ? 'palette' : path.split('.')[0]!;

/** Project onto the saved look, first trying the entire change, then related changes together,
 * then each independent path. Keep everything that can be validated without the refused value. */
export function prepareDraft(base: Snapshot, draft: Snapshot, withheld: readonly string[] = []) {
  let normalized = draft.look;
  for (const path of lookChanges(base.look, draft.look)) {
    const value = atPath(draft.look, path);
    if (withheld.some((key) => overlaps(path, key))) normalized = setAtPath(normalized, path, atPath(base.look, path));
    else if (typeof value === 'string' && /^(?:name|description|colors)\./u.test(path)) normalized = setAtPath(normalized, path, value.trim());
  }
  const edits = lookChanges(base.look, normalized);
  let look = edits.length ? usable(normalized) : base.look;
  const blocked = withheld.filter((path) => changedLookPath(base.look, draft.look, path));
  if (!look) {
    let accepted = base.look;
    const apply = (paths: readonly string[]) => usable(paths.reduce((value, path) => setAtPath(value, path, atPath(normalized, path)), accepted));
    const groups = new Map<string, string[]>();
    for (const path of edits) {
      const key = domain(path);
      const paths = groups.get(key);
      if (paths) paths.push(path);
      else groups.set(key, [path]);
    }
    const pinnedArrays = new Set<string>();
    for (const paths of groups.values()) {
      const batch = apply(paths);
      if (batch) { accepted = batch; continue; }
      for (const path of paths) {
        const trial = apply([path]);
        if (trial) { accepted = trial; continue; }
        // The server pins a whole list, but an unfinished entry need not prevent
        // saving valid changes to other entries of that same list.
        const wanted = atPath(normalized, path);
        const saved = atPath(accepted, path);
        if (Array.isArray(wanted) && Array.isArray(saved) && wanted.length === saved.length) {
          const entries = [...saved];
          for (const [i, value] of wanted.entries()) {
            const copy = entries.with(i, value);
            const partial = usable(setAtPath(accepted, path, copy));
            if (partial) { entries[i] = value; accepted = partial; }
          }
          if (changedLookPath(base.look, accepted, path)) pinnedArrays.add(path);
        }
        if (changedLookPath(normalized, accepted, path)) blocked.push(path);
      }
    }
    look = accepted;
    return projectPins(look, pinnedArrays);
  }
  return projectPins(look);

  function projectPins(look: LookSettings, pinnedArrays = new Set<string>()) {
    const heldPin = (path: string) => blocked.some((key) => overlaps(path, key) && !pinnedArrays.has(key));
    // An incomplete or refused radius must not save the loss of borrowed corners by itself.
    const shape = base.look.shape.borrowCorners && look.shape.radiusRem === base.look.shape.radiusRem &&
      look.shape.radiusSmRem === base.look.shape.radiusSmRem ? { ...look.shape, borrowCorners: true as const } : look.shape;
    return { snapshot: { look: shape === look.shape ? look : { ...look, shape }, pins: [...new Set([
      ...draft.pins.filter((path) => !heldPin(path)),
      ...base.pins.filter(heldPin),
    ])] }, blocked };
  }
}

const soundRanges = { root: SOUND_PARAM_LIMITS.rootHz, gain: SOUND_PARAM_LIMITS.gain, tempo: SOUND_PARAM_LIMITS.tempo };
export function nearestSound(look: LookSettings, path: string, requested: unknown) {
  const key = path.slice('sounds.'.length) as keyof typeof soundRanges;
  if (!/^sounds\.(root|gain|tempo)$/u.test(path) || !look.sounds || typeof requested !== 'number' || !Number.isFinite(requested)) return null;
  const [min, max] = soundRanges[key];
  const unit = key === 'gain' ? 1000 : key === 'tempo' ? 100 : 1;
  const start = Math.max(min * unit, Math.min(max * unit, Math.round(requested * unit)));
  for (let offset = 0; offset <= (max - min) * unit + 1; offset++) {
    for (const candidate of offset ? [start - offset, start + offset] : [start]) {
      const value = candidate / unit;
      if (value < min || value > max) continue;
      const pack = { ...look.sounds, [key]: value };
      if (soundPackProblems(makeSoundPack(pack, pack.overrides)).length === 0) return value;
    }
  }
  return null;
}
