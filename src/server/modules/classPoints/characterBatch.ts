/**
 * Several character pictures in one request (S45, D-236; the rules of D-223): multipart `file` parts, each a still picture or a .zip
 * of pictures. S46 (D-244): an optional text field `names` before the file parts gives the picture parts their names (a JSON
 * array, index-aligned with the file parts in order: a zip part takes an empty entry, its pictures are named from their file
 * names, and a zip part given a name is refused as `FILE_TYPE_NOT_ALLOWED`);
 * an empty entry, or a picture without one, is named from its file name by the shared rule (`nameFromFileName`). This file only receives and unpacks bytes into temp files; every picture then takes the single
 * upload's path (`storeBatchPicture` → `ingestTemp`: sniffing, re-encoding, quota, audit), and one bad file never
 * stops the others.
 *
 * Zip safety: nothing is ever written under an entry's name (only its base name is kept, as the picture's name);
 * the entries are listed lazily and counted; every entry is inflated as a stream into a temp file while its bytes
 * are counted, and stopped at the picture limit and at the request's unpacking budget, whatever sizes the zip
 * declares; an encrypted zip is refused; a zip inside a zip is an entry that is not a picture.
 */
import fsp from 'node:fs/promises';
import type { Readable } from 'node:stream';
import type { FastifyRequest } from 'fastify';
import yauzl from 'yauzl';
import type { z } from 'zod';
import * as C from '../../../shared/contracts/classPointCharacters.ts';
import type { LocalizedTextValue } from '../../../shared/contracts/define.ts';
import { UPLOAD_LIMITS } from '../../../shared/contracts/files.ts';
import { nameFromFileName } from '../../../shared/characterNames.ts';
import { zipEntryName } from '../../../shared/zipNames.ts';
import { requireUser, type RequestContext } from '../../lib/context.ts';
import { AppError, invalid } from '../../lib/errors.ts';
import { cleanFileName } from '../files/service.ts';
import { newTempPath, removeQuietly } from '../files/storage.ts';
import { spendPicture } from './pictureBudget.ts';
import { assertUploadAllowed, storeBatchPicture } from './characters.ts';

type Reason = C.CharacterBatchReason;
const LIMITS = C.CHARACTER_BATCH;
const PICTURE_MAX = UPLOAD_LIMITS.character_picture;
/** Local file header, empty archive, spanned archive: how a zip starts. */
const ZIP_STARTS = [0x04034b50, 0x06054b50, 0x08074b50];
/** What an operating system adds to a zip by itself: skipped without a word. */
const JUNK_NAMES = new Set(['thumbs.db', 'desktop.ini']);

/**
 * The `names` field (S46, D-244): a JSON array of at most `maxPictures` strings of at most the name limit (after trimming).
 * Anything else refuses the request before a file is read.
 */
function parseNames(value: unknown): string[] {
  let parsed: unknown;
  try {
    parsed = typeof value === 'string' ? JSON.parse(value) : null;
  } catch {
    parsed = null;
  }
  if (!Array.isArray(parsed) || parsed.length > LIMITS.maxPictures || !parsed.every((n) => typeof n === 'string' && n.trim().length <= C.CHARACTER_NAME_MAX)) {
    throw invalid('The picture names are not a list of names', { reason: 'BAD_NAMES' });
  }
  return (parsed as string[]).map((n) => n.trim());
}

function reasonOf(err: unknown): Reason | null {
  const reason = err instanceof AppError ? (err.details as { reason?: unknown } | undefined)?.reason : undefined;
  if ((C.CHARACTER_BATCH_REASONS as readonly unknown[]).includes(reason)) return reason as Reason;
  return err instanceof AppError ? 'FAILED' : null;
}

/**
 * Write a stream to `tmp`, asking `check` after each chunk whether to go on. A refused multipart part is read to
 * its end without being written (`drain`), because closing it early would end the whole request's parts; a zip
 * entry is closed at once, which stops the inflating.
 */
async function spool(source: Readable, tmp: string, drain: boolean, check: (chunk: Buffer) => Reason | null): Promise<Reason | null> {
  const fh = await fsp.open(tmp, 'wx');
  let refused: Reason | null = null;
  try {
    for await (const chunk of source as AsyncIterable<Buffer>) {
      if (refused) continue;
      refused = check(chunk);
      if (!refused) await fh.write(chunk);
      else if (!drain) break;
    }
  } finally {
    await fh.close();
  }
  return refused;
}

interface ZipEntry {
  entry: yauzl.Entry;
  fileName: string;
}

const openZip = (file: string) => new Promise<yauzl.ZipFile>((resolve, reject) => {
  // `decodeStrings: false`: yauzl would refuse the whole zip for a `..` or absolute name; the names are only labels here.
  yauzl.open(file, { lazyEntries: true, autoClose: false, decodeStrings: false, validateEntrySizes: true }, (err, zip) => (err ? reject(err) : resolve(zip)));
});

