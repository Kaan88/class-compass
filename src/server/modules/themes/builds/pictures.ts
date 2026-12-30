/**
 * The picture side of a theme build (S61, D-345): what is asked for each picture, and how the provider's answer
 * becomes a stored slot picture. No database and no network here.
 */
import type { BuildTexts } from '../../../../shared/contracts/themeBuilds.ts';
import type { ThemePackage } from '../../../../shared/themePackage/schema.ts';
import type { ImageRequest } from '../../aiConnections/adapters/types.ts';

export interface BuildPrompt {
  prompt: string;
  shape: NonNullable<ImageRequest['shape']>;
  background: NonNullable<ImageRequest['background']>;
  quality: NonNullable<ImageRequest['quality']>;
  /** Pictures of the same build to send along when they exist (generated ones only, never an upload). */
  references: string[];
}

/** The provider's picture cannot become this slot's picture (empty, no cut-out possible, too heavy). */
export class UnusablePicture extends Error {}

/** The exact request for one picture (an id of `BUILD_PICTURES`, not a derived one). */
export function buildPrompt(_picture: string, _pkg: ThemePackage, _texts: BuildTexts, _note: string): BuildPrompt {
  throw new Error('Not built yet');
}

/** Turns provider or uploaded bytes (PNG, JPEG, WebP) into the slot's WebP: size, cut-out, tile seams, byte limit. */
export function finishPicture(_picture: string, _source: Buffer): Promise<Buffer> {
  return Promise.reject(new Error('Not built yet'));
}

/** `scene.strip` cut from the finished `scene.back`. */
export function deriveStrip(_scene: Buffer): Promise<Buffer> {
  return Promise.reject(new Error('Not built yet'));
}
