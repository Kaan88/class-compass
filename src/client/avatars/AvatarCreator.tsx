/**
 * The avatar creator: ready-made avatars family by family or one made part by part (a person or a
 * character), with a live large preview and a card-size preview, Randomise, a "Surprise me" per part,
 * Undo and Save; parts that need an achievement say which one unlocks them. One editor for both sides
 * (D-355): the student page's "My avatar" (`student/AvatarPanel.tsx`) and the teacher's "Change avatar"
 * (`modules/avatars/ChangeAvatarDialog.tsx`). It knows neither side: how it is saved, what a failed save
 * does and the words that speak to the child or to the teacher (`AvatarCreatorWords`) come from outside.
 * It is part of the student page's bundle, so nothing of the teacher area may be imported here.
 *
 * S17c (D-169): the choices are pictures, not words. Families are buttons with a thumbnail, in the
 * theme's order (S17a `avatarFamiliesFirst`); the ready-made avatars are shown one family at a time; every
 * other part is a labelled radio group (native radios: arrow keys move, the screen reader reads the
 * part and the option) of colour swatches, pictures of the avatar with that option, or close-ups of the
 * face for eyes, mouth, brows, glasses and cheeks. Every choice is at least `--cc-touch` big and the
 * chosen one is marked by a tick and a frame, not by colour alone.
 *
 * `simple` (S47c, D-272): ready-made avatars and "Surprise me" only. No grey buttons (D-267): Undo with
 * nothing to undo says so, and Save pressed again while saving is ignored (`aria-busy`).
 */
import { useMemo, useState, type ReactNode } from 'react';
import { AVATAR_UNLOCKS, COLOUR_NAMES, CREATURE_FAMILIES, EYE_COLOUR_NAMES, EYE_COLOUR_SWATCH, HAIR_COLOUR_NAMES, OPTION_NAMES, PART_LABELS, SKIN_NAMES, describeAvatar, normaliseAvatar, randomCreature, randomPerson, storableAvatar, type AvatarSpecValue, type CreatureFamily } from '../../shared/avatars.ts';
import { DEFAULT_ACHIEVEMENTS } from '../../shared/achievements.ts';
import { pickText } from '../../shared/i18n/index.ts';
import { useI18n } from '../lib/i18n.tsx';
import { Button } from '../ui/Button.tsx';
import { IconImage, IconLock } from '../ui/icons.tsx';
import { useTheme } from '../themes/index.tsx';
import { AvatarArt } from './AvatarArt.tsx';
import { familyOrder, pickerParts, readyMadeGroups, setPart, surpriseOptions, type PickerPart } from './avatarPicker.ts';

/** The words that differ between a child making their own avatar and a teacher making it for a child. */
export interface AvatarCreatorWords {
  makeOwn: string;
  save: string;
  /** Under a part, after the option's name: which achievement unlocks it. */
  unlockWith: (achievement: string) => string;
  /** Shown while an approved own picture is what the class sees. */
  pictureInUse: string;
}
type Locale = 'en' | 'tr';
const partLabel = (key: string, locale: Locale) => pickText(PART_LABELS[key as keyof typeof PART_LABELS], locale);
const optionName = (p: PickerPart, o: string, locale: Locale): string => {
  if (p.kind === 'colour') return COLOUR_NAMES[o as keyof typeof COLOUR_NAMES]?.[locale] ?? o;
  if (p.kind === 'skin') return SKIN_NAMES[o as keyof typeof SKIN_NAMES]?.[locale] ?? o;
  if (p.kind === 'hair') return HAIR_COLOUR_NAMES[o as keyof typeof HAIR_COLOUR_NAMES]?.[locale] ?? o;
  if (p.kind === 'eye') return EYE_COLOUR_NAMES[o as keyof typeof EYE_COLOUR_NAMES]?.[locale] ?? o;
  return OPTION_NAMES[`${p.key}.${o}`]?.[locale] ?? o;
};
/** The swatch's avatar colour token (every one exists in every theme: `avatars-badges.test.tsx`). */
const token = (t: string) => `var(--cc-${t})`;
const swatchColour = (p: PickerPart, o: string) => (p.kind === 'eye' ? EYE_COLOUR_SWATCH[o as keyof typeof EYE_COLOUR_SWATCH] : token(p.kind === 'skin' ? `avatar-skin-${o.replace('skin', '')}` : p.kind === 'hair' ? `avatar-hair-${o}` : `avatar-${o}`));