const closeZip = (zip: yauzl.ZipFile) => new Promise<void>((resolve) => {
  if (!zip.isOpen) return resolve();
  // The file closes once every entry stream has let go of it; the request never waits long for that.
  const timer = setTimeout(resolve, 5000);
  zip.once('close', () => {
    clearTimeout(timer);
    resolve();
  });
  zip.close();
});

/** The entries that could be pictures, or why the whole zip is refused. Reads the directory only, one entry at a time. */
function listZip(zip: yauzl.ZipFile): Promise<ZipEntry[] | Reason> {
  return new Promise((resolve) => {
    if (zip.entryCount > LIMITS.zipMaxDirectoryEntries) return resolve('ZIP_TOO_MANY_ENTRIES');
    const found: ZipEntry[] = [];
    let seen = 0;
    zip.on('error', () => resolve('ZIP_UNREADABLE'));
    zip.on('end', () => resolve(found.length ? found : 'ZIP_EMPTY'));
    zip.on('entry', (entry: yauzl.Entry) => {
      if (++seen > LIMITS.zipMaxDirectoryEntries) return resolve('ZIP_TOO_MANY_ENTRIES');
      if (entry.isEncrypted()) return resolve('ZIP_ENCRYPTED');
      const path = zipEntryName(entry.fileNameRaw, (entry.generalPurposeBitFlag & 0x800) !== 0);
      const segments = path.split(/[\\/]/u);
      const base = segments.at(-1) ?? '';
      const fileName = cleanFileName(base);
      // Folders, macOS resource forks, dot files and Windows thumbnails are not the teacher's pictures.
      const skip = base === '' || base.startsWith('.') || segments.includes('__MACOSX') || JUNK_NAMES.has(base.toLowerCase()) || !fileName;
      // Only an entry that could be a picture counts towards the zip's limit (S49, D-292).
      if (!skip && found.length >= LIMITS.zipMaxEntries) return resolve('ZIP_TOO_MANY_ENTRIES');
      if (!skip) found.push({ entry, fileName });
      zip.readEntry();
    });
    zip.readEntry();
  });
}

const entryStream = (zip: yauzl.ZipFile, entry: yauzl.Entry) => new Promise<Readable>((resolve, reject) => {
  zip.openReadStream(entry, (err, stream) => {
    if (err) return reject(err);
    // The stream inflates ahead of its reader, so it can fail (a size that lies, broken data) before anyone reads it
    // or after the reader stopped: without a listener that error would end the process. The reader still gets it.
    stream.on('error', () => undefined);
    resolve(stream);
  });
});

