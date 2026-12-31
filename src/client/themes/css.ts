/**
 * Turns theme definitions into CSS (SX, D-070): one rule per theme, `[data-theme='<key>']`, holding
 * EVERY token (colours, typography, shape, avatar, icons, opacities), plus the theme's one-shot
 * keyframes. The default theme also applies on `:root`, so screens outside a class look right before
 * anything sets `data-theme`. Because every theme block is complete, a nested `[data-theme]` (theme
 * previews, the catalogue) gets the right value for derived tokens too.
 *
 * Imported themes (S14g, D-158) get their block when they are registered, and the stylesheet is
 * rewritten. Their values were built from presets, hex colours and numbers only, and `themeCss`
 * checks every key and value once more (`safeKey`, `safeValue`): a value that could end the
 * declaration, open a block or load anything is dropped (the token then inherits the default theme).
 *
 * Picture URLs (S56a, D-320) never pass `safeValue` (it refuses `url(`): they reach the sheet only
 * through `pictureVars`, a separate emitter that writes `--cc-pic-<slot>: url("…")` for URLs on an
 * allow-list (the built-ins' hashed `/assets/…webp`, `/theme-assets/…webp` from S59) and `none` for
 * every other slot, so a nested theme never inherits another theme's picture.
 */
import { DEFAULT_THEME } from '../../shared/themes.ts';
import { getDisplay, subscribeDisplay } from '../lib/display.ts';
import { loadThemePackage } from './customLoader.ts';
import { allThemeDefinitions, subscribeCustomThemes } from './registry.ts';
import { FADE_IN, MOTION_PRESETS, scalableCelebrationBeat } from '../../shared/themePackage/motion.ts';
import { derivedOnlyColors } from '../../shared/themePackage/oklch.ts';
import { SINGLE_PICTURE_SLOTS, type SinglePictureSlot } from '../../shared/themePackage/slots.ts';
import { reviewVersion, subscribeReview, testHooksOn } from './reviewState.ts';
import { COLOR_TOKENS, MOTIONS, type MotionName, type ThemeDefinition } from './types.ts';

export const STYLE_ELEMENT_ID = 'cc-theme-tokens';

/** The student page strip of a theme that sets neither value (S56d, D-328): `stripStrength` and `stripPosition`. */
export const STRIP_DEFAULTS = { strength: 0.9, position: 70 } as const;

/** CSS custom properties of one theme, as `[name, value]` pairs. */
export function themeTokens(def: ThemeDefinition): Array<[string, string]> {
  const t = def.typography;
  const s = def.shape;
  return [
    ...COLOR_TOKENS.map((c): [string, string] => [`--cc-${c}`, def.colors[c]]),
    ['--cc-font', t.body],
    ['--cc-font-display', t.display],
    ['--cc-weight-body', String(t.weightBody)],
    ['--cc-weight-strong', String(t.weightStrong)],
    ['--cc-weight-heading', String(t.weightHeading)],
    ['--cc-weight-display', String(t.weightDisplay)],
    ['--cc-tracking-body', t.trackingBody],
    ['--cc-tracking-display', t.trackingDisplay],
    ['--cc-radius', s.radius],
    ['--cc-radius-sm', s.radiusSm],
    ['--cc-border-width', s.borderWidth],
    ['--cc-border-width-strong', s.borderWidthStrong],
    ['--cc-shadow', s.shadow],
    ['--cc-shadow-raised', s.shadowRaised],
    ['--cc-avatar-s', `${def.avatar.saturation}%`],
    ['--cc-avatar-l', `${def.avatar.lightness}%`],
    ['--cc-avatar-l-small', `${def.avatar.lightnessSmall}%`],
    ['--cc-icon-stroke', String(def.icons.strokeWidth)],
    ['--cc-icon-linecap', def.icons.linecap],
    ['--cc-icon-linejoin', def.icons.linejoin],
    ['--cc-pattern-opacity', String(def.patternOpacity)],
    // S56a (D-322): the derived-only colours and the button and student card radii.
    ...Object.entries(derivedOnlyColors(def.colors, def.derivedTokens)).map(([k, v]): [string, string] => [`--cc-${k}`, v]),
    ['--cc-radius-button', s.radiusButton ?? 'var(--cc-radius-sm)'],
    // A big button keeps today's larger corner unless the theme gives buttons their own shape (a pill stays a pill).
    ['--cc-radius-button-big', s.radiusButton ?? 'var(--cc-radius)'],
    ['--cc-radius-student', s.radiusStudent ?? 'var(--cc-radius)'],
    // S56d (D-328): the student page's scene strip.
    ['--cc-strip-strength', String(def.stripStrength ?? STRIP_DEFAULTS.strength)],
    ['--cc-strip-position', `${def.stripPosition ?? STRIP_DEFAULTS.position}%`],
  ];
}