const badgeName = (key: string, locale: Locale) => {
  const d = DEFAULT_ACHIEVEMENTS.find((x) => x.key === key);
  return d ? pickText(d.name, locale) : key;
};

/** Family buttons with a thumbnail (the first ready-made of the family), in the theme's order. */
function FamilyTabs({ families, value, onChange, idPrefix }: { families: readonly CreatureFamily[]; value: CreatureFamily; onChange: (f: CreatureFamily) => void; idPrefix: string }) {
  const { t, locale } = useI18n();
  const groups = readyMadeGroups(families);
  return (
    <div className="cc-avatar-families" role="group" aria-label={t('avatar.families')} data-testid={`${idPrefix}-families`}>
      {groups.map(({ family, avatars }) => (
        <button key={family} type="button" className="cc-avatar-family" aria-pressed={family === value} onClick={() => onChange(family)} data-testid={`${idPrefix}-family-${family}`}>
          <AvatarArt spec={avatars[0]!} size="100%" />
          <span>{OPTION_NAMES[`family.${family}`]?.[locale] ?? family}</span>
        </button>
      ))}
    </div>
  );
}

/** One part as a labelled radio group of swatches or pictures. */
function PartChoice({ part, draft, onChoose, isLocked, unlockOf, unlockWith, onSurprise }: { part: PickerPart; draft: AvatarSpecValue; onChoose: (v: string) => void; isLocked: (p: string, o: string) => boolean; unlockOf: (p: string, o: string) => string | undefined; unlockWith: AvatarCreatorWords['unlockWith']; onSurprise: () => void }) {
  const { t, locale } = useI18n();
  const label = partLabel(part.key, locale);
  const value = (normaliseAvatar(draft) as unknown as Record<string, string>)[part.key];
  const locked = part.options.filter((o) => unlockOf(part.key, o));
  return (
    <fieldset className="cc-avatar-part" data-testid={`avatar-part-${part.key}`}>
      <legend className="cc-avatar-part__legend">{label}</legend>
      <div className={`cc-avatar-options cc-avatar-options--${part.kind === 'picture' || part.kind === 'face' ? 'pictures' : 'swatches'}${part.kind === 'eye' ? ' cc-avatar-options--named' : ''}`}>
        {part.options.map((o) => {
          const name = optionName(part, o, locale);
          const off = isLocked(part.key, o);
          return (
            <label key={o} className="cc-avatar-opt">
              <input type="radio" className="cc-visually-hidden" name={`avatar-${part.key}`} value={o} checked={value === o} disabled={off} onChange={() => onChoose(o)} />
              <span className="cc-avatar-opt__pic" aria-hidden="true">
                {part.kind === 'picture' || part.kind === 'face' ? (
                  <AvatarArt spec={setPart(draft, part.key, o)} size="100%" zoom={part.kind === 'face' ? 'face' : undefined} />
                ) : (
                  <span className="cc-avatar-swatch" style={{ background: swatchColour(part, o) }} />
                )}
                {off ? (
                  <span className="cc-avatar-opt__lock">
                    <IconLock />
                  </span>
                ) : null}
              </span>
              {/* Eye colours are named on screen (S53); the radio's own name is read once. */}
              {part.kind === 'eye' ? (
                <span className="cc-avatar-opt__name" aria-hidden="true">
                  {name}
                </span>
              ) : null}
              <span className="cc-visually-hidden">{name}</span>
            </label>
          );
        })}
      </div>
      {locked.length ? (
        <ul className="cc-avatar-unlocks cc-muted">
          {locked.map((o) => {
            const k = unlockOf(part.key, o)!;
            return <li key={o}>{`${optionName(part, o, locale)}: ${isLocked(part.key, o) ? unlockWith(badgeName(k, locale)) : t('avatar.unlocked')}`}</li>;
          })}
        </ul>
      ) : null}
      {/* After the options in the DOM too, so the tab order matches what is drawn (WCAG 2.4.3). */}
      <Button size="small" variant="ghost" className="cc-avatar-part__surprise" onPress={onSurprise} aria-label={t('avatar.surprisePart', { part: label })}>
        {t('avatar.surprise')}
      </Button>
    </fieldset>
  );
}
/**
 * The avatar being made and where the creator stands. Kept outside `AvatarCreator`, so the student page
 * can close and open the creator without losing what the child made.
 */
