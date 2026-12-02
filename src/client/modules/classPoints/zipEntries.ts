/**
 * S46 (D-244): the pictures inside a .zip a teacher chose, opened in the browser so they show as round thumbnails with
 * their own names before anything is sent. No new dependency: the zip's directory is read with `Blob.slice` (no full
 * copy) and each entry is inflated with `DecompressionStream('deflate-raw')` (a stored entry is taken as it is).
 *
 * The limits of `CHARACTER_BATCH`, here for one zip: at most 200 entries that could be pictures among at most 1000
 * directory entries (skipped ones count only towards the 1000, S49 D-292), at most 100 MB unpacked and 8 MB a picture,
 * counted while inflating whatever sizes the zip declares. The server applies the same entry limits to each zip it
 * opens, but its 100 MB unpacking budget is for the whole request, which may hold several zips; it opens a zip only
 * when the browser could not. An encrypted or a ZIP64 archive is refused as a whole.
 * Folders, `__MACOSX/`, `.DS_Store`, `Thumbs.db`, `desktop.ini` and dot files are skipped without a word; only the base
 * name of an entry is kept (read as UTF-8 or as CP857, `zipEntryName`). Nothing is written anywhere: the pictures are
 * `File`s in memory, checked like chosen pictures.
 * A browser without `DecompressionStream` sends the zip as it is (`canOpenZips`), and the server names its pictures.
 */
import { CHARACTER_BATCH } from '../../../shared/contracts/classPointCharacters.ts';
import { UPLOAD_LIMITS } from '../../../shared/contracts/files.ts';
import { zipEntryName } from '../../../shared/zipNames.ts';

/** Why the whole zip cannot be opened here (the batch reasons, so the page reuses their words). */
export type ZipRefusal = 'ZIP_ENCRYPTED' | 'ZIP_TOO_MANY_ENTRIES' | 'ZIP_EMPTY' | 'ZIP_UNREADABLE';
/** Why one entry is left out. */
export type ZipEntryRefusal = 'FILE_TOO_LARGE' | 'ZIP_UNREADABLE' | 'BATCH_TOO_LARGE';

export interface ZipContents {
  files: File[];
  refused: Array<{ name: string; reason: ZipEntryRefusal }>;
}

const PICTURE_MAX = UPLOAD_LIMITS.character_picture;
const JUNK = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);
const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

/** The types browsers give a .zip; never "application/gzip" or "application/x-gzip" (a .gz or .tar.gz, sixth review). */
const ZIP_TYPES = /^(?:application\/(?:x-)?zip(?:-compressed)?|multipart\/x-zip)$/iu;
export const isZip = (file: File) => /\.zip$/iu.test(file.name) || ZIP_TYPES.test(file.type);
/** Whether this browser can open a zip here; without it the zip is sent as it is. */
export const canOpenZips = () => typeof DecompressionStream === 'function';

const bytes = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

/** The end-of-central-directory record: within the last 64 KiB + 22 bytes. */
async function endRecord(zip: File) {
  const tailStart = Math.max(0, zip.size - (0xffff + 22));
  const tail = await bytes(zip.slice(tailStart));
  const view = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  for (let i = tail.length - 22; i >= 0; i -= 1) {
    if (view.getUint32(i, true) !== 0x06054b50) continue;
    // A ZIP64 locator right before it, or the 16- and 32-bit fields at their maximum, mean ZIP64.
    const zip64 = (i >= 20 && view.getUint32(i - 20, true) === 0x07064b50) || view.getUint16(i + 10, true) === 0xffff || view.getUint32(i + 12, true) === 0xffffffff || view.getUint32(i + 16, true) === 0xffffffff;
    return { entries: view.getUint16(i + 10, true), size: view.getUint32(i + 12, true), offset: view.getUint32(i + 16, true), zip64 };
  }
  return null;
}

