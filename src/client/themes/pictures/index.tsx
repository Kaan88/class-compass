/** SPIKE (throw-away): themes drawn as pictures. Each picture fills a slot that is code-drawn today. */
import type { ComponentType } from 'react';
import { themeColors } from '../base.ts';
import { explorerTheme } from '../explorer/index.ts';
import { pictureMascot, COMPY_PICTURES, type MascotPictures } from '../mascots/index.tsx';
import type { IllustrationName, ThemeDefinition, ThemePictures } from '../types.ts';
import exScene from './explorer/scene-wide.webp';
import exPattern from './explorer/pattern-tile.png';
import exCorner from './explorer/frame-corner.png';
import exEdge from './explorer/frame-edge.png';
import exHeader from './explorer/header-strip.png';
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
import dsCorner from './deepsea/frame-corner.png';
import dsEdge from './deepsea/frame-edge.png';
import dsHeader from './deepsea/header-strip.png';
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
    Decoration: () => <image href={pics.corner} x="0" y="0" width="100" height="100" preserveAspectRatio="xMidYMid meet" />,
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
  {},
  {
    scene: exScene,
    pattern: exPattern,
    corner: exCorner,
    edge: exEdge,
    header: exHeader,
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
      border: '#a5c6cc',
      'border-strong': '#405f6a',
      accent: '#af493a',
      'accent-strong': '#84372c',
      'accent-soft': '#f7e3de',
      focus: '#1c5a8a',
      success: '#23664e',
      warning: '#80571b',
      danger: '#a13649',
      'icon-accent': '#84372c',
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
    celebration: { colors: ['accent', 'deco-1', 'deco-2', 'deco-3', 'success'] },
  },
  {
    scene: dsScene,
    pattern: dsPattern,
    corner: dsCorner,
    edge: dsEdge,
    header: dsHeader,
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