// ---------------------------------------------------------------- picture URLs (S56a, D-320)
/** Built-in pictures (hashed Vite assets) and, from S59, stored theme pictures. Nothing else. */
const PICTURE_URL = /^\/assets\/(?!\.)[A-Za-z0-9._-]+\.webp$/u;
/** The Vite dev server serves a built-in's pictures from their source path (development only). */
const DEV_PICTURE_URL = /^\/src\/client\/themes\/[a-z][a-z0-9-]*\/pictures\/(?!\.)[A-Za-z0-9._-]+\.webp$/u;
/** Review fixtures (test hooks only): mockup-folder pictures the review spec serves itself. */
const REVIEW_PICTURE_URL = /^\/__review-art\/(?!\.)[A-Za-z0-9._-]+(?:\/(?!\.)[A-Za-z0-9._-]+)?\.(?:webp|png)$/u;

/** Whether a picture URL may be used by the theme renderer and the stylesheet. */
export function isTrustedPictureUrl(url: string): boolean {
  if (PICTURE_URL.test(url) || /^\/theme-assets\/[a-z][a-z0-9-]{2,31}\/[a-f0-9]{64}\.webp$/u.test(url) ||
      /^\/api\/admin\/themes\/[a-z][a-z0-9-]{2,31}\/revisions\/[1-9][0-9]*\/pictures\/[a-f0-9]{64}\.webp$/u.test(url)) return true;
  if (import.meta.env.DEV && DEV_PICTURE_URL.test(url)) return true;
  return testHooksOn() && REVIEW_PICTURE_URL.test(url);
}

/** Only the admin preview builder attaches checked build image addresses to a definition. */
export const isThemePictureUrl = (def: Pick<ThemeDefinition, 'custom'>, url: string): boolean =>
  isTrustedPictureUrl(url) || (def.custom?.status === 'preview' && def.custom.buildPictures?.has(url) === true);

/** The custom property of a picture slot (`mascot.idle` → `--cc-pic-mascot-idle`). */
export const pictureVar = (slot: SinglePictureSlot): string => `--cc-pic-${slot.replace('.', '-')}`;

/**
 * Every single-picture slot of a theme as `[--cc-pic-<slot>, url("…") | none]`: a URL only when the
 * definition has one that passes `isTrustedPictureUrl` (built-ins and, later, published theme pictures),
 * `none` otherwise. The value never comes from `safeValue`'s path, which stays closed to `url(`.
 */
export function pictureVars(def: Pick<ThemeDefinition, 'pictures' | 'custom'>): Array<[string, string]> {
  return SINGLE_PICTURE_SLOTS.map((slot): [string, string] => {
    const url = def.pictures[slot];
    return [pictureVar(slot), url && isThemePictureUrl(def, url) ? `url("${url}")` : 'none'];
  });
}

/** Theme keys that may appear in a selector or keyframe name (built-in keys, slugs, previews of slugs). */
export const safeKey = (key: string) => /^[A-Za-z][A-Za-z0-9-]{0,63}$/u.test(key);
/**
 * A token value that cannot leave its declaration: no `;`, braces, `<`, `>`, backslash, `@`, comments
 * or `url(` (fonts in quotes and `var(--cc-…)` in shadows are fine).
 */
