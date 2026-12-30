import type { ThemeIssue, ThemeReport } from '../../../shared/themePackage/validate.ts';

const messages = {
  archive: 'The file is not a readable ZIP archive.',
  upload: 'Send exactly one theme bundle file.',
  compressedSize: 'The archive exceeds the 8 MB upload limit.',
  inflatedSize: 'The unpacked archive exceeds the 12 MB limit.',
  entryCount: 'The archive contains more than 64 entries.',
  entryPath: 'An archive entry has an invalid path.',
  entryType: 'Only regular files are accepted in the archive.',
  duplicate: 'The archive contains a duplicate entry.',
  encrypted: 'Encrypted archive entries are not supported.',
  entrySize: 'An archive entry does not match its declared size.',
  checksum: 'An archive entry failed its checksum.',
  unlisted: 'The archive contains a file not listed in theme.json.',
  missingManifest: 'The archive has no theme.json file.',
  manifestEncoding: 'theme.json must be encoded as UTF-8.',
  provenance: 'provenance.json must be a valid JSON object.',
  missingPicture: 'This picture file is missing.',
  pictureDecode: 'This picture could not be decoded as a still WebP.',
  pictureFormat: 'Use a still WebP at the dimensions required by this slot.',
  pictureBytes: 'This picture exceeds the byte limit for its slot.',
  pictureAlpha: 'This picture does not meet the transparency rule for its slot.',
  pictureContrast: 'Text would not have enough contrast on this picture.',
  pictureBudget: 'The theme exceeds a combined picture size budget.',
} as const;

export class BundleFault extends Error {
  readonly reason: keyof typeof messages;
  readonly path: string;

  constructor(reason: keyof typeof messages, path = '') {
    super(messages[reason]);
    this.reason = reason;
    this.path = path;
  }
}

export const bundleFailure = (error: unknown, prior?: ThemeReport): ThemeReport => {
  const problem = error instanceof BundleFault ? error : new BundleFault('archive');
  const issue: ThemeIssue = { code: 'BUNDLE', path: problem.path, message: problem.message, params: { reason: problem.reason } };
  return { ok: false, key: null, errors: [issue], warnings: prior?.warnings ?? [], stats: prior?.stats ?? { bytes: 0 } };
};