export function useAvatarDraft(start: AvatarSpecValue) {
  const [tab, setTab] = useState<'ready' | 'make'>('ready');
  const [draft, setDraft] = useState<AvatarSpecValue>(normaliseAvatar(start));
  const [history, setHistory] = useState<AvatarSpecValue[]>([]);
  /** Undo pressed with nothing to undo says so (D-267). */
  const [nothingToUndo, setNothingToUndo] = useState(false);
  // Theme sets (S17a, D-166): only the order changes; nothing is hidden and saved avatars never change.
  const first = useTheme().sets?.avatarFamiliesFirst;
  const firstKey = first?.join(',') ?? '';
  const families = useMemo(() => familyOrder(first), [firstKey]);
  const groups = useMemo(() => readyMadeGroups(first), [firstKey]);
  const [readyFamily, setReadyFamily] = useState<CreatureFamily>(families[0]!);
  const [makeFamily, setMakeFamily] = useState<CreatureFamily>(draft.type === 'creature' ? draft.family : families[0]!);
  const change = (next: AvatarSpecValue) => {
    setHistory((h) => [...h.slice(-19), draft]);
    setNothingToUndo(false);
    setDraft(next);
    if (next.type === 'creature') setMakeFamily(next.family);
  };
  const undo = () => {
    const prev = history[history.length - 1];
    if (!prev) return setNothingToUndo(true);
    setHistory((h) => h.slice(0, -1));
    setDraft(prev);
  };
  return { tab, setTab, draft, change, undo, nothingToUndo, families, groups, readyFamily, setReadyFamily, makeFamily, setMakeFamily };
}

