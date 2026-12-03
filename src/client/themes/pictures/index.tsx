/** SPIKE (throw-away): themes drawn as pictures. Each picture fills a slot that is code-drawn today. */
import type { ComponentType } from 'react';
import { themeColors } from '../base.ts';
import { explorerTheme } from '../explorer/index.ts';
import { pictureMascot, COMPY_PICTURES, type MascotPictures } from '../mascots/index.tsx';
import type { IllustrationName, ThemeDefinition, ThemePictures } from '../types.ts';
import exScene from './explorer/scene-wide.webp';
import exPattern from './explorer/pattern-tile.png';
import exBird from './explorer/ambient-bird.png';
import exLeaf from './explorer/ambient-leaf.png';
import exPlane from './explorer/ambient-plane.png';
import exCompass from './explorer/celebration-compass.png';
import exConfetti from './explorer/celebration-confetti.png';
import exPin from './explorer/celebration-map-pin.png';
import exStar from './explorer/celebration-star.png';
import exNothing from './explorer/nothing-here-yet.png';
import exDone from './explorer/all-done.png';
import dsScene from './deepsea/scene-wide.webp';
import dsPattern from './deepsea/pattern-tile.png';
import dsBubbles from './deepsea/ambient-bubbles.png';
import dsFish from './deepsea/ambient-fish.png';
import dsJelly from './deepsea/ambient-jellyfish.png';
import dsBurst from './deepsea/celebration-bubble-burst.png';
import dsPearl from './deepsea/celebration-pearl.png';
import dsShell from './deepsea/celebration-shell.png';
import dsStarfish from './deepsea/celebration-starfish.png';
import dsNothing from './deepsea/nothing-here-yet.webp';
import dsDone from './deepsea/all-done.webp';
import dIdle from './deepsea/deniz-idle.webp';
import dCheer from './deepsea/deniz-cheer.webp';
import dThinking from './deepsea/deniz-thinking.webp';
import dCelebrate from './deepsea/deniz-celebrate.webp';
import dSleepy from './deepsea/deniz-sleepy.webp';

import exCornerSoft from './explorer/r2-corner-soft.png';
import exCounterEmpty from './explorer/r2-counter-empty.png';
import exCounterFilled from './explorer/r2-counter-filled.png';
import exTexture from './explorer/r2-surface-texture.png';
import exBand from './explorer/r2-top-band.png';
import dsCornerSoft from './deepsea/r2-corner-soft.png';
import dsCounterEmpty from './deepsea/r2-counter-empty.png';
import dsCounterFilled from './deepsea/r2-counter-filled.png';
import dsTexture from './deepsea/r2-surface-texture.png';
import dsBand from './deepsea/r2-top-band.png';
import { FONT_PRESETS } from '../../../shared/themePackage/presets.ts';

const DENIZ: MascotPictures = { idle: dIdle, cheer: dCheer, thinking: dThinking, celebrate: dCelebrate, sleepy: dSleepy };

const sceneArt = (href: string): ComponentType => () => <image href={href} x="0" y="0" width="3072" height="1406" preserveAspectRatio="xMidYMax slice" />;
const patternArt = (href: string, size: number): ComponentType => () => <image href={href} x="0" y="0" width={size} height={size} />;
const illu = (href: string): ComponentType => () => <image href={href} x="30" y="0" width="140" height="140" preserveAspectRatio="xMidYMid meet" />;

function illustrations(base: ThemeDefinition['illustrations'], nothing: string, done: string): Record<IllustrationName, ComponentType> {
  return { ...base, emptyState: illu(nothing), endLesson: illu(done), celebration: illu(done) };
}

function pictureTheme(
  key: string,
  names: { label: string; desc: string; mascot: string },
  over: Partial<ThemeDefinition>,
  pics: ThemePictures,
  nothing: string,
  done: string,
  mascotPics: MascotPictures,
): ThemeDefinition {
  return {
    ...explorerTheme,
    key,
    labelKey: names.label as never,
    descriptionKey: names.desc as never,
    mascotNameKey: names.mascot as never,
    frame: undefined,
    ambient: undefined,
    Mascot: pictureMascot(mascotPics),
    Decoration: () => <image href={pics.cornerSoft} x="0" y="0" width="100" height="100" preserveAspectRatio="xMidYMid meet" />,
    mascotPictures: mascotPics,
    Pattern: patternArt(pics.pattern, 256),
    patternSize: 256,
    patternOpacity: 0.3,
    illustrations: illustrations(explorerTheme.illustrations, nothing, done),
    scene: { layers: [{ Art: sceneArt(pics.scene), viewBox: '0 0 3072 1406', fit: 'cover', anchor: 'bottom' }], opacity: 1, smallScreens: 'hidden' },
    pictures: pics,
    ...over,
  };
}

