import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { applyCornerEdit, floatMove, floatMovePath, LookPath, LookSettings, lookChanges, lookSettings, overlaps } from '../../../../shared/themePackage/customLook.ts';
import { deriveThemePalette, MAIN_COLORS, type PaletteIssue } from '../../../../shared/themePackage/customPalette.ts';
import { packageColors } from '../../../../shared/themePackage/art.ts';
import type { AmbientMove } from '../../../../shared/themePackage/schema.ts';
import { isTranslucentToken, PACKAGE_COLOR_TOKENS, type PackageColorToken } from '../../../../shared/themePackage/tokens.ts';
import { useI18n } from '../../../lib/i18n.tsx';
import { ApiError } from '../../../lib/api.ts';
import { getDisplay } from '../../../lib/display.ts';
import { isLocked, useMe } from '../../../lib/session.ts';
import { packageFromDefinition } from '../../../themes/custom.tsx';
import { motionMode, themeOf } from '../../../themes/index.tsx';
import { Alert } from '../../../ui/Feedback.tsx';
import { Button } from '../../../ui/Button.tsx';
import { InlineConfirm, InlineConfirmButton } from '../../../ui/InlineConfirm.tsx';
import { pictureLabel } from '../ThemeStages.tsx';
import { editorFloatPictures, EditorPreview, useEditorDefinition, type EditorArt } from './EditorPreview.tsx';
import { ColorField } from './ColorField.tsx';
import { LookField, numberBounds, Pin, type FieldProps } from './LookFields.tsx';
import { BoxControls, MoveControls, SoundControls } from './SoundAndMotion.tsx';
import { colorName, fieldName, fieldProblem, issueText, lookDetails, lookError, PaletteOffers, qualifiedFieldName } from './feedback.tsx';
import { atPath, sameSnapshot, setAtPath, type SavedLook, type Snapshot } from './draft.ts';
import { getLook, LOOK_EDIT_PAUSE_MS, useLookDraft, type Target } from './useLookDraft.ts';
import { WordsPanel } from './WordsPanel.tsx';
import { editColor, keptColors } from './editColor.ts';
import { nearestSound, prepareDraft } from './prepareDraft.ts';
import { findSchemeRelease, schemePageFits } from './schemeRelease.ts';
import { forgetPalette, keepPalette, priorPalette } from './schemeMemory.ts';
import './lookEditor.css';

export type EditorProps = Target & {
  art?: EditorArt | undefined;
  refreshToken?: number | undefined;
  onSaved?: (() => void | Promise<unknown>) | undefined;
  onPending?: ((busy: boolean) => void) | undefined;
  readOnlyReason?: 'waiting' | 'teacherOwned' | undefined;
};

export default function LookEditor({ art, role, kind, id, onSaved, onPending, readOnlyReason, refreshToken }: EditorProps) {
  const { t } = useI18n();
  const account = useMe();
  const allowed = Boolean(account && !isLocked(account));
  const target = useMemo(() => ({ role, kind, id }), [role, kind, id]);
  const q = useQuery({ queryKey: ['sensitive', 'theme-look', account?.id, role, kind, id], enabled: allowed,
    retry: false, staleTime: 0, queryFn: () => getLook(target) });
  const { refetch } = q;
  const seen = useRef(refreshToken);
  useEffect(() => {
    if (allowed && refreshToken !== seen.current) {
      seen.current = refreshToken;
      void refetch();
    }
  }, [allowed, refreshToken, refetch]);
  if (!allowed) return null;
  const error = q.isError ? <Alert>{lookError(t, q.error)} <Button onPress={() => void refetch()}>{t('themeDesign.tryAgain')}</Button></Alert> : null;
  const accessLost = q.error instanceof ApiError && [401, 403, 404, 423].includes(q.error.status);
  if (!q.data || accessLost) return error ?? <p role="status">{t('common.loading')}</p>;
  return <>{error}<WorkingEditor key={account!.id + id} target={target} art={art} starter={q.data}
    storageKey={`cc-look.${account!.id}.${role}.${kind}.${id}`} readOnlyReason={readOnlyReason}
    onPending={onPending} onSaved={onSaved} reload={() => void refetch()} /></>;
}

