/**
 * S46 (D-244, CPT-20): a .zip of character pictures opened in the browser (no new dependency). Zips are built with the
 * dev dependency JSZip; fictional file names and bytes only.
 */
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { canOpenZips, isZip, zipEntries, type ZipContents } from '../../src/client/modules/classPoints/zipEntries.ts';
import { CHARACTER_BATCH } from '../../src/shared/contracts/classPointCharacters.ts';
import { UPLOAD_LIMITS } from '../../src/shared/contracts/files.ts';
import { zipEntryName } from '../../src/shared/zipNames.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);
async function zipFile(files: Array<[string, Uint8Array | string]>, opts: { compression?: 'STORE' | 'DEFLATE'; folders?: string[] } = {}) {
  const zip = new JSZip();
  for (const f of opts.folders ?? []) zip.folder(f);
  for (const [name, data] of files) zip.file(name, data, { createFolders: false });
  const buf = await zip.generateAsync({ type: 'uint8array', compression: opts.compression ?? 'DEFLATE' });
  return new File([buf as BlobPart], 'set.zip', { type: 'application/zip' });
}
/** Offsets of the local and central headers (in entry order). */
function headers(buf: Uint8Array) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const local: number[] = [];
  const central: number[] = [];
  for (let i = 0; i + 4 <= buf.length; i += 1) {
    const sig = v.getUint32(i, true);
    if (sig === 0x04034b50) local.push(i);
    else if (sig === 0x02014b50) central.push(i);
  }
  return { v, local, central };
}
const bytesOf = async (f: File) => new Uint8Array(await f.arrayBuffer());

