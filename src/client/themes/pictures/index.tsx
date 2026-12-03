/** SPIKE (throw-away): themes drawn as pictures. Each picture fills a slot that is code-drawn today. */
import type { ComponentType } from 'react';
import { FONT_PRESETS } from '../../../shared/themePackage/presets.ts';
import { themeColors } from '../base.ts';
import { explorerTheme } from '../explorer/index.ts';
import { COMPY_PICTURES, pictureMascot, type MascotPictures } from '../mascots/index.tsx';
import type { IllustrationName, ThemeColors, ThemeDefinition, ThemePictures } from '../types.ts';
import type { FrameSpec } from './outline.ts';
// Explorer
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
import exCornerSoft from './explorer/r2-corner-soft.png';
import exCounterEmpty from './explorer/r2-counter-empty.png';
import exCounterFilled from './explorer/r2-counter-filled.png';
import exTexture from './explorer/r2-surface-texture.png';
import exBand from './explorer/r2-top-band.png';
// Deep Sea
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
import dsCornerSoft from './deepsea/r2-corner-soft.png';
import dsCounterEmpty from './deepsea/r2-counter-empty.png';
import dsCounterFilled from './deepsea/r2-counter-filled.png';
import dsTexture from './deepsea/r2-surface-texture.png';
import dsBand from './deepsea/r2-top-band.png';
import dIdle from './deepsea/deniz-idle.webp';
import dCheer from './deepsea/deniz-cheer.webp';
import dThinking from './deepsea/deniz-thinking.webp';
import dCelebrate from './deepsea/deniz-celebrate.webp';
import dSleepy from './deepsea/deniz-sleepy.webp';
// Football
import fbScene from './football/scene-wide.webp';
import fbPattern from './football/pattern-tile.png';
import fbButterfly from './football/ambient-butterfly.png';
import fbDaisy from './football/ambient-daisy.png';
import fbLeaf from './football/ambient-leaf.png';
import fbBall from './football/celebration-ball.png';
import fbGlove from './football/celebration-glove.png';
import fbRosette from './football/celebration-rosette.png';
import fbStreamer from './football/celebration-streamer.png';
import fbNothing from './football/nothing-here-yet.webp';
import fbDone from './football/all-done.webp';
import fbCorner from './football/corner-soft.png';
import fbCounterEmpty from './football/counter-empty.png';
import fbCounterFilled from './football/counter-filled.png';
import fbTexture from './football/surface-texture.png';
import fbBand from './football/top-band.png';
import bIdle from './football/bramble-idle.webp';
import bCheer from './football/bramble-cheer.webp';
import bThinking from './football/bramble-thinking.webp';
import bCelebrate from './football/bramble-celebrate.webp';
import bSleepy from './football/bramble-sleepy.webp';
// Arena
import arScene from './arena/scene-wide.webp';
import arPattern from './arena/pattern-tile.png';
import arBreeze from './arena/ambient-breeze.png';
import arCourtBall from './arena/ambient-court-ball.png';
import arLeafPair from './arena/ambient-leaf-pair.png';
import arGem from './arena/celebration-gem.png';
import arJumpPad from './arena/celebration-jump-pad.png';
import arRibbon from './arena/celebration-ribbon.png';
import arTrophy from './arena/celebration-trophy.png';
import arNothing from './arena/nothing-here-yet.webp';
import arDone from './arena/all-done.webp';
import arCorner from './arena/corner-soft.png';
import arCounterEmpty from './arena/counter-empty.png';
import arCounterFilled from './arena/counter-filled.png';
import arTexture from './arena/surface-texture.png';
import arBand from './arena/top-band.png';
import tIdle from './arena/tavi-idle.webp';
import tCheer from './arena/tavi-cheer.webp';
import tThinking from './arena/tavi-thinking.webp';
import tCelebrate from './arena/tavi-celebrate.webp';
import tSleepy from './arena/tavi-sleepy.webp';
// Pop Stage
import psScene from './popstage/scene-wide.webp';
import psPattern from './popstage/pattern-tile.png';
import psBow from './popstage/ambient-bow.png';
import psHeart from './popstage/ambient-heart.png';
import psTwinkle from './popstage/ambient-twinkle.png';
import psConfetti from './popstage/celebration-confetti.png';
import psCelHeart from './popstage/celebration-heart.png';
import psLight from './popstage/celebration-light-stick.png';
import psStar from './popstage/celebration-star.png';
import psNothing from './popstage/nothing-here-yet.webp';
import psDone from './popstage/all-done.webp';
import psCorner from './popstage/corner-soft.png';
import psCounterEmpty from './popstage/counter-empty.png';
import psCounterFilled from './popstage/counter-filled.png';
import psTexture from './popstage/surface-texture.png';
import psBand from './popstage/top-band.png';
import lIdle from './popstage/luma-idle.webp';
import lCheer from './popstage/luma-cheer.webp';
import lThinking from './popstage/luma-thinking.webp';
import lCelebrate from './popstage/luma-celebrate.webp';
import lSleepy from './popstage/luma-sleepy.webp';