export async function uploadPictureBatch(ctx: RequestContext, input: z.infer<typeof C.uploadCharacterBatch.input>, req: FastifyRequest): Promise<z.infer<typeof C.uploadCharacterBatch.output>> {
  assertUploadAllowed(ctx, input.confirmed); // once for the batch, before anything is read
  if (!req.isMultipart()) throw invalid('Send the files as multipart form data', { reason: 'NOT_MULTIPART' });
  const both = !input.en && !input.tr;
  const localized = (name: string): LocalizedTextValue => ({ ...(both || input.en ? { en: name } : {}), ...(both || input.tr ? { tr: name } : {}) });
  const results: C.CharacterBatchResult[] = [];
  const used = { pictures: 0, bytes: 0, inflated: 0 };
  const fail = (file: string, reason: Reason) => results.push({ file, reason, picture: null });
  // The names a file name gives follow the page's language: Turkish casing when only Turkish names are stored.
  const locale = input.tr && !input.en ? 'tr' : 'en';
  /** The names sent for the file parts (S46), and how many file parts came so far (counted before anything can fail). */
  let names: string[] = [];
  let fileParts = 0;

  /**
   * Consumes `tmp`. Counts every try that is re-encoded, so one request re-encodes at most `maxPictures` pictures. A picture
   * without a name is refused before it counts or spends the minute's budget (S49, D-293: a .zip of camera-named pictures).
   */
  async function addPicture(tmp: string, fileName: string, given = '') {
    try {
      if (used.pictures >= LIMITS.maxPictures) return fail(fileName, 'BATCH_FULL');
      const name = given || nameFromFileName(fileName, locale);
      if (!name) return fail(fileName, 'NAME_REQUIRED');
      used.pictures += 1;
      if (!spendPicture(requireUser(ctx).id, ctx.now())) return fail(fileName, 'RATE_LIMITED');
      const picture = await storeBatchPicture(ctx, tmp, fileName, localized(name));
      results.push({ file: fileName, reason: null, picture });
    } catch (err) {
      const reason = reasonOf(err);
      if (!reason) req.log.error({ err }, 'character batch: a picture could not be stored');
      fail(fileName, reason ?? 'FAILED');
    } finally {
      await removeQuietly(tmp);
    }
  }

  async function addZip(zipTmp: string, zipName: string) {
    let zip: yauzl.ZipFile;
    try {
      zip = await openZip(zipTmp);
    } catch {
      return fail(zipName, 'ZIP_UNREADABLE');
    }
    try {
      const listed = await listZip(zip);
      if (!Array.isArray(listed)) return fail(zipName, listed);
      for (const { entry, fileName } of listed) {
        if (used.pictures >= LIMITS.maxPictures) fail(fileName, 'BATCH_FULL');
        else if (entry.uncompressedSize > PICTURE_MAX) fail(fileName, 'FILE_TOO_LARGE');
        else if (used.inflated >= LIMITS.zipMaxInflatedBytes) fail(fileName, 'BATCH_TOO_LARGE');
        else {
          const tmp = await newTempPath(ctx.config);
          let size = 0;
          let refused: Reason | null;
          try {
            // The declared size above only saves work: these counters decide.
            refused = await spool(await entryStream(zip, entry), tmp, false, (chunk) => {
              size += chunk.length;
              used.inflated += chunk.length;
              return size > PICTURE_MAX ? 'FILE_TOO_LARGE' : used.inflated > LIMITS.zipMaxInflatedBytes ? 'BATCH_TOO_LARGE' : null;
            });
          } catch {
            refused = 'ZIP_UNREADABLE'; // a method this reader does not know, a wrong checksum or size, a cut-off file
          }
          if (refused) {
            await removeQuietly(tmp);
            fail(fileName, refused);
          } else await addPicture(tmp, fileName);
        }
      }
    } finally {
      await closeZip(zip);
    }
  }

  async function addPart(part: { filename: string; file: Readable & { truncated?: boolean } }) {
    // The name sent for this part, by its place among the file parts: counted first, so a part that fails or turns out to be a
    // zip never moves the names of the parts after it (S46 review).
    fileParts += 1;
    const given = (names[fileParts - 1] ?? '').trim();
    const fileName = cleanFileName(part.filename) ?? '';
    const tmp = await newTempPath(ctx.config);
    try {
      let size = 0;
      let head = Buffer.alloc(0);
      let isZip = false;
      const tooLarge = () => (isZip ? 'ZIP_TOO_LARGE' : 'FILE_TOO_LARGE');
      const refused = await spool(part.file, tmp, true, (chunk) => {
        if (head.length < 4) {
          head = Buffer.concat([head, chunk.subarray(0, 4 - head.length)]);
          isZip = head.length === 4 && ZIP_STARTS.includes(head.readUInt32LE(0));
        }
        size += chunk.length;
        used.bytes += chunk.length;
        return used.bytes > LIMITS.maxBytes ? 'BATCH_TOO_LARGE' : size > (isZip ? LIMITS.zipMaxBytes : PICTURE_MAX) ? tooLarge() : null;
      }) ?? (part.file.truncated ? tooLarge() : null);
      if (refused) fail(fileName, refused);
      // A zip the page named as one picture (a zip saved as .png): one answer for the one picture the page sent, never its contents.
      else if (isZip && given) fail(fileName, 'FILE_TYPE_NOT_ALLOWED');
      else if (isZip) await addZip(tmp, fileName);
      else return await addPicture(tmp, fileName, given);
    } catch (err) {
      req.log.error({ err }, 'character batch: a file could not be received');
      part.file.resume();
      fail(fileName, 'FAILED');
    }
    await removeQuietly(tmp);
  }

  try {
    // `throwFileSizeLimit: false` (read by @fastify/multipart, missing from its types): a part over the size limit is
    // cut and marked `truncated` instead of ending the whole request, so the other files still get their answer.
    // S46: a few text fields (`names`, 50 Turkish names of 60 characters in JSON fit in 16 KiB); the app-wide limits stay.
    const options = { limits: { files: LIMITS.maxPictures, parts: LIMITS.maxPictures + 10, fileSize: LIMITS.zipMaxBytes, fields: 4, fieldSize: 16 * 1024 }, throwFileSizeLimit: false };
    const parts = req.parts(options as Parameters<typeof req.parts>[0]);
    let sawFile = false;
    for await (const part of parts) {
      if (part.type === 'file') {
        sawFile = true;
        await addPart(part);
      } else if (part.fieldname === 'names' && !sawFile) names = parseNames(part.value); // a field after the files is ignored
    }
  } catch (err) {
    // More parts than a batch holds (the page never sends that many): what was read is answered. A broken body with
    // nothing read is an error; with something read, the teacher still learns which pictures were added.
    const code = (err as { code?: string }).code;
    if (err instanceof AppError && (err.details as { reason?: string } | undefined)?.reason === 'BAD_NAMES') throw err;
    if (code !== 'FST_FILES_LIMIT' && code !== 'FST_PARTS_LIMIT' && !results.length) throw err;
  }
  return { results };
}