/** Inflates (or copies) one entry, counting its bytes; stops at the picture limit and at what is left of the budget. */
async function readEntry(data: Blob, method: number, budget: { left: number }): Promise<Uint8Array | ZipEntryRefusal> {
  if (method === 0) {
    if (data.size > PICTURE_MAX) return 'FILE_TOO_LARGE';
    if (data.size > budget.left) return 'BATCH_TOO_LARGE';
    budget.left -= data.size;
    return bytes(data);
  }
  if (method !== 8) return 'ZIP_UNREADABLE';
  // Deflate never makes data much smaller than about 1:1 when it does not compress (at most 5 bytes per 64 KiB block), so
  // compressed bytes well over the picture limit inflate to more than it: refused before anything is read (fifth review: a
  // video of 1 GB in the zip was read into memory whole first).
  if (data.size > PICTURE_MAX + PICTURE_MAX / 1000 + 1024) return 'FILE_TOO_LARGE';
  // The compressed bytes of one entry are read at once (at most a little over the picture limit) and inflated as a stream.
  let packed: Uint8Array;
  try {
    packed = await bytes(data);
  } catch {
    return 'ZIP_UNREADABLE';
  }
  const source = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(packed);
      c.close();
    },
  });
  const reader = source.pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > PICTURE_MAX || size > budget.left) {
        await reader.cancel().catch(() => undefined);
        return size > PICTURE_MAX ? 'FILE_TOO_LARGE' : 'BATCH_TOO_LARGE';
      }
      parts.push(value);
    }
  } catch {
    return 'ZIP_UNREADABLE';
  }
  budget.left -= size;
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/**
 * The pictures of a zip (and the entries left out, with why), or why the whole zip cannot be opened. `maxBytes` is the
 * unpacking budget (the zip's limit, or less when the page holds other unpacked pictures, S49 D-293).
 */
export async function zipEntries(zip: File, maxBytes: number = CHARACTER_BATCH.zipMaxInflatedBytes): Promise<ZipContents | ZipRefusal> {
  try {
    const end = await endRecord(zip);
    if (!end || end.offset + end.size > zip.size) return 'ZIP_UNREADABLE';
    if (end.zip64) return 'ZIP_UNREADABLE';
    if (end.entries > CHARACTER_BATCH.zipMaxDirectoryEntries) return 'ZIP_TOO_MANY_ENTRIES';
    const dir = await bytes(zip.slice(end.offset, end.offset + end.size));
    const view = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
    type Entry = { name: string; method: number; compressed: number; local: number };
    const entries: Entry[] = [];
    let seen = 0;
    for (let p = 0; p + 46 <= dir.length; ) {
      if (view.getUint32(p, true) !== 0x02014b50) return 'ZIP_UNREADABLE';
      if (++seen > CHARACTER_BATCH.zipMaxDirectoryEntries) return 'ZIP_TOO_MANY_ENTRIES';
      const flags = view.getUint16(p + 8, true);
      const method = view.getUint16(p + 10, true);
      const compressed = view.getUint32(p + 20, true);
      const nameLength = view.getUint16(p + 28, true);
      const extraLength = view.getUint16(p + 30, true);
      const commentLength = view.getUint16(p + 32, true);
      const local = view.getUint32(p + 42, true);
      if (flags & 1) return 'ZIP_ENCRYPTED';
      const path = zipEntryName(dir.subarray(p + 46, p + 46 + nameLength), (flags & 0x800) !== 0);
      p += 46 + nameLength + extraLength + commentLength;
      const segments = path.split(/[\\/]/u);
      const base = segments.at(-1) ?? '';
      if (!base || base.startsWith('.') || segments.includes('__MACOSX') || JUNK.has(base.toLowerCase())) continue;
      // Only an entry that could be a picture counts towards the zip's limit (S49, D-292).
      if (entries.length >= CHARACTER_BATCH.zipMaxEntries) return 'ZIP_TOO_MANY_ENTRIES';
      entries.push({ name: base, method, compressed, local });
    }
    if (!entries.length) return 'ZIP_EMPTY';
    const out: ZipContents = { files: [], refused: [] };
    const budget = { left: Math.min(maxBytes, CHARACTER_BATCH.zipMaxInflatedBytes) };
    for (const e of entries) {
      const head = await bytes(zip.slice(e.local, e.local + 30));
      const hv = new DataView(head.buffer, head.byteOffset, head.byteLength);
      if (head.length < 30 || hv.getUint32(0, true) !== 0x04034b50) {
        out.refused.push({ name: e.name, reason: 'ZIP_UNREADABLE' });
        continue;
      }
      const start = e.local + 30 + hv.getUint16(26, true) + hv.getUint16(28, true);
      const data = await readEntry(zip.slice(start, start + e.compressed), e.method, budget);
      if (typeof data === 'string') out.refused.push({ name: e.name, reason: data });
      else {
        const ext = /\.([A-Za-z0-9]+)$/u.exec(e.name)?.[1]?.toLowerCase() ?? '';
        out.files.push(new File([data as BlobPart], e.name, { type: TYPES[ext] ?? '' }));
      }
    }
    return out;
  } catch {
    return 'ZIP_UNREADABLE';
  }
}