const pose = (idle: string, cheer: string, thinking: string, celebrate: string, sleepy: string): MascotPictures => ({ idle, cheer, thinking, celebrate, sleepy });

const sceneArt = (href: string): ComponentType => () => <image href={href} x="0" y="0" width="3072" height="1406" preserveAspectRatio="xMidYMax slice" />;
const patternArt = (href: string, size: number): ComponentType => () => <image href={href} x="0" y="0" width={size} height={size} />;
// Picture themes draw illustrations in a square 200x200 box (ThemeIllustration), the full width of the slot.
const illu = (href: string): ComponentType => () => <image href={href} x="0" y="0" width="200" height="200" preserveAspectRatio="xMidYMid meet" />;

function illustrations(base: ThemeDefinition['illustrations'], nothing: string, done: string): Record<IllustrationName, ComponentType> {
  return { ...base, emptyState: illu(nothing), endLesson: illu(done), celebration: illu(done) };
}

interface Def {
  key: string;
  label: string;
  colors: ThemeColors;
  radius: number;
  font: keyof typeof FONT_PRESETS;
  weight: number;
  mascot: MascotPictures;
  nothing: string;
  done: string;
  pics: Omit<ThemePictures, 'frame' | 'level' | 'glass' | 'btnRadius' | 'cornerSoft'> & { cornerSoft: string };
  frame: FrameSpec;
  level: 'calm' | 'balanced' | 'full';
  btnRadius: string;
  glass?: boolean;
  celebrationColors?: ThemeDefinition['celebration']['colors'];
}

function pictureTheme(d: Def): ThemeDefinition {
  const pics: ThemePictures = { ...d.pics, corner: d.pics.cornerSoft, frame: d.frame, level: d.level, glass: d.glass ?? false, btnRadius: d.btnRadius };
  return {
    ...explorerTheme,
    key: d.key,
    labelKey: `theme.${d.key}` as never,
    descriptionKey: `theme.${d.key}.description` as never,
    mascotNameKey: `theme.${d.key}.mascot` as never,
    colors: d.colors,
    shape: { ...explorerTheme.shape, radius: `${d.radius}px`, radiusSm: `${Math.round(d.radius * 0.75)}px`, borderWidth: '1px', borderWidthStrong: '2px', shadow: `${d.frame.shadow} var(--cc-shadow-color)` },
    typography: { ...explorerTheme.typography, display: FONT_PRESETS[d.font], weightHeading: d.weight, weightDisplay: d.weight + 50 },
    frame: undefined,
    ambient: undefined,
    Mascot: pictureMascot(d.mascot),
    mascotPictures: d.mascot,
    Decoration: () => <image href={pics.cornerSoft} x="0" y="0" width="100" height="100" preserveAspectRatio="xMidYMid meet" />,
    Pattern: patternArt(pics.pattern, 256),
    patternSize: 256,
    patternOpacity: 0.3,
    illustrations: illustrations(explorerTheme.illustrations, d.nothing, d.done),
    scene: { layers: [{ Art: sceneArt(pics.scene), viewBox: '0 0 3072 1406', fit: 'cover', anchor: 'bottom' }], opacity: 1, smallScreens: 'hidden' },
    celebration: { colors: d.celebrationColors ?? ['accent', 'deco-1', 'deco-2', 'deco-3', 'success'] },
    pictures: pics,
  };
}

