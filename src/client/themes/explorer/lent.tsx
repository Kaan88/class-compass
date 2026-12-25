/**
 * What Explorer lends to imported themes built on it (`base: 'explorer'`; S57a, D-331). Until S58a a package
 * without art of its own takes these v1 slots from its base (`definitionFromPackage`). Explorer itself never
 * draws them: it fills picture slots. The illustrations show the mascot of the theme that draws them, on its
 * own sky and ground (one mascot everywhere, D-166), so a package with its own mascot never shows Compy.
 * S58a deletes this file with the v1 art path.
 */
import type { ComponentType } from 'react';
import { mascotSlot, Place, Scene } from '../art.tsx';
import { pictureMascot } from '../mascots/index.tsx';
import type { IllustrationName, MascotPose } from '../types.ts';
import { COMPY_PICTURES, explorerPictures } from './pictures.ts';

export const LentMascot = pictureMascot(COMPY_PICTURES);
const Mascot = mascotSlot(LentMascot);

const withMascot = (pose: MascotPose): ComponentType =>
  function LentIllustration() {
    return (
      <Scene>
        <Place x={50} y={20} s={1}>
          <Mascot pose={pose} />
        </Place>
      </Scene>
    );
  };

export const lentIllustrations: Record<IllustrationName, ComponentType> = {
  lockScreen: withMascot('sleepy'),
  emptyState: withMascot('idle'),
  threshold: withMascot('thinking'),
  startLesson: withMascot('cheer'),
  endLesson: withMascot('idle'),
  celebration: withMascot('celebrate'),
};

/** The compass of the corner accent. */
export function LentDecoration() {
  return <image href={explorerPictures['frame.cornerAccent']} x="0" y="0" width="100" height="100" preserveAspectRatio="xMidYMid meet" />;
}

export const LENT_PATTERN_SIZE = 256;
/** The contour-line tile at its own repeat. */
export function LentPattern() {
  return <image href={explorerPictures.pattern} x="0" y="0" width={LENT_PATTERN_SIZE} height={LENT_PATTERN_SIZE} />;
}
