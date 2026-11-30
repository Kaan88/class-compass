import sharp from 'sharp';
import { AVATAR_PICTURE_EDGE, AVATAR_PICTURE_MAX_DIMENSION } from '../../../shared/avatarPictures.ts';
import { invalid } from '../../lib/errors.ts';

const LIMIT_INPUT_PIXELS = 50_000_000;

/** The raster input has already been sniffed. Produce one 512 px WebP without metadata. */
export async function encodeSquarePicture(input: Buffer): Promise<Buffer> {
  let meta: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>;
  try {
    meta = await sharp(input, { limitInputPixels: false, animated: true }).metadata();
  } catch {
    throw invalid('The picture could not be read', { reason: 'IMAGE_UNREADABLE' });
  }
  if ((meta.pages ?? 1) > 1) throw invalid('Moving pictures cannot be used', { reason: 'IMAGE_ANIMATED' });
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  if (!w || !h) throw invalid('The picture could not be read', { reason: 'IMAGE_UNREADABLE' });
  if (w > AVATAR_PICTURE_MAX_DIMENSION || h > AVATAR_PICTURE_MAX_DIMENSION || w * h > LIMIT_INPUT_PIXELS) throw invalid('The picture is too big', { reason: 'IMAGE_TOO_LARGE' });
  try {
    // sharp writes no metadata unless asked to: EXIF, GPS, XMP, ICC and appended bytes are gone.
    return await sharp(input, { limitInputPixels: LIMIT_INPUT_PIXELS, failOn: 'error', animated: false })
      .rotate()
      .resize({ width: AVATAR_PICTURE_EDGE, height: AVATAR_PICTURE_EDGE, fit: 'cover', position: 'centre' })
      .webp({ quality: 85 })
      .toBuffer();
  } catch {
    throw invalid('The picture could not be read', { reason: 'IMAGE_UNREADABLE' });
  }
}