const GROUPS = ['colors', 'letters', 'boxes', 'sounds', 'movement', 'name'] as const;
const pinGroups = {
  colors: ['colors', 'scheme', 'avatar', 'artPalette'],
  letters: ['typography'],
  boxes: ['shape', 'outline', 'icons', 'stickerRim', 'sets', 'illustrationMascots'],
  sounds: ['sounds'],
  movement: ['ambient', 'motion', 'celebration', 'level', 'patternOpacity'],
  name: ['name', 'description', 'base'],
};
type Group = (typeof GROUPS)[number];
const groupOf = (path: string) => GROUPS.find((group) => pinGroups[group].some((root) => overlaps(root, path))) ?? 'colors';
function ColorDisclosure({ label, section, children }: { label: string; section: string; children: () => ReactNode }) {
  const [open, setOpen] = useState(false);
  return <details className="cc-disclosure" data-look-colors={section} onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>{label}</summary>
    {open ? children() : null}
  </details>;
}
const colorSections = {
  surfaces: (token: string) => /^(?:bg$|surface|text|border|focus|accent|scene|overlay|shadow|display)/u.test(token),
  signals: (token: string) => /^(?:success|warning|danger|on-strong|level|counter|segment)/u.test(token),
  people: (token: string) => /^(?:avatar|badge)/u.test(token),
  pictures: (token: string) => /^(?:icon|deco|pattern|mascot|art)/u.test(token),
};
const Palette = LookSettings.pick({ colors: true, avatar: true, scheme: true });
type Palette = ReturnType<typeof Palette.parse>;
const parsePalette = ({ colors, avatar, scheme }: Palette) => Palette.safeParse({ colors, avatar, scheme });
type Offer = { token: PackageColorToken | null; issues: PaletteIssue[]; choices: { replacement: Record<string, string>; look: LookSettings }[] };