const solid = (preset: 'solid' | 'dashed' | 'stitched' | 'dotted' | 'none', token: string, weight: number, opacity: number, offset = 6) => ({ preset, offset, weight, token, opacity });

export const explorerPicsTheme = pictureTheme({
  key: 'explorerpics',
  label: 'Explorer (pictures)',
  colors: themeColors({
    bg: '#f4efe3', surface: '#fffaf0', 'surface-2': '#efe4cc', border: '#c3b49c', 'border-strong': '#5b5140', 'text-muted': '#4f4a3d',
    accent: '#305f4d', 'accent-strong': '#244a3c', 'accent-soft': '#ebddab', focus: '#a8480f', 'icon-accent': '#a8480f', 'shadow-color': '#51493829',
    'level-0': '#efe4cc', 'level-edge-0': '#8d7a58', 'deco-1': '#1f6f5c', 'deco-2': '#c8642c', 'deco-3': '#cdbf9f', pattern: '#8a6d3b',
    'art-sky': '#e3efe9', 'art-ground': '#e6d6b0', 'art-light': '#fff3cf',
  }),
  radius: 11, font: 'friendly', weight: 700, mascot: COMPY_PICTURES, nothing: exNothing, done: exDone, level: 'full', btnRadius: '9px',
  frame: { radius: 11, edge: { preset: 'deckled', amp: 5 }, border: { weight: 1, token: 'border' }, trim: solid('stitched', 'border-strong', 1.5, 0.75), shadow: '0 3px 8px', cornerOn: ['routine'], cornerSide: 'left' },
  pics: {
    scene: exScene, pattern: exPattern, corner: exCornerSoft, cornerSoft: exCornerSoft, texture: exTexture, band: exBand, bandColor: '#faf3e2', counterOn: exCounterFilled, counterOff: exCounterEmpty,
    ambient: [{ src: exPlane, kind: 'drift', size: 64 }, { src: exLeaf, kind: 'drift', size: 44 }, { src: exBird, kind: 'drift', size: 60 }, { src: exLeaf, kind: 'drift', size: 36 }],
    celebration: [exStar, exPin, exCompass, exConfetti],
  },
});