export const safeValue = (value: string) => value.length <= 300 && !/[;{}<>\\@]|\/\*|\*\/|url\s*\(|expression\s*\(|image-set|import/iu.test(value);
/** Keyframes come only from the shared motion presets (built-in and imported themes alike). */
const safeKeyframes = (motion: MotionName, kf: string) => kf === FADE_IN.keyframes || (Object.values(MOTION_PRESETS[motion]) as string[]).includes(kf);

/** Name of a theme animation (`reduced` = the reduced-motion variant). */
export const animationName = (theme: string, motion: string, reduced: boolean) => `cc-${theme}-${motion}${reduced ? '-reduced' : ''}`;

export function themeCss(def: ThemeDefinition): string {
  if (!safeKey(def.key)) return '';
  const selector = def.key === DEFAULT_THEME ? `:root, [data-theme='${def.key}']` : `[data-theme='${def.key}']`;
  const vars = [
    ...themeTokens(def).filter(([, v]) => safeValue(v)),
    // Picture URLs (S56a, D-320): their own trusted emitter, never through `safeValue`.
    ...pictureVars(def),
  ]
    .map(([k, v]) => `  ${k}: ${v};`)
    .join('\n');
  const frames = MOTIONS.flatMap((m) =>
    ([false, true] as const).flatMap((reduced) => {
      const kf = reduced ? def.motion[m].reduced.keyframes : def.motion[m].full.keyframes;
      return safeKeyframes(m, kf) ? [`@keyframes ${animationName(def.key, m, reduced)} { ${m === 'celebrate' && !reduced ? scalableCelebrationBeat(kf) : kf} }`] : [];
    }),
  ).join('\n');
  const scheme = def.scheme === 'dark' || def.scheme === 'light' ? `\n  color-scheme: ${def.scheme};` : '';
  return `${selector} {${scheme}\n${vars}\n}\n${frames}\n`;
}

/** The stylesheet for every registered theme. The default theme comes first so later themes win on equal specificity. */
export function allThemesCss(): string {
  const ordered = [...allThemeDefinitions()].sort((a, b) => Number(b.key === DEFAULT_THEME) - Number(a.key === DEFAULT_THEME));
  return `@keyframes cc-celebration-original-hop { ${MOTION_PRESETS.celebrate.hop} }\n${ordered.map(themeCss).join('\n')}`;
}

let stopWatching: (() => void) | null = null;

/** How often an open page re-checks the imported theme it shows (a conditional GET; 304 when unchanged). */
const THEME_POLL_MS = 5 * 60_000;

/**
 * Writes (or refreshes) the theme stylesheet in `<head>`. Called once at start-up (main.tsx) and by
 * tests. It then keeps the sheet current when an imported theme is registered, and loads (and
 * re-checks) the imported theme the display asks for (`setDisplay({ theme })`), on every entry.
 */
export function installThemeStyles(doc: Document = document): HTMLStyleElement {
  let el = doc.getElementById(STYLE_ELEMENT_ID) as HTMLStyleElement | null;
  if (!el) {
    el = doc.createElement('style');
    el.id = STYLE_ELEMENT_ID;
    doc.head.prepend(el);
  }
  el.textContent = allThemesCss();
  if (doc === globalThis.document && !stopWatching) {
    const offThemes = subscribeCustomThemes(() => {
      const sheet = doc.getElementById(STYLE_ELEMENT_ID);
      if (sheet) sheet.textContent = allThemesCss();
    });
    const check = () => void loadThemePackage(getDisplay().theme);
    const offDisplay = subscribeDisplay(check);
    // A review patch (test hooks only, S56a) may change colours and pictures: rewrite the sheet.
    let seenReview = reviewVersion();
    const offReview = subscribeReview(() => {
      if (reviewVersion() === seenReview) return;
      seenReview = reviewVersion();
      const sheet = doc.getElementById(STYLE_ELEMENT_ID);
      if (sheet) sheet.textContent = allThemesCss();
    });
    check();
    // A replaced package reaches screens that stay open (classroom display, board) without a reload.
    const onVisible = () => {
      if (doc.visibilityState === 'visible') check();
    };
    doc.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(check, THEME_POLL_MS);
    stopWatching = () => {
      offThemes();
      offDisplay();
      offReview();
      doc.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }
  return el;
}