export const explorerPicsTheme = pictureTheme(
  'explorerpics',
  { label: 'theme.explorerpics', desc: 'theme.explorerpics.description', mascot: 'theme.explorerpics.mascot' },
  {
    colors: themeColors({
      bg: '#f4efe3',
      surface: '#fffaf0',
      'surface-2': '#efe4cc',
      border: '#c3b49c',
      'border-strong': '#5b5140',
      'text-muted': '#4f4a3d',
      accent: '#305f4d',
      'accent-strong': '#244a3c',
      'accent-soft': '#ebddab',
      focus: '#a8480f',
      'icon-accent': '#a8480f',
      'shadow-color': '#51493829',
      'level-0': '#efe4cc',
      'level-edge-0': '#d3c7ac',
      'deco-1': '#1f6f5c',
      'deco-2': '#c8642c',
      'deco-3': '#cdbf9f',
      pattern: '#8a6d3b',
      'art-sky': '#e3efe9',
      'art-ground': '#e6d6b0',
      'art-light': '#fff3cf',
    }),
    shape: { ...explorerTheme.shape, radius: '11px', radiusSm: '9px', borderWidth: '1px', borderWidthStrong: '2px', shadow: '0 3px 8px var(--cc-shadow-color)' },
    typography: { ...explorerTheme.typography, display: FONT_PRESETS.friendly, weightHeading: 700, weightDisplay: 750 },
  },
  {
    scene: exScene,
    pattern: exPattern,
    corner: exCornerSoft,
    cornerSoft: exCornerSoft,
    frame: { radius: 11, edge: { preset: 'deckled', amp: 3 }, border: { weight: 1, token: 'border' }, trim: { preset: 'stitched', offset: 6, weight: 1.3, token: 'border-strong', opacity: 0.55 }, shadow: '0 3px 8px', cornerOn: ['routine', 'focus'] },
    texture: exTexture,
    band: exBand,
    counterOn: exCounterFilled,
    counterOff: exCounterEmpty,
    level: 'full',
    glass: false,
    btnRadius: '9px',
    ambient: [
      { src: exPlane, kind: 'drift', size: 64 },
      { src: exLeaf, kind: 'drift', size: 44 },
      { src: exBird, kind: 'drift', size: 60 },
      { src: exLeaf, kind: 'drift', size: 36 },
    ],
    celebration: [exStar, exPin, exCompass, exConfetti],
  },
  exNothing,
  exDone,
  COMPY_PICTURES,
);

export const deepSeaTheme = pictureTheme(
  'deepsea',
  { label: 'theme.deepsea', desc: 'theme.deepsea.description', mascot: 'theme.deepsea.mascot' },
  {
    colors: themeColors({
      bg: '#eaf6f8',
      surface: '#fafdfd',
      'surface-2': '#d8ecef',
      text: '#123440',
      'text-muted': '#405f6a',
      border: '#a3c8cb',
      'border-strong': '#405f6a',
      accent: '#14647b',
      'accent-strong': '#0e4a5c',
      'accent-soft': '#d8ecef',
      focus: '#a8480f',
      'danger-strong': '#7f2a3a',
      'shadow-color': '#244b5429',
      success: '#23664e',
      warning: '#80571b',
      danger: '#a13649',
      'icon-accent': '#14647b',
      'level-0': '#d8ecef',
      'level-edge-0': '#a5c6cc',
      'deco-1': '#7dcbc9',
      'deco-2': '#ffa58a',
      'deco-3': '#e9c876',
      pattern: '#7dcbc9',
      'mascot-body': '#8bb872',
      'mascot-belly': '#f6d58f',
      'mascot-accent': '#f26b3a',
      'art-sky': '#d8ecef',
      'art-ground': '#e9c876',
      'art-light': '#fafdfd',
    }),
    shape: { ...explorerTheme.shape, radius: '19px', radiusSm: '14px', borderWidth: '1px', borderWidthStrong: '2px', shadow: '0 5px 18px var(--cc-shadow-color)' },
    typography: { ...explorerTheme.typography, display: FONT_PRESETS.rounded, weightHeading: 650, weightDisplay: 700 },
    celebration: { colors: ['accent', 'deco-1', 'deco-2', 'deco-3', 'success'] },
  },
  {
    scene: dsScene,
    pattern: dsPattern,
    corner: dsCornerSoft,
    cornerSoft: dsCornerSoft,
    frame: { radius: 19, edge: { preset: 'softWave', amp: 3.5 }, border: { weight: 1, token: 'border' }, trim: { preset: 'solid', offset: 6, weight: 1.1, token: 'deco-1', opacity: 0.9 }, shadow: '0 5px 18px', cornerOn: ['core.timer'] },
    texture: dsTexture,
    band: dsBand,
    counterOn: dsCounterFilled,
    counterOff: dsCounterEmpty,
    level: 'full',
    glass: false,
    btnRadius: '999px',
    ambient: [
      { src: dsFish, kind: 'drift', size: 64 },
      { src: dsJelly, kind: 'rise', size: 60 },
      { src: dsBubbles, kind: 'rise', size: 48 },
      { src: dsFish, kind: 'drift', size: 44 },
      { src: dsBubbles, kind: 'rise', size: 36 },
    ],
    celebration: [dsStarfish, dsShell, dsPearl, dsBurst],
  },
  dsNothing,
  dsDone,
  DENIZ,
);