export const deepSeaTheme = pictureTheme({
  key: 'deepsea',
  label: 'Deep Sea',
  colors: themeColors({
    bg: '#eaf6f8', surface: '#fafdfd', 'surface-2': '#d8ecef', text: '#123440', 'text-muted': '#405f6a', border: '#a3c8cb', 'border-strong': '#405f6a',
    accent: '#14647b', 'accent-strong': '#0e4a5c', 'accent-soft': '#d8ecef', focus: '#a8480f', success: '#23664e', warning: '#80571b', danger: '#a13649', 'danger-strong': '#7f2a3a',
    'shadow-color': '#244b5429', 'icon-accent': '#14647b', 'level-0': '#d8ecef', 'level-edge-0': '#4a9ea5', 'deco-1': '#7dcbc9', 'deco-2': '#ffa58a', 'deco-3': '#e9c876', pattern: '#7dcbc9',
    'mascot-body': '#8bb872', 'mascot-belly': '#f6d58f', 'mascot-accent': '#f26b3a', 'art-sky': '#d8ecef', 'art-ground': '#e9c876', 'art-light': '#fafdfd',
  }),
  radius: 19, font: 'rounded', weight: 650, mascot: pose(dIdle, dCheer, dThinking, dCelebrate, dSleepy), nothing: dsNothing, done: dsDone, level: 'full', btnRadius: '999px',
  frame: { radius: 19, edge: { preset: 'softWave', amp: 5 }, border: { weight: 1, token: 'border' }, trim: solid('solid', 'level-edge-0', 1.5, 0.85), shadow: '0 5px 18px', cornerOn: ['core.timer'], cornerSide: 'right' },
  pics: {
    scene: dsScene, pattern: dsPattern, corner: dsCornerSoft, cornerSoft: dsCornerSoft, texture: dsTexture, band: dsBand, bandColor: '#e3f3f2', counterOn: dsCounterFilled, counterOff: dsCounterEmpty,
    ambient: [{ src: dsFish, kind: 'drift', size: 64 }, { src: dsJelly, kind: 'rise', size: 60 }, { src: dsBubbles, kind: 'rise', size: 48 }, { src: dsFish, kind: 'drift', size: 44 }, { src: dsBubbles, kind: 'rise', size: 36 }],
    celebration: [dsStarfish, dsShell, dsPearl, dsBurst],
  },
});

// Football: notes say Balanced, frame A (a shallow run of clipped grass tips), 14 px radius, 1 px sage border, teal button 10 px.
export const footballTheme = pictureTheme({
  key: 'football',
  label: 'Football day',
  colors: themeColors({
    bg: '#edf3e5', surface: '#fcfcf3', 'surface-2': '#dfebd9', text: '#203b34', 'text-muted': '#496252', border: '#c3d2bf', 'border-strong': '#496252',
    accent: '#185d6b', 'accent-strong': '#124952', 'accent-soft': '#d9ecea', focus: '#a8480f', success: '#2e654a', warning: '#80591e', danger: '#a13649', 'danger-strong': '#7f2a3a',
    'shadow-color': '#3b594429', 'icon-accent': '#185d6b', 'level-0': '#dfebd9', 'level-edge-0': '#6f9a74', 'deco-1': '#8cc28f', 'deco-2': '#f0c978', 'deco-3': '#8dc8b7', pattern: '#8cc28f',
    'art-sky': '#dfebd9', 'art-ground': '#8cc28f', 'art-light': '#fcfcf3',
  }),
  radius: 14, font: 'friendly', weight: 650, mascot: pose(bIdle, bCheer, bThinking, bCelebrate, bSleepy), nothing: fbNothing, done: fbDone, level: 'balanced', btnRadius: '10px',
  frame: { radius: 14, edge: { preset: 'deckled', amp: 4.5 }, border: { weight: 1, token: 'border' }, trim: solid('none', 'level-edge-0', 0, 0), shadow: '0 3px 8px', cornerOn: [] },
  pics: {
    scene: fbScene, pattern: fbPattern, corner: fbCorner, cornerSoft: fbCorner, texture: fbTexture, band: fbBand, bandColor: '#f2f6e8', counterOn: fbCounterFilled, counterOff: fbCounterEmpty,
    ambient: [{ src: fbButterfly, kind: 'drift', size: 52 }, { src: fbDaisy, kind: 'drift', size: 40 }, { src: fbLeaf, kind: 'drift', size: 40 }],
    celebration: [fbBall, fbGlove, fbRosette, fbStreamer],
  },
});