export function AvatarCreator({
  making,
  earned: earnedKeys,
  pictureInUse,
  name,
  words,
  simple = false,
  saving,
  onSave,
  problem,
}: {
  making: ReturnType<typeof useAvatarDraft>;
  /** Keys of the achievements the child has (the server checks again). */
  earned: readonly string[];
  pictureInUse: boolean;
  /** The child's name, under the card-size preview. */
  name: string;
  words: AvatarCreatorWords;
  /** Ready-made avatars only (S47c, D-272). */
  simple?: boolean;
  saving: boolean;
  onSave: (spec: AvatarSpecValue) => void;
  /** Why the last save did not work, beside the buttons (the student page has its own place for it). */
  problem?: ReactNode;
}) {
  const { t, locale } = useI18n();
  const { tab, setTab, draft, change, undo, nothingToUndo, families, groups, readyFamily, setReadyFamily, makeFamily, setMakeFamily } = making;
  const earned = new Set(earnedKeys);
  const unlockOf = (part: string, o: string) => AVATAR_UNLOCKS[`${part}.${o}`];
  const isLocked = (part: string, o: string) => {
    const k = unlockOf(part, o);
    return k !== undefined && !earned.has(k);
  };
  const surprise = (p: PickerPart) => {
    const ok = surpriseOptions(draft, p, isLocked);
    if (ok.length) change(setPart(draft, p.key, ok[Math.floor(Math.random() * ok.length)]!));
  };
  const readyAvatars = groups.find((g) => g.family === readyFamily)?.avatars ?? [];
  const speciesPart: PickerPart = { key: 'species', kind: 'picture', options: CREATURE_FAMILIES[makeFamily] };
  return (
    <div className="cc-stack" data-testid="avatar-creator">
      {pictureInUse ? (
        <p className="cc-card" data-testid="avatar-saved-for-later" data-cc-solid="">
          <IconImage /> {words.pictureInUse}
        </p>
      ) : null}
      {simple ? null : (
        <div className="cc-row" role="group" aria-label={t('avatar.how')}>
          <Button variant={tab === 'ready' ? 'primary' : 'secondary'} aria-pressed={tab === 'ready'} onPress={() => setTab('ready')} data-testid="avatar-tab-ready">
            {t('avatar.readyMade')}
          </Button>
          <Button variant={tab === 'make' ? 'primary' : 'secondary'} aria-pressed={tab === 'make'} onPress={() => setTab('make')} data-testid="avatar-tab-make">
            {words.makeOwn}
          </Button>
        </div>
      )}
      <div className="cc-avatar-preview">
        <AvatarArt spec={draft} size={160} title={describeAvatar(draft, locale)} />
        <div className="cc-stack cc-avatar-preview__card" aria-hidden="true">
          <span className="cc-avatar cc-avatar--art">
            <AvatarArt spec={draft} size="100%" />
          </span>
          <span className="cc-muted">{name}</span>
        </div>
      </div>
      {tab === 'ready' || simple ? (
        <>
          <FamilyTabs families={families} value={readyFamily} onChange={setReadyFamily} idPrefix="avatar-ready" />
          <ul className="cc-avatar-grid" aria-label={`${t('avatar.readyMade')}: ${OPTION_NAMES[`family.${readyFamily}`]?.[locale] ?? readyFamily}`} data-testid="avatar-ready-list">
            {readyAvatars.map((spec, i) => (
              <li key={i}>
                <button type="button" className="cc-avatar-choice" aria-label={describeAvatar(spec, locale)} aria-pressed={JSON.stringify(spec) === JSON.stringify(draft)} onClick={() => change(spec)} data-testid="avatar-ready">
                  <AvatarArt spec={spec} size="100%" />
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="cc-stack">
          <div className="cc-row" role="group" aria-label={partLabel('type', locale)}>
            <Button variant={draft.type === 'person' ? 'primary' : 'secondary'} aria-pressed={draft.type === 'person'} onPress={() => change(randomPerson(Math.random))} data-testid="avatar-type-person">
              {t('avatar.person')}
            </Button>
            <Button variant={draft.type === 'creature' ? 'primary' : 'secondary'} aria-pressed={draft.type === 'creature'} onPress={() => change(randomCreature(Math.random))} data-testid="avatar-type-creature">
              {t('avatar.creature')}
            </Button>
          </div>
          {draft.type === 'creature' ? (
            <>
              {/* A family only shows its characters; the avatar changes when a character is chosen. */}
              <FamilyTabs families={families} value={makeFamily} onChange={setMakeFamily} idPrefix="avatar-make" />
              <PartChoice part={speciesPart} draft={draft} onChoose={(o) => change(setPart(draft, 'species', o))} isLocked={isLocked} unlockOf={unlockOf} unlockWith={words.unlockWith} onSurprise={() => surprise(speciesPart)} />
            </>
          ) : null}
          {pickerParts(draft).map((p) => (
            <PartChoice key={p.key} part={p} draft={draft} onChoose={(o) => change(setPart(draft, p.key, o))} isLocked={isLocked} unlockOf={unlockOf} unlockWith={words.unlockWith} onSurprise={() => surprise(p)} />
          ))}
        </div>
      )}
      <div className="cc-stack cc-avatar-creator__foot">
        {problem}
        <div className="cc-row">
          {simple ? (
            // Simple: another ready-made avatar of the family on show.
            <Button
              size="big"
              onPress={() => {
                const others = readyAvatars.filter((a) => JSON.stringify(a) !== JSON.stringify(draft));
                if (others.length) change(others[Math.floor(Math.random() * others.length)]!);
              }}
              data-testid="avatar-surprise"
            >
              {t('avatar.surprise')}
            </Button>
          ) : (
            <Button onPress={() => change(draft.type === 'person' ? randomPerson(Math.random) : randomCreature(Math.random))} data-testid="avatar-randomise">
              {t('avatar.randomise')}
            </Button>
          )}
          <Button size={simple ? 'big' : undefined} onPress={undo} data-testid="avatar-undo">
            {t('avatar.undo')}
          </Button>
          <Button
            variant="primary"
            size={simple ? 'big' : undefined}
            className="cc-push-right"
            aria-busy={saving || undefined}
            onPress={() => {
              if (!saving) onSave(storableAvatar(draft));
            }}
            data-testid="avatar-save"
          >
            {words.save}
          </Button>
        </div>
        {nothingToUndo ? (
          <p className="cc-muted" role="status" data-testid="avatar-nothing-to-undo">
            {t('avatar.nothingToUndo')}
          </p>
        ) : null}
      </div>
    </div>
  );
}