describe('zipEntries (S46, D-244)', () => {
  it('this runtime can open zips; a zip is told by its name or type', () => {
    expect(canOpenZips()).toBe(true);
    expect(isZip(new File([], 'My Characters.ZIP'))).toBe(true);
    expect(isZip(new File([], 'set', { type: 'application/x-zip-compressed' }))).toBe(true);
    expect(isZip(new File([], 'owl.png', { type: 'image/png' }))).toBe(false);
  });

  it.each(['STORE', 'DEFLATE'] as const)('%s entries come out as Files with their base names and picture types; folders and system files are skipped', async (compression) => {
    const zip = await zipFile(
      [['Pebble_Bot.png', PNG], ['animals/fox-friend.webp', PNG], ['__MACOSX/._Pebble_Bot.png', 'fork'], ['animals/.DS_Store', 'x'], ['Thumbs.db', 'x'], ['.hidden.png', PNG], ['notes.txt', 'fictional']],
      { compression, folders: ['animals', 'empty'] },
    );
    const out = (await zipEntries(zip)) as ZipContents;
    expect(out.files.map((f) => [f.name, f.type])).toEqual([['Pebble_Bot.png', 'image/png'], ['fox-friend.webp', 'image/webp'], ['notes.txt', '']]);
    expect(await bytesOf(out.files[0]!)).toEqual(PNG);
    expect(out.refused).toEqual([]);
  });

  it('an entry over 8 MB is left out while inflating, whatever size it declares; the others still come out', async () => {
    const big = new Uint8Array(UPLOAD_LIMITS.character_picture + 1024);
    const zip = await zipFile([['good.png', PNG], ['bomb.png', big], ['after.png', PNG]]);
    expect(zip.size).toBeLessThan(100_000);
    const buf = await bytesOf(zip);
    const { v, local, central } = headers(buf);
    // The bomb says it is 1000 bytes long, in both headers: not believed.
    v.setUint32(local[1]! + 22, 1000, true);
    v.setUint32(central[1]! + 24, 1000, true);
    const out = (await zipEntries(new File([buf as BlobPart], 'lying.zip'))) as ZipContents;
    expect(out.files.map((f) => f.name)).toEqual(['good.png', 'after.png']);
    expect(out.refused).toEqual([{ name: 'bomb.png', reason: 'FILE_TOO_LARGE' }]);
  });

  it('the unpacking budget of a request is counted across entries', async () => {
    const full = new Uint8Array(UPLOAD_LIMITS.character_picture);
    const per = Math.floor(CHARACTER_BATCH.zipMaxInflatedBytes / full.length);
    const zip = await zipFile(Array.from({ length: per + 2 }, (_, i): [string, Uint8Array] => [`layer ${i}.png`, full]));
    const out = (await zipEntries(zip)) as ZipContents;
    expect(out.files).toHaveLength(per);
    expect(out.refused.map((r) => r.reason)).toEqual(['BATCH_TOO_LARGE', 'BATCH_TOO_LARGE']);
  }, 60_000);

  it('an encrypted zip, more than 200 entries, nothing to use or not a zip at all are refused as a whole', async () => {
    const locked = await bytesOf(await zipFile([['secret.png', PNG]]));
    const h = headers(locked);
    h.v.setUint16(h.local[0]! + 6, h.v.getUint16(h.local[0]! + 6, true) | 1, true);
    h.v.setUint16(h.central[0]! + 8, h.v.getUint16(h.central[0]! + 8, true) | 1, true);
    expect(await zipEntries(new File([locked as BlobPart], 'locked.zip'))).toBe('ZIP_ENCRYPTED');
    const many = await zipFile(Array.from({ length: CHARACTER_BATCH.zipMaxEntries + 1 }, (_, i): [string, string] => [`n${i}.txt`, 'x']));
    expect(await zipEntries(many)).toBe('ZIP_TOO_MANY_ENTRIES');
    expect(await zipEntries(await zipFile([['__MACOSX/._a.png', 'x'], ['.DS_Store', 'x']], { folders: ['pictures'] }))).toBe('ZIP_EMPTY');
    expect(await zipEntries(new File(['this is a text file with a zip name'], 'pictures.zip'))).toBe('ZIP_UNREADABLE');
    const cut = await bytesOf(await zipFile([['a.png', PNG]]));
    expect(await zipEntries(new File([cut.subarray(0, 40) as BlobPart], 'cut.zip'))).toBe('ZIP_UNREADABLE');
  });

  it('names with folders, traversal or a drive keep only their base name', async () => {
    const zip = await zipFile([['../../ox.png', PNG], ['/abs.png', PNG], ['C:\\Users\\Fictional\\drive_letter.png', PNG], ['a/../../up and over.png', PNG]]);
    const out = (await zipEntries(zip)) as ZipContents;
    expect(out.files.map((f) => f.name)).toEqual(['ox.png', 'abs.png', 'drive_letter.png', 'up and over.png']);
  });

  it('names without the UTF-8 flag: CP857 from a Turkish Windows or 7-Zip keeps its letters, UTF-8 without the flag stays UTF-8 (S46 review)', async () => {
    // Fictional names, written the way Windows' own zip writes them on a Turkish PC: CP857 bytes and no UTF-8 flag.
    const CP857: Record<string, number[]> = {
      'Çiçek_kedi.png': [0x80, 0x69, 0x87, 0x65, 0x6b, 0x5f, 0x6b, 0x65, 0x64, 0x69, 0x2e, 0x70, 0x6e, 0x67],
      'Şirin_ığdır.png': [0x9e, 0x69, 0x72, 0x69, 0x6e, 0x5f, 0x8d, 0xa7, 0x64, 0x8d, 0x72, 0x2e, 0x70, 0x6e, 0x67],
    };
    const zip = new JSZip();
    for (const name of Object.keys(CP857)) zip.file(name, PNG);
    zip.file('mavi_kuş.png', PNG);
    const buf = await zip.generateAsync({ type: 'uint8array', encodeFileName: ((n: string) => (CP857[n] ? new Uint8Array(CP857[n]) : new TextEncoder().encode(n))) as unknown as (n: string) => string }); // JSZip takes bytes too (its types say string)
    const { v, central } = headers(buf);
    for (const at of central) expect(v.getUint16(at + 8, true) & 0x800).toBe(0);
    const out = (await zipEntries(new File([buf as BlobPart], 'set.zip', { type: 'application/zip' }))) as ZipContents;
    expect(out.files.map((f) => f.name)).toEqual(['Çiçek_kedi.png', 'Şirin_ığdır.png', 'mavi_kuş.png']);
    expect(zipEntryName(new Uint8Array([0x6b, 0x75, 0xd5]), false)).toBe('ku�');
    expect(zipEntryName(new TextEncoder().encode('kuş'), true)).toBe('kuş');
  });
});