function WorkingEditor({ target, art, starter, storageKey, onSaved, onPending, readOnlyReason, reload }: {
  target: Target; art?: EditorArt | undefined; starter: SavedLook; storageKey: string;
  onSaved?: (() => void | Promise<unknown>) | undefined; onPending?: ((busy: boolean) => void) | undefined;
  readOnlyReason?: EditorProps['readOnlyReason']; reload: () => void;
}) {
  const { t, locale } = useI18n();
  const id = useId();
  const [group, setGroup] = useState<Group>('colors');
  const [offer, setOffer] = useState<Offer | null>(null);
  const [live, setLive] = useState<LookSettings | null>(null);
  const [proposal, setProposal] = useState<LookSettings | null>(null);
  const [playing, setPlaying] = useState(0);
  const [floats, setFloats] = useState(false);
  const [motionNote, setMotionNote] = useState('');
  const [darkAsk, setDarkAsk] = useState(false);
  const [schemeNotice, setSchemeNotice] = useState<{
    scheme: 'light' | 'dark'; draft: Snapshot; next: ReturnType<typeof findSchemeRelease>;
  } | null>(null);
  const schemeField = useRef<HTMLSelectElement>(null);
  const [revisionNotice, setRevisionNotice] = useState(false);
  const frame = useRef<number | null>(null);
  const drag = useRef<{ token: PackageColorToken; base: Palette; value: string } | null>(null);
  const typedColor = useRef<{ token: PackageColorToken; base: Palette; at: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const notify = useCallback((busy: boolean) => onPending?.(busy || dragging || Boolean(offer)), [dragging, offer, onPending]);
  const draftState = useLookDraft(target, starter, storageKey, onSaved, notify);
  const { saved, draft, conflict, writing, problem, dirty, ready, blocked, preview, refused, flush } = draftState;
  const paletteKey = storageKey + '.scheme';
  const groupHeading = useRef<HTMLLegendElement>(null);
  const layoutRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const layout = layoutRef.current;
    const banner = document.querySelector<HTMLElement>('.cc-display-banner');
    if (!layout || !banner) return;
    const measure = () => layout.style.setProperty('--cc-look-banner', `${banner.getBoundingClientRect().height}px`);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(banner);
    return () => observer.disconnect();
  }, []);
  const [announcement, announce] = useState('');
  const wasProblem = useRef(false);
  const problemText = problem ? lookError(t, problem) : blocked.length || offer ? t('lookEditor.fixFirst') : '';
  useEffect(() => {
    if (problemText) { wasProblem.current = true; announce(problemText); }
    else if (!dirty && !writing && wasProblem.current) {
      wasProblem.current = false;
      announce(t('common.saved'));
    }
  }, [dirty, writing, problemText, t]);
  const { look, pins } = draft;
  // By content: an earlier change that finishes saving gives the same look in a new object. Once it differs, it is gone for good.
  const schemeBlocked = schemeNotice && sameSnapshot(schemeNotice.draft, draft) ? schemeNotice : null;
  if (schemeNotice && !schemeBlocked) setSchemeNotice(null);
  const locked = !saved.editable || Boolean(conflict);
  const base = themeOf(look.base);
  const defaults = useMemo(() => lookSettings(packageFromDefinition(base, { key: 'new-theme', copyOf: (_locale, name) => name })), [base]);
  const parsed = useMemo(() => LookSettings.safeParse(look), [look]);
  const shownLook = proposal && !ready && !conflict && !live ? proposal : live ?? preview;
  const copyMotion = useMemo(() => art?.builtinCopy && saved.original
    ? { original: saved.original.ambient ?? null, pins } : undefined, [art?.builtinCopy, saved.original, pins]);
  const definition = useEditorDefinition(shownLook, art, target.role, target.id, copyMotion);

  const chooseFloat = (index: number, chosen: AmbientMove | '') => {
    const path = floatMovePath(index);
    const moves = [...(look.ambient?.moves ?? [])];
    const original = copyMotion?.original?.moves?.[index];
    const move = chosen || original;
    while (moves.length < index) moves.push(copyMotion?.original?.moves?.[moves.length] ?? look.ambient?.behaviour ?? 'automatic');
    if (move) moves[index] = move;
    else if (index === moves.length - 1) moves.pop();
    else if (index < moves.length) moves[index] = look.ambient?.behaviour ?? 'automatic';
    draftState.change({
      look: setAtPath(look, 'ambient.moves', moves.length ? moves : undefined),
      pins: chosen ? [...new Set([...pins, path])] : pins.filter((pin) => pin !== path),
    });
  };

  useEffect(() => {
    if (!ready || locked || writing || problem || dragging) return;
    const timer = window.setTimeout(flush, LOOK_EDIT_PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [ready, locked, writing, problem, dragging, draft, flush]);
  useEffect(() => () => { if (frame.current !== null) cancelAnimationFrame(frame.current); }, []);
  useEffect(() => {
    if (conflict) {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
      drag.current = null;
      typedColor.current = null;
      setDarkAsk(false);
      setOffer(null);
      setProposal(null);
      setLive(null);
      setDragging(false);
    }
  }, [conflict]);
  useEffect(() => {
    setProposal(null);
  }, [saved.version, ready]);

  const set = (path: string, value: unknown, typing?: string) => {
    typedColor.current = null;
    let next = look;
    if (path.startsWith('outline.') && !look.outline && defaults.outline) next = { ...look, outline: defaults.outline };
    if (path === 'outline.edge' && value !== 'straight' && next.outline && next.outline.amp < 3) next = setAtPath(next, 'outline.amp', 4);
    if (path === 'outline.trim.preset' && value === 'candyStripe' && next.outline?.trim && !next.outline.trim.token2)
      next = setAtPath(next, 'outline.trim.token2', 'deco-1');
    setOffer(null);
    setProposal(null);
    setRevisionNotice(false);
    const changes = lookChanges(atPath(next, path), value, path);
    if (path === 'avatar' || path.startsWith('avatar.')) forgetPalette(paletteKey);
    const changed = setAtPath(next, path, value);
    draftState.change({ look: path.startsWith('shape') && LookSettings.shape.shape.safeParse(changed.shape).success
      ? applyCornerEdit(look, changed) : changed,
      pins: [...new Set([...pins, ...changes.filter((key) => LookPath.safeParse(key).success)])] }, typing);
  };

  const paletteSource = () => parsePalette(preview).data;
  const heldColors = (fitted: LookSettings, except: readonly string[] = []) =>
    blocked.filter((path) => path.startsWith('colors.') && !except.includes(path))
      .reduce((next, path) => setAtPath(next, path, atPath(look, path)), fitted);
  const clearColorGesture = () => {
    setSchemeNotice(null);
    typedColor.current = null;
    drag.current = null;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    setLive(null);
    setDragging(false);
  };
  const withScheme = (scheme: 'light' | 'dark', colors: LookSettings['colors'], nextPins: string[]): Snapshot => ({
    look: heldColors({ ...look, scheme, colors }), pins: [...new Set([...nextPins, 'scheme'])],
  });
  const switchScheme = (scheme: 'light' | 'dark') => {
    clearColorGesture();
    const source = parsePalette(preview);
    if (!source.success) { set('scheme', scheme); return; }
    const prior = priorPalette(paletteKey, source.data, scheme);
    if (prior) {
      keepPalette(paletteKey, source.data, prior);
      setProposal(null);
      setOffer(null);
      draftState.change({ look: heldColors({ ...look, ...prior, scheme: prior.scheme }), pins: [...new Set([...pins, 'scheme'])] });
      return;
    }
    const result = deriveThemePalette(source.data, {}, keptColors(source.data, pins), scheme);
    if (!schemePageFits(result.colors, scheme)) {
      const next = findSchemeRelease(preview, pins, scheme, (colors, keep, release) => {
        const trial = prepareDraft(saved, withScheme(scheme, colors, keep), [...refused.keys()]).snapshot;
        return trial.look.scheme === scheme && !lookChanges(colors, trial.look.colors).length &&
          release.every((token) => !trial.pins.some((pin) => overlaps(pin, 'colors.' + token)));
      });
      setSchemeNotice({ scheme, draft, next });
      setOffer(null);
      return;
    }
    const requested = { ...look, scheme, colors: { ...result.colors,
      ...Object.fromEntries(result.adjustments.map(({ token, requested }) => [token, requested])) } };
    const replacement = Object.fromEntries(result.adjustments.map(({ token }) => [token, result.colors[token]]));
    const issues = [...result.adjustments.flatMap((adjustment) => adjustment.issues), ...result.issues];
    setProposal(null);
    setRevisionNotice(false);
    if (!issues.length) keepPalette(paletteKey, source.data, requested);
    draftState.change(withScheme(scheme, requested.colors, pins));
    setOffer(issues.length ? { token: null, issues,
      choices: result.issues.length ? [] : [{ replacement, look: { ...requested, colors: result.colors } }] } : null);
  };

  const commitColor = (token: PackageColorToken, value: string, source: Palette | undefined, typing = false) => {
    const path = 'colors.' + token;
    const requested = setAtPath(look, path, value);
    const hex = value.trim();
    const pattern = isTranslucentToken(token) ? /^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/iu : /^#[a-f0-9]{6}$/iu;
    const activePins = pins.filter((pin) => !blocked.some((held) => overlaps(pin, held)));
    const result = source && pattern.test(hex) ? editColor(source, activePins, token, hex) : null;
    if (result?.witness && source && lookChanges(source.colors, result.witness.colors).length) forgetPalette(paletteKey);
    setProposal(null);
    setRevisionNotice(false);
    setOffer(result && !result.witness ? { token, issues: result.issues,
      choices: result.alternatives.map(({ replacement, witness }) => ({ replacement, look: { ...requested, ...witness } })) } : null);
    draftState.change({ look: result?.witness ? heldColors({ ...requested, ...result.witness,
      colors: { ...result.witness.colors, [token]: value } }, [path]) : requested,
      pins: [...new Set([...pins, path])] }, typing ? path : undefined);
  };

  const typeColor = (token: PackageColorToken, value: string) => {
    const at = performance.now();
    const prior = typedColor.current;
    const source = prior?.token === token && at - prior.at < LOOK_EDIT_PAUSE_MS ? prior.base : paletteSource();
    typedColor.current = source ? { token, base: source, at } : null;
    commitColor(token, value, source, true);
  };
  const finishColor = (token: PackageColorToken, value: string) => {
    const source = drag.current?.token === token ? drag.current.base : paletteSource();
    clearColorGesture();
    if (value.toLowerCase() !== (look.colors[token] ?? packageColors(look)[token]).toLowerCase()) commitColor(token, value, source);
  };
  const liveColor = (token: PackageColorToken, value: string) => {
    const source = drag.current?.token === token ? drag.current.base : paletteSource();
    if (!source) return;
    drag.current = { token, base: source, value };
    setDragging(true);
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const next = drag.current;
      if (!next) return;
      const { witness } = editColor(next.base, pins, next.token, next.value, true);
      setLive({ ...preview, ...(witness ?? next.base) });
    });
  };

  const details = lookDetails(problem);
  const issue = (path: string) => {
    if (refused.has(path)) return <p>{lookError(t, refused.get(path))}</p>;
    if (details.field === path) return <p>{lookError(t, problem)}</p>;
    const faults = blocked.some((key) => overlaps(path, key)) ?
      parsed.error?.issues.filter((item) => overlaps(path, item.path.map(String).join('.'))) : undefined;
    if (faults?.length) return <div>{faults.slice(0, 2).map((item, i) => {
      const field = item.path.map(String).join('.') || path;
      return <p key={i}>{fieldProblem(t, field, item, numberBounds(field))}</p>;
    })}</div>;
    const issues = details.errors?.filter((item) => overlaps(path, item.path) ||
      Object.values(item.params ?? {}).some((value) => path === 'colors.' + value));
    if (!issues?.length) return blocked.includes(path) ?
      <p>{t(path.startsWith('sounds') ? 'lookEditor.soundInvalid' : 'lookEditor.invalidField', { field: fieldName(t, path) })}</p> : null;
    return <div>{issues.slice(0, 2).map(({ code, params }, i) => <p key={i}>{code === 'CONTRAST' || code === 'HUE'
      ? issueText(t, { kind: code === 'HUE' ? 'hue' : 'contrast', minimum: Number(params?.min),
        tokens: [String(params?.fg ?? params?.a ?? ''), String(params?.bg ?? params?.b ?? '')] })
      : t(code === 'SOUND' ? 'lookEditor.soundInvalid' : 'lookEditor.invalidField', { field: fieldName(t, path) })}</p>)}</div>;
  };

  const showOffer = (offer: Offer) => <PaletteOffers issues={offer.issues} replacements={offer.choices.map(({ replacement }) => replacement)}
    apply={(replacement) => {
      const choice = offer.choices.find((entry) => entry.replacement === replacement);
      if (!choice) return;
      clearColorGesture();
      const replaced = Object.keys(replacement).map((token) => 'colors.' + token);
      if (offer.token === null) keepPalette(paletteKey, saved.look, choice.look);
      else forgetPalette(paletteKey);
      draftState.change({ look: heldColors({ ...look, colors: choice.look.colors, avatar: choice.look.avatar }, replaced), pins: [...new Set([...pins, ...replaced])] });
      setOffer(null);
    }} />;

  const fields: FieldProps = { look, defaults, pins, set, issue, release: (path) => {
    clearColorGesture();
    setOffer(null);
    draftState.change({ look, pins: pins.filter((pin) => pin !== path) });
  } };
  const colorLabel = (token: PackageColorToken, simple: boolean) =>
    simple && token === 'deco-2' ? t('lookEditor.secondColor') : colorName(t, token);
  const colorField = (token: PackageColorToken, simple: boolean) => {
    const path = 'colors.' + token;
    const label = colorLabel(token, simple);
    const individual = details.suggestions?.find((suggestion) => suggestion.token === token);
    const block = offer?.issues.filter((item) => item.tokens.includes(token));
    const current = look.colors[token] ?? packageColors(look)[token];
    const fallback = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/iu.test(current) ? current : packageColors(saved.look)[token];
    return <div key={token} className="cc-stack" data-look-path={path}>
      <ColorField label={label} value={current} fallback={fallback} opaque={!isTranslucentToken(token)}
        showSwatch={token.startsWith('avatar-skin-')}
        onPick={(value) => finishColor(token, value)}
        onLive={(value) => liveColor(token, value)}
        onCancelPick={() => { if (drag.current?.token === token) clearColorGesture(); }}
        onText={(value) => typeColor(token, value)}
        issue={offer?.token === token ? showOffer(offer) :
          block?.length ? <PaletteOffers issues={block} replacements={[]} apply={() => undefined} /> : issue(path)} />
      {individual?.nearest && individual.nearest !== current ? <PaletteOffers issues={[]} replacements={[{ [token]: individual.nearest }]}
        apply={(colors) => {
          clearColorGesture();
          commitColor(token, colors[token]!, paletteSource());
        }} /> : null}
      <Pin path={path} {...fields} />
    </div>;
  };

  const changeGroup = (name: Group) => {
    setGroup(name);
    setDarkAsk(false);
    clearColorGesture();
  };
  const focusField = (path: string) => {
    changeGroup(groupOf(path));
    let attempts = 0;
    const go = () => {
      const panel = groupHeading.current?.parentElement;
      const matches = [...(panel?.querySelectorAll<HTMLElement>('[data-look-path]') ?? [])]
        .filter((node) => node.dataset.lookPath === path);
      const field = matches.find((node) => node.querySelector('input[type=number]')) ?? matches[0];
      if (field) {
        for (let node = field.parentElement; node && node !== panel; node = node.parentElement) {
          if (node instanceof HTMLDetailsElement) node.open = true;
        }
        const input = field.querySelector<HTMLElement>('input:not([type=color]), select, textarea, summary, button');
        if (input) { input.focus(); return; }
      }
      // Colour disclosures mount only their open content.
      if (path.startsWith('colors.') && panel && attempts++ < 4) {
        const details = panel.querySelector<HTMLElement>('details[data-look-colors]') as HTMLDetailsElement | null;
        if (details) details.open = true;
        const token = path.slice(7);
        const section = Object.entries(colorSections).find(([, matches]) => matches(token))?.[0];
        const subgroup = panel.querySelector<HTMLDetailsElement>(`details[data-look-colors="${section}"]`);
        if (subgroup) subgroup.open = true;
        requestAnimationFrame(go);
      } else groupHeading.current?.focus();
    };
    requestAnimationFrame(go);
  };
  const groupPins = pins.filter((path) => pinGroups[group].some((root) => overlaps(root, path)));
  // An unfinished input is not part of the saved look the proposal is based on.
  const canAsk = !ready && !writing && !locked && !dragging;
  const schemeName = t(schemeBlocked?.scheme === 'dark' ? 'lookEditor.schemeDark' : 'lookEditor.schemeLight');
  const schemeRelease = schemeBlocked?.next;
  const schemeReleaseLabel = schemeRelease?.release.length === 1 ? 'lookEditor.schemeReleaseOne' : 'lookEditor.schemeReleaseMany';
  return <section aria-label={t('lookEditor.heading')} className="cc-stack cc-look-editor" data-testid="theme-look-editor">
    {!saved.editable ? <p>{t(`lookEditor.${readOnlyReason ?? 'readOnly'}`)}</p> : null}
    {saved.editable ? <WordsPanel target={target} saved={saved} disabled={!canAsk} accept={draftState.external}
      proposal={proposal} onPreview={setProposal} onLag={reload} onName={() => focusField('name.en')} /> : null}
    <div className="cc-look-layout" ref={layoutRef} onFocusCapture={(event) => {
      const field = event.target;
      const sample = event.currentTarget.querySelector<HTMLDetailsElement>('.cc-look-sample');
      if (!(field instanceof HTMLElement) || sample?.contains(field)) return;
      requestAnimationFrame(() => {
        if (document.activeElement !== field) return;
        const focused = field.getBoundingClientRect();
        const previewBox = sample?.getBoundingClientRect();
        const covered = previewBox && focused.top < previewBox.bottom && focused.bottom > previewBox.top &&
          focused.left < previewBox.right && focused.right > previewBox.left;
        if (sample?.open && covered) sample.open = false;
        const banner = document.querySelector<HTMLElement>('.cc-display-banner')?.getBoundingClientRect();
        if (banner && focused.top < banner.bottom) field.scrollIntoView?.({ block: 'start' });
        else if (covered) field.scrollIntoView?.({ block: 'nearest' });
      });
    }}>
      <EditorPreview definition={definition} playing={playing} floats={floats} />
      <div className="cc-stack cc-look-controls">
        <div className="cc-row" role="group" aria-label={t('lookEditor.groups')}>
          {GROUPS.map((name) => <Button key={name} id={`${id}-${name}`} aria-pressed={group === name}
            variant={group === name ? 'primary' : 'secondary'} onPress={() => changeGroup(name)}>
            {t(`lookEditor.group.${name}`)}{blocked.some((path) => groupOf(path) === name) ? ` — ${t('lookEditor.groupProblem')}` : ''}
          </Button>)}
        </div>
        {conflict ? <Alert kind="warning"><p>{t('lookEditor.conflict')}</p><div className="cc-row">
          <Button isDisabled={!saved.editable} onPress={() => { draftState.clearConflict(true); groupHeading.current?.focus(); }}>{t('lookEditor.reapply')}</Button>
          <Button onPress={() => { draftState.clearConflict(false); groupHeading.current?.focus(); }}>{t('lookEditor.useNewer')}</Button>
        </div></Alert> : null}
        <fieldset id={`${id}-fields`} className="cc-stack cc-look-controls-fieldset" disabled={locked} key={group}>
          <legend tabIndex={-1} ref={groupHeading}>{t(`lookEditor.group.${group}`)}</legend>
          {group === 'colors' ? <>
            <label data-look-path="scheme">{fieldName(t, 'scheme')}
              <select ref={schemeField} value={look.scheme ?? 'light'} onChange={(e) => {
                const scheme = e.currentTarget.value === 'dark' ? 'dark' : 'light';
                if (scheme === 'dark' && saved.darkSwitchCancelsTexture) setDarkAsk(true);
                else switchScheme(scheme);
              }}><option value="light">{t('themeDesign.light')}</option><option value="dark">{t('themeDesign.dark')}</option></select>
            </label>
            {darkAsk && !locked ? <InlineConfirm message={t('lookEditor.darkWarn')} confirmLabel={t('themeDesign.dark')}
              cancelLabel={t('common.cancel')} onConfirm={() => {
                setDarkAsk(false);
                switchScheme('dark');
                schemeField.current?.focus();
              }} onCancel={() => { setDarkAsk(false); schemeField.current?.focus(); }} /> : null}
            {schemeBlocked ? <div className="cc-stack">
              <p role="status">{schemeRelease ? t(schemeRelease.release.length === 1 ? 'lookEditor.schemeHeldOne' : 'lookEditor.schemeHeldMany', {
                scheme: schemeName,
                colors: new Intl.ListFormat(locale).format(schemeRelease.release.map((token) =>
                  colorLabel(token, MAIN_COLORS.some((main) => main === token)))),
              }) : t('lookEditor.schemeUnavailable', { scheme: schemeName })}</p>
              {schemeRelease ? <div><Button onPress={() => {
                const target = withScheme(schemeBlocked.scheme, schemeRelease.colors, schemeRelease.nextPins);
                clearColorGesture();
                keepPalette(paletteKey, preview, target.look);
                setProposal(null);
                setRevisionNotice(false);
                draftState.change(target);
                schemeField.current?.focus();
              }}>{t(schemeReleaseLabel)}</Button></div> : null}
            </div> : null}
            <Pin path="scheme" {...fields} />
            <div className="cc-look-fields">{MAIN_COLORS.map((token) => colorField(token, true))}</div>
            {offer?.token === null ? showOffer(offer) : null}
            <ColorDisclosure label={t('lookEditor.all')} section="all">{() => <>
              {Object.entries(colorSections).map(([key, matches]) => <ColorDisclosure key={key} section={key}
                label={t(`lookEditor.colors.${key as keyof typeof colorSections}`)}>{() => (
                  <div className="cc-look-fields">{PACKAGE_COLOR_TOKENS.filter(matches).map((token) => colorField(token, false))}</div>
                )}</ColorDisclosure>)}
              <div className="cc-look-fields"><LookField path="avatar" {...fields} /><LookField path="artPalette" {...fields} /></div>
            </>}</ColorDisclosure>
          </> : null}
          {group === 'letters' ? <>
            <div className="cc-look-fields"><LookField path="typography.body" {...fields} /><LookField path="typography.display" {...fields} /></div>
            <details className="cc-disclosure"><summary>{t('lookEditor.all')}</summary><div className="cc-look-fields">
              {['weightBody', 'weightStrong', 'weightHeading', 'weightDisplay', 'trackingBody', 'trackingDisplay'].map((key) =>
                <LookField key={key} path={'typography.' + key} {...fields} />)}
            </div></details>
          </> : null}
          {group === 'boxes' ? <BoxControls {...fields} /> : null}
          {group === 'sounds' ? <SoundControls {...fields} defaults={{ ...defaults, sounds: defaults.sounds ?? packageFromDefinition(themeOf(null), {
            key: 'new-theme', copyOf: (_locale, name) => name,
          }).sounds }} /> : null}
          {group === 'movement' ? <>
            <MoveControls {...fields} sprites={editorFloatPictures(shownLook, art, target.role, target.id)}
              copyMove={copyMotion ? {
                get: (index) => {
                  const picture = art?.pictures.find((p) => p.id === 'ambient.sprites.' + index);
                  return floatMove(look.ambient, index, picture?.choice === 'own' && Boolean(picture.sha), copyMotion.original, pins);
                },
                set: chooseFloat,
              } : undefined}
              floats={floats} toggleFloats={() => {
              if (motionMode(getDisplay()) !== 'full') { setMotionNote(t('lookEditor.motionOff')); return; }
              if (definition?.level !== 'full') { setMotionNote(t('lookEditor.floatsNeedFull')); return; }
              if (!definition.pictures['ambient.sprites']?.length) { setMotionNote(t('lookEditor.noFloats')); return; }
              setMotionNote(''); setFloats(!floats);
            }} play={() => {
              setMotionNote(motionMode(getDisplay()) !== 'full' ? t('lookEditor.motionOff') : '');
              setPlaying((n) => n + 1);
            }} />
            <p role="status">{motionNote}</p>
          </> : null}
          {group === 'name' ? <>
            <div className="cc-look-fields">{['name.en', 'name.tr', 'description.en', 'description.tr'].map((path) =>
              <LookField key={path} path={path} {...fields} />)}</div>
            <details className="cc-disclosure"><summary>{t('lookEditor.all')}</summary><LookField path="base" {...fields} /></details>
          </> : null}
          {groupPins.length ? <details className="cc-disclosure"><summary>{t('lookEditor.pinned')}</summary>
            <ul>{groupPins.map((path) => <li key={path}><span>{qualifiedFieldName(t, path)}</span> <Pin path={path} {...fields} /></li>)}</ul>
          </details> : null}
        </fieldset>
        {!locked ? <div className="cc-row">
          <Button isDisabled={writing || !draftState.canUndo && (!saved.previous || dirty)} onPress={() => {
            clearColorGesture(); setOffer(null); setProposal(null);
            if (draftState.canUndo) draftState.undo(); else draftState.restore('undo');
          }}>{t('lookEditor.undo')}</Button>
          <Button isDisabled={writing || !draftState.canRedo} onPress={() => { clearColorGesture(); setOffer(null); setProposal(null); draftState.redo(); }}>{t('lookEditor.redo')}</Button>
          {saved.original ? <InlineConfirmButton isDisabled={writing || dragging} destructive={false} message={t('lookEditor.resetAsk')}
            confirmLabel={t('lookEditor.reset')} cancelLabel={t('common.cancel')} onConfirm={() => {
              draftState.restore('reset'); groupHeading.current?.focus();
            }}>{t('lookEditor.reset')}</InlineConfirmButton> : null}
          {problem && ready ? <Button onPress={flush}>{t('themeDesign.tryAgain')}</Button> : null}
        </div> : null}
        <p role="status" className="cc-visually-hidden">{announcement}</p>
        <p data-testid="theme-look-status">{writing ? t('lookEditor.saving') : problemText || (dragging || dirty ?
          t('lookEditor.pending') : saved.editable && !conflict ? t('common.saved') : '')}</p>
        {blocked.length && !conflict ? <ul className="cc-stack">
          {blocked.map((path) => {
            const nearest = nearestSound(preview, path, atPath(look, path));
            return <li key={path} className="cc-stack">
              <div className="cc-row">
                <Button onPress={() => focusField(path)}>{t('lookEditor.goToProblem', { field: fieldName(t, path), group: t(`lookEditor.group.${groupOf(path)}`) })}</Button>
                {nearest !== null ? <Button onPress={() => { set(path, nearest); focusField(path); }}>{t('lookEditor.useNumber', { value: nearest })}</Button> : null}
                <Button onPress={() => { setOffer(null); draftState.useSaved(path); focusField(path); }}>{t('lookEditor.useSavedValue')}</Button>
              </div>
              {issue(path)}
            </li>;
          })}
        </ul> : null}
        {dirty || conflict ? <div><Button isDisabled={writing} onPress={() => {
          clearColorGesture(); setOffer(null); draftState.discard(); groupHeading.current?.focus();
        }}>{t('lookEditor.discardDraft')}</Button></div> : null}
        {draftState.storageFailed ? <Alert kind="warning">{t('lookEditor.storageFailed')}</Alert> : null}
        {saved.stalePictures.length > 0 ? <div>
          <p>{t('lookEditor.oldPictures', { count: saved.stalePictures.length })}</p>
          <Button aria-expanded={revisionNotice} onPress={() => setRevisionNotice(!revisionNotice)}>{t('lookEditor.whichPictures')}</Button>
          {revisionNotice ? <ul>{saved.stalePictures.map((picture) => <li key={picture}>{pictureLabel(t, picture)}</li>)}</ul> : null}
        </div> : null}
      </div>
    </div>
  </section>;
}