// Arena: Balanced, frame C (one lavender bumper tucked behind the stage card's upper-right corner), 19 px feature cards, 9 px students, violet 11 px buttons.
export const arenaTheme = pictureTheme({
  key: 'arena',
  label: 'Arena',
  colors: themeColors({
    bg: '#ecf6ee', surface: '#fcfdf9', 'surface-2': '#ddefe5', text: '#292b49', 'text-muted': '#4d5870', border: '#c4d5ce', 'border-strong': '#4d5870',
    accent: '#5145aa', 'accent-strong': '#3d337f', 'accent-soft': '#e6e1f7', focus: '#a8480f', success: '#226348', warning: '#80531d', danger: '#a13649', 'danger-strong': '#7f2a3a',
    'shadow-color': '#303d4b29', 'icon-accent': '#5145aa', 'level-0': '#ddefe5', 'level-edge-0': '#7a9a8e', 'deco-1': '#46c6ac', 'deco-2': '#ffbd70', 'deco-3': '#a997eb', pattern: '#46c6ac',
    'art-sky': '#ddefe5', 'art-ground': '#a997eb', 'art-light': '#fcfdf9',
  }),
  radius: 19, font: 'clean', weight: 650, mascot: pose(tIdle, tCheer, tThinking, tCelebrate, tSleepy), nothing: arNothing, done: arDone, level: 'balanced', btnRadius: '11px',
  frame: { radius: 19, studentRadius: 9, edge: { preset: 'straight', amp: 0 }, border: { weight: 1, token: 'border' }, trim: solid('none', 'level-edge-0', 0, 0), shadow: '0 5px 12px', cornerOn: ['routine'], cornerSide: 'right' },
  pics: {
    scene: arScene, pattern: arPattern, corner: arCorner, cornerSoft: arCorner, texture: arTexture, band: arBand, bandColor: '#eff6e9', counterOn: arCounterFilled, counterOff: arCounterEmpty,
    ambient: [{ src: arBreeze, kind: 'drift', size: 56 }, { src: arLeafPair, kind: 'drift', size: 44 }, { src: arCourtBall, kind: 'drift', size: 40 }],
    celebration: [arTrophy, arRibbon, arGem, arJumpPad],
  },
});

// Pop Stage: Balanced, frame B (fine lilac inset line) on the timer only, 18 px cards, 11 px students, indigo 12 px buttons.
export const popStageTheme = pictureTheme({
  key: 'popstage',
  label: 'Pop Stage',
  colors: themeColors({
    bg: '#f5f0fa', surface: '#fffcff', 'surface-2': '#eae4f6', text: '#30263f', 'text-muted': '#594b69', border: '#cfc5dc', 'border-strong': '#594b69',
    accent: '#4a458f', 'accent-strong': '#363269', 'accent-soft': '#e8e5f7', focus: '#a8480f', success: '#236555', warning: '#765316', danger: '#a13649', 'danger-strong': '#7f2a3a',
    'shadow-color': '#4c3a6524', 'icon-accent': '#4a458f', 'level-0': '#eae4f6', 'level-edge-0': '#9a86c0', 'deco-1': '#efa9c9', 'deco-2': '#9ddccf', 'deco-3': '#abcff1', pattern: '#efa9c9',
    'art-sky': '#eae4f6', 'art-ground': '#efa9c9', 'art-light': '#fffcff',
  }),
  radius: 18, font: 'rounded', weight: 700, mascot: pose(lIdle, lCheer, lThinking, lCelebrate, lSleepy), nothing: psNothing, done: psDone, level: 'balanced', btnRadius: '12px',
  frame: { radius: 18, studentRadius: 11, edge: { preset: 'straight', amp: 0 }, border: { weight: 1, token: 'border' }, trim: solid('solid', 'level-edge-0', 1.5, 0.85), shadow: '0 4px 14px', cornerOn: [], trimOn: ['core.timer'] },
  pics: {
    scene: psScene, pattern: psPattern, corner: psCorner, cornerSoft: psCorner, texture: psTexture, band: psBand, bandColor: '#f7f1fa', counterOn: psCounterFilled, counterOff: psCounterEmpty,
    ambient: [{ src: psHeart, kind: 'rise', size: 44 }, { src: psBow, kind: 'drift', size: 48 }, { src: psTwinkle, kind: 'rise', size: 36 }],
    celebration: [psStar, psCelHeart, psLight, psConfetti],
  },
});
