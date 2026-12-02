/** S45 item 5 and 7 (CPT-12, STU-8, ACC-10): several character pictures in one request, zips included. Fictional artwork only. */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import sharp from 'sharp';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { CHARACTER_BATCH, CHARACTER_NAME_MAX } from '../../src/shared/contracts/classPointCharacters.ts';
import { UPLOAD_LIMITS } from '../../src/shared/contracts/files.ts';
import { registeredEndpoints } from '../../src/server/lib/http.ts';
import { PICTURES_PER_MINUTE, resetPictureBudget, spendPicture } from '../../src/server/modules/classPoints/pictureBudget.ts';
import { nameFromFileName } from '../../src/shared/characterNames.ts';
import { Client, makeEnv, type TestEnv } from '../helpers.ts';
import { buildSchool, ok, type School } from '../school-fixture.ts';

let dir: string;
let env: TestEnv;
let s: School;
const LIB = '/api/teacher/class-points/characters';
const BATCH = `${LIB}/picture-batches`;
type Part = [name: string, data: Buffer];
type Result = { file: string; reason: string | null; picture: { id: string; name: { en?: string; tr?: string } } | null };

const media = (on: boolean) => ok(s.admin.put('/api/admin/module-policies/media.characterPictures', { availability: on ? 'enabled' : 'disabled' }));
const drawing = (colour = '#459db2') => sharp({ create: { width: 300, height: 200, channels: 3, background: colour } }).png().toBuffer();
/** A multipart body with one `file` part per entry, as the page sends a batch; text fields before (S46: `names`) or after the files. */
function form(parts: Part[], fields: Array<[string, string]> = [], after: Array<[string, string]> = []) {
  const boundary = `----ccBatch${Math.random().toString(16).slice(2)}`;
  const chunks: Buffer[] = [];
  const field = ([name, value]: [string, string]) => chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  fields.forEach(field);
  for (const [name, data] of parts) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: application/octet-stream\r\n\r\n`), data, Buffer.from('\r\n'));
  }
  after.forEach(field);
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(chunks), headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}
const send = (parts: Part[], query = 'confirmed=true', c: Client = s.teacherA) => {
  const m = form(parts);
  return c.req('POST', `${BATCH}?${query}`, m.body, m.headers);
};
const batch = async (parts: Part[], query?: string): Promise<Result[]> => (await ok(send(parts, query))).results;
const zipOf = async (files: Array<[string, Buffer | string]>, folders: string[] = []) => {
  const zip = new JSZip();
  for (const f of folders) zip.folder(f);
  for (const [name, data] of files) zip.file(name, data, { createFolders: false });
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
};
const brief = (results: Result[]) => results.map((r) => [r.file, r.reason ?? r.picture?.name.en]);
const count = (table: string) => (env.db.$client.prepare(`select count(*) as n from ${table}`).get() as { n: number }).n;
const uploadedPictures = () => count('files');
const tempFiles = async () => fs.readdir(path.join(env.config.uploadsDir, 'tmp')).catch(() => []);
/** Every file under the test's data folder: nothing may ever be written under a name a zip brought. */
const namesOnDisk = async () => (await fs.readdir(dir, { recursive: true })).map((p) => path.basename(String(p)));

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-character-batch-'));
  env = await makeEnv({ DATA_DIR: dir });
  s = await buildSchool(env);
});
afterEach(async () => {
  await env.app.close();
  await fs.rm(dir, { recursive: true, force: true });
});

it('S45 item 5 (D-236): a request stays under the 100 MB proxy cap of Cloudflare (90 MB, owner 2026-12-01)', () => {
  expect(CHARACTER_BATCH.maxBytes).toBe(90 * 1024 * 1024);
  expect(CHARACTER_BATCH.maxBytes).toBeLessThan(100 * 1024 * 1024);
});

it('S45 item 5 (CPT-12): several pictures in one request are each stored like a single upload and named from their file names', async () => {
  await media(true);
  const png = await drawing();
  const jpeg = await sharp(png).jpeg().withMetadata({ exif: { IFD0: { Artist: 'Fictional Camera' } } }).toBuffer();
  const webp = await sharp(png).webp().toBuffer();
  const long = `${'Very long fictional dragon name '.repeat(3)}.png`;
  const results = await batch([['kite_mouse.png', png], ['Reading-Owl.JPG', jpeg], ['  Çay bardağı.webp', webp], [long, png]], 'confirmed=true&en=true');
  expect(brief(results)).toEqual([
    ['kite_mouse.png', 'Kite mouse'], ['Reading-Owl.JPG', 'Reading Owl'], ['Çay bardağı.webp', 'Çay bardağı'], [long, nameFromFileName(long)],
  ]);
  // S46 (D-244): cut between words, at most the limit.
  expect(results[3]!.picture!.name.en!.length).toBeLessThanOrEqual(CHARACTER_NAME_MAX);
  expect(results[3]!.picture!.name.en!.endsWith(' ')).toBe(false);
  for (const r of results) expect(r.picture!.name).toEqual({ en: r.picture!.name.en }); // only the languages asked for, like the single upload's name fields
  expect((await batch([['Moon_Cat.png', png]]))[0]!.picture!.name).toEqual({ en: 'Moon Cat', tr: 'Moon Cat' });
  expect((await batch([['Star-Fox.png', png]], 'confirmed=true&tr=true'))[0]!.picture!.name).toEqual({ tr: 'Star Fox' });

  const library = (await ok(s.teacherA.get(LIB))).pictures as Array<{ id: string; starting: boolean; archived: boolean }>;
  for (const r of results) expect(library.find((p) => p.id === r.picture!.id)).toMatchObject({ starting: false, archived: false });
  const owl = results[1]!.picture!;
  const img = await env.app.inject({ method: 'GET', url: `${LIB}/pictures/${owl.id}/image`, headers: { cookie: [...s.teacherA.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } });
  const meta = await sharp(img.rawPayload).metadata();
  expect(meta).toMatchObject({ format: 'webp', width: 512, height: 512 });
  expect(meta.exif).toBeUndefined();
  const file = env.db.$client.prepare('select f.* from files f join class_point_pictures p on p.file_id = f.id where p.id = ?').get(owl.id) as { id: string };
  expect(file).toMatchObject({ kind: 'character_picture', owner_student_id: null, uploaded_by_id: s.ayse.id, original_name: null, sniffed_mime: 'image/webp' });
  // Audited in the same way as a single upload, once per picture.
  expect(JSON.parse((env.db.$client.prepare("select after_json from audit_events where action = 'classPoints.character_upload' and entity_id = ?").get(owl.id) as { after_json: string }).after_json))
    .toEqual({ fileId: file.id, confirmed: true, batch: true });
  expect(count("audit_events where action = 'file.upload'")).toBe(6);
  // The name stays editable with the existing edit.
  await ok(s.teacherA.patch(`${LIB}/pictures/${owl.id}`, { name: { en: 'Night Owl' }, characterId: null, stage: null, archived: false, starting: true }));
  expect(((await ok(s.teacherA.get(LIB))).pictures as Array<{ id: string; name: unknown }>).find((p) => p.id === owl.id)!.name).toEqual({ en: 'Night Owl' });
  expect(await tempFiles()).toEqual([]);
  // The other teacher's library is untouched; the endpoint is not an AI tool.
  expect((await ok(s.teacherB.get(LIB))).pictures).toHaveLength(60); // only the built-in pictures (S51)
  expect(registeredEndpoints.find((e) => e.path === BATCH)).toMatchObject({ method: 'POST', access: 'teacher' });
  expect(registeredEndpoints.find((e) => e.path === BATCH)!.mcp).toBeUndefined();
});

it('S46 (D-244, CPT-20): the page sends a name per file part; an empty one falls back to the file name, a zip part takes an empty one', async () => {
  await media(true);
  const png = await drawing();
  const zip = await zipOf([['puffy-cloud (1).png', png], ['IMG_2041.png', png]]);
  const named = (names: unknown, parts: Part[], query = 'confirmed=true&en=true', after: Array<[string, string]> = []) => {
    const m = form(parts, names === undefined ? [] : [['names', typeof names === 'string' ? names : JSON.stringify(names)]], after);
    return s.teacherA.req('POST', `${BATCH}?${query}`, m.body, m.headers);
  };
  // Index-aligned with the file parts: the zip between them takes an empty entry; its pictures are named from their file names.
  // A zip saved under a picture name that the page named (review): one answer, not a picture, and the parts after it keep their own
  // names (the count is by file part, not by what a part turns out to be).
  const results = (await ok(named(['  Moon Moth  ', '', '', 'Owl in disguise', 'Sun Cat'], [['IMG_0001.png', png], ['set.zip', zip], ['night_owl_v2_final.png', png], ['disguised.png', zip], ['DSC0042.png', png]]))).results as Result[];
  expect(brief(results)).toEqual([
    ['IMG_0001.png', 'Moon Moth'],
    ['puffy-cloud (1).png', 'Puffy cloud'],
    ['IMG_2041.png', 'NAME_REQUIRED'],
    ['night_owl_v2_final.png', 'Night owl'],
    ['disguised.png', 'FILE_TYPE_NOT_ALLOWED'],
    ['DSC0042.png', 'Sun Cat'],
  ]);
  // Fewer names than pictures: the rest are named from their file names. A Turkish-only page gets Turkish casing.
  const tr = (await ok(named(['Uçurtma'], [['a1.png', png], ['ıhlamur_kedi.png', png]], 'confirmed=true&tr=true'))).results as Result[];
  expect(tr.map((r) => r.picture!.name)).toEqual([{ tr: 'Uçurtma' }, { tr: 'Ihlamur kedi' }]);
  // A field after the files is ignored: the file names decide.
  expect(brief((await ok(named(undefined, [['star_fox.png', png]], undefined, [['names', JSON.stringify(['Too late'])]]))).results)).toEqual([['star_fox.png', 'Star fox']]);
  const stored = uploadedPictures();
  // A malformed field, more names than a request holds, or a name over the limit: refused before a file is read.
  // (Six batch requests a minute: the other malformed shapes, an object or too many names, take the same check.)
  for (const bad of ['not json', JSON.stringify([1, 2]), JSON.stringify(['x'.repeat(CHARACTER_NAME_MAX + 1)])]) {
    const r = await named(bad, [['ok_name.png', png]]);
    expect(r.status, bad.slice(0, 20)).toBe(400);
    expect(r.body.error.details.reason).toBe('BAD_NAMES');
  }
  expect(uploadedPictures()).toBe(stored);
  expect(await tempFiles()).toEqual([]);
});

it('S45 item 5 (STU-8): a mixed batch answers per file; a bad file never fails the rest', async () => {
  await media(true);
  const png = await drawing();
  const animated = await sharp([png, await drawing('#e0a35c')], { join: { animated: true } }).webp().toBuffer();
  const huge = await sharp({ create: { width: 8001, height: 10, channels: 3, background: '#89bca4' } }).png().toBuffer();
  const heic = Buffer.from('000000186674797068656963000000006d69663168656963', 'hex');
  const results = await batch([
    ['first.png', png],
    ['drawing.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')],
    ['says-it-is.png', Buffer.from('not a picture at all')], // the name and the client's type do not decide
    ['moving.webp', animated],
    ['wide.png', huge],
    ['phone.heic', heic],
    ['empty.png', Buffer.alloc(0)],
    ['heavy.png', Buffer.alloc(UPLOAD_LIMITS.character_picture + 1)],
    ['.png', png],
    ['broken.png', png.subarray(0, 60)],
    ['last.png', await drawing('#af93ab')],
  ]);
  expect(brief(results)).toEqual([
    ['first.png', 'First'],
    ['drawing.svg', 'FILE_TYPE_NOT_ALLOWED'],
    ['says-it-is.png', 'FILE_TYPE_NOT_ALLOWED'],
    ['moving.webp', 'IMAGE_ANIMATED'],
    ['wide.png', 'IMAGE_TOO_LARGE'],
    ['phone.heic', 'IMAGE_HEIC'],
    ['empty.png', 'FILE_EMPTY'],
    ['heavy.png', 'FILE_TOO_LARGE'],
    ['.png', 'NAME_REQUIRED'],
    ['broken.png', 'IMAGE_UNREADABLE'],
    ['last.png', 'Last'],
  ]);
  for (const r of results) expect(r.reason === null).toBe(r.picture !== null);
  expect(uploadedPictures()).toBe(2);
  expect(count('class_point_pictures where file_id is not null')).toBe(2);
  expect(await tempFiles()).toEqual([]);
  expect((await fs.readdir(env.config.uploadsDir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile())).toHaveLength(2);
});

it('S45 item 5 (CPT-12, ACC-10): no tick, the switch off or another role refuses the whole batch before anything is stored', async () => {
  const png = await drawing();
  const off = await send([['kite.png', png]]);
  expect(off.status).toBe(403);
  expect(off.body.error.details).toMatchObject({ reason: 'MEDIA_DISABLED', module: 'media.characterPictures' });
  await media(true);
  for (const query of ['', 'confirmed=false']) {
    const r = await send([['kite.png', png], ['owl.png', png]], query);
    expect(r.status, query).toBe(400);
    expect(r.body.error.details.reason).toBe('CONFIRM_REQUIRED');
  }
  expect((await s.teacherA.req('POST', `${BATCH}?confirmed=true`, { file: 'kite.png' })).body.error.details.reason).toBe('NOT_MULTIPART');
  expect((await send([['kite.png', png]], 'confirmed=true', s.admin)).status).toBe(403);
  expect((await send([['kite.png', png]], 'confirmed=true', Object.assign(new Client(env), { ip: '203.0.113.9' }))).status).toBe(401);
  // In classroom mode the library is behind the PIN, and so is the batch.
  await ok(s.teacherA.post('/api/auth/pin', { currentPassword: 'correct-horse-battery', pin: '2468' }));
  await ok(s.teacherA.post('/api/classroom/enter'));
  expect((await send([['kite.png', png]])).status).toBe(423);
  expect(uploadedPictures()).toBe(0);
  expect(count('class_point_pictures where file_id is not null')).toBe(0);
  expect(await tempFiles()).toEqual([]);
});

it('S45 item 5: a zip of pictures is unpacked; folders and system files are skipped silently; a zip inside it is just not a picture', async () => {
  await media(true);
  const png = await drawing();
  const inner = await zipOf([['hidden.png', png]]);
  const zip = await zipOf([
    ['kite_mouse.png', png],
    ['animals/reading-owl.jpg', await sharp(png).jpeg().toBuffer()],
    ['__MACOSX/._kite_mouse.png', 'resource fork'],
    ['animals/.DS_Store', 'finder'],
    ['Thumbs.db', 'thumbnails'],
    ['inner.zip', inner],
    ['notes.txt', 'fictional notes'],
  ], ['animals', 'empty folder']);
  const results = await batch([['beside.png', png], ['my characters.zip', zip]]);
  expect(brief(results)).toEqual([
    ['beside.png', 'Beside'],
    ['kite_mouse.png', 'Kite mouse'],
    ['reading-owl.jpg', 'Reading owl'],
    ['inner.zip', 'FILE_TYPE_NOT_ALLOWED'],
    ['notes.txt', 'FILE_TYPE_NOT_ALLOWED'],
  ]);
  expect(uploadedPictures()).toBe(3);
  expect(await tempFiles()).toEqual([]);
  // A zip with nothing to use, a file that only has a zip's name, and a file that only starts like a zip.
  const more = await batch([
    ['only-system-files.zip', await zipOf([['__MACOSX/._a.png', 'x'], ['.DS_Store', 'x']], ['pictures'])],
    ['pictures.zip', Buffer.from('this is a text file with a zip name')],
    ['cut-off.zip', zip.subarray(0, 200)],
    ['after.png', png],
  ]);
  expect(brief(more)).toEqual([['only-system-files.zip', 'ZIP_EMPTY'], ['pictures.zip', 'FILE_TYPE_NOT_ALLOWED'], ['cut-off.zip', 'ZIP_UNREADABLE'], ['after.png', 'After']]);
  expect(await tempFiles()).toEqual([]);
});

it('S45 item 5: zip entries with traversal, absolute and nested names are safe: only the base name is used, as the picture name', async () => {
  await media(true);
  const png = await drawing();
  const names = ['../../ox.png', '/abs.png', 'a/b/cat.png', 'C:\\Users\\Fictional\\drive_letter.png', '..\\..\\back-slash.png', 'a/../../up and over.png'];
  const zip = await zipOf(names.map((n) => [n, png]));
  // The names really are in the archive as written (the test would prove nothing if the library cleaned them).
  for (const n of names) expect(zip.includes(Buffer.from(n))).toBe(true);
  const before = await namesOnDisk();
  const results = await batch([['tricky.zip', zip]]);
  expect(brief(results)).toEqual([
    ['ox.png', 'Ox'], ['abs.png', 'Abs'], ['cat.png', 'Cat'], ['drive_letter.png', 'Drive letter'], ['back-slash.png', 'Back slash'], ['up and over.png', 'Up and over'],
  ]);
  const after = await namesOnDisk();
  for (const base of ['ox.png', 'abs.png', 'cat.png', 'drive_letter.png', 'back-slash.png', 'up and over.png']) expect(after).not.toContain(base);
  expect(after.length - before.length).toBeGreaterThanOrEqual(6); // six stored pictures, under random keys
  await expect(fs.stat(path.join(path.dirname(dir), 'ox.png'))).rejects.toMatchObject({ code: 'ENOENT' });
  await expect(fs.stat(path.join(path.dirname(path.dirname(dir)), 'ox.png'))).rejects.toMatchObject({ code: 'ENOENT' });
  expect(await tempFiles()).toEqual([]);
});

it('S46 review: a zip from a Turkish Windows PC (CP857 names, no UTF-8 flag) keeps its letters in the picture names', async () => {
  await media(true);
  const png = await drawing();
  const cp857: Record<string, number[]> = { 'Çiçek_kedi.png': [0x80, 0x69, 0x87, 0x65, 0x6b, 0x5f, 0x6b, 0x65, 0x64, 0x69, 0x2e, 0x70, 0x6e, 0x67] };
  const zip = new JSZip();
  zip.file('Çiçek_kedi.png', png);
  zip.file('mavi_kuş.png', png);
  const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', encodeFileName: ((n: string) => (cp857[n] ? Buffer.from(cp857[n]) : Buffer.from(n, 'utf8'))) as unknown as (n: string) => string }); // bytes too (JSZip's types say string)
  const results = await batch([['set.zip', buf]], 'confirmed=true&tr=true');
  expect(results.map((r) => [r.file, r.picture?.name.tr])).toEqual([['Çiçek_kedi.png', 'Çiçek kedi'], ['mavi_kuş.png', 'Mavi kuş']]);
});

/** Where the headers of a zip made by JSZip start: one local header and one central directory header per entry, in entry order. */
function zipHeaders(zip: Buffer) {
  const local: number[] = [];
  const central: number[] = [];
  for (let i = 0; i + 4 <= zip.length; i++) {
    const sig = zip.readUInt32LE(i);
    if (sig === 0x04034b50) local.push(i);
    else if (sig === 0x02014b50) central.push(i);
  }
  return { local, central };
}

it('S45 item 5: a zip bomb is stopped by counting while unpacking: an oversized entry, sizes that lie, an encrypted zip, too many entries', async () => {
  await media(true);
  const png = await drawing();
  const zeros = Buffer.alloc(UPLOAD_LIMITS.character_picture + 1024);
  const bomb = await zipOf([['good.png', png], ['bomb.png', zeros], ['after.png', png]]);
  expect(bomb.length).toBeLessThan(100_000); // 8 MB of nothing in a few kilobytes
  expect(brief(await batch([['bomb.zip', bomb]]))).toEqual([['good.png', 'Good'], ['bomb.png', 'FILE_TOO_LARGE'], ['after.png', 'After']]);

  // The same bomb saying it is 1000 bytes long (uncompressed size: +22 in the local header, +24 in the central one): not believed.
  const lying = await zipOf([['bomb.png', zeros], ['after.png', png]]);
  const lyingAt = zipHeaders(lying);
  expect([lyingAt.local.length, lyingAt.central.length]).toEqual([2, 2]);
  expect(lying.readUInt32LE(lyingAt.central[0]! + 24)).toBe(zeros.length);
  lying.writeUInt32LE(1000, lyingAt.local[0]! + 22);
  lying.writeUInt32LE(1000, lyingAt.central[0]! + 24);
  expect(brief(await batch([['lying.zip', lying]]))).toEqual([['bomb.png', 'ZIP_UNREADABLE'], ['after.png', 'After']]);

  // Encrypted (bit 0 of the flags: +6 local, +8 central): the whole zip is refused, nothing is unpacked.
  const locked = await zipOf([['secret.png', png]]);
  const lockedAt = zipHeaders(locked);
  locked.writeUInt16LE(locked.readUInt16LE(lockedAt.local[0]! + 6) | 1, lockedAt.local[0]! + 6);
  locked.writeUInt16LE(locked.readUInt16LE(lockedAt.central[0]! + 8) | 1, lockedAt.central[0]! + 8);
  expect(brief(await batch([['locked.zip', locked], ['beside.png', png]]))).toEqual([['locked.zip', 'ZIP_ENCRYPTED'], ['beside.png', 'Beside']]);

  // More entries than a zip may hold: refused as a whole before any entry is read.
  const many = await zipOf(Array.from({ length: CHARACTER_BATCH.zipMaxEntries + 1 }, (_, i): [string, string] => [`n${i}.txt`, 'x']));
  expect(brief(await batch([['many.zip', many]]))).toEqual([['many.zip', 'ZIP_TOO_MANY_ENTRIES']]);
  // Skipped entries (a Mac's resource forks) count only towards the directory's hard cap (S49, D-292).
  const mac = await zipOf([...Array.from({ length: CHARACTER_BATCH.zipMaxEntries + 5 }, (_, i): [string, string] => [`__MACOSX/._n${i}.png`, 'x']), ['mac.png', png]]);
  expect(brief(await batch([['mac.zip', mac]]))).toEqual([['mac.png', 'Mac']]);
  const huge = await zipOf(Array.from({ length: CHARACTER_BATCH.zipMaxDirectoryEntries + 1 }, (_, i): [string, string] => [`__MACOSX/._n${i}.png`, 'x']));
  expect(brief(await batch([['huge.zip', huge]]))).toEqual([['huge.zip', 'ZIP_TOO_MANY_ENTRIES']]);

  expect(uploadedPictures()).toBe(5);
  expect(await tempFiles()).toEqual([]);
});

it('S45 item 5: the batch limits hold: 50 pictures a request, the unpacking budget, the zip size and the request size', async () => {
  await media(true);
  const png = await drawing();
  // 52 entries: 50 are tried, the rest are told the batch is full without being unpacked.
  const crowd = await zipOf(Array.from({ length: CHARACTER_BATCH.maxPictures + 2 }, (_, i): [string, string] => [`note ${String(i).padStart(2, '0')}.txt`, 'fictional']));
  const crowded = await batch([['crowd.zip', crowd], ['late.png', png]]);
  expect(crowded).toHaveLength(CHARACTER_BATCH.maxPictures + 3);
  expect(crowded.filter((r) => r.reason === 'FILE_TYPE_NOT_ALLOWED')).toHaveLength(CHARACTER_BATCH.maxPictures);
  expect(brief(crowded.slice(-3))).toEqual([['note 50.txt', 'BATCH_FULL'], ['note 51.txt', 'BATCH_FULL'], ['late.png', 'BATCH_FULL']]);

  // 14 entries of exactly the picture limit: together over the unpacking budget, in a zip of a few kilobytes.
  const full = Buffer.alloc(UPLOAD_LIMITS.character_picture);
  const perBudget = Math.floor(CHARACTER_BATCH.zipMaxInflatedBytes / full.length);
  const wide = await zipOf(Array.from({ length: perBudget + 2 }, (_, i): [string, Buffer] => [`layer ${String(i).padStart(2, '0')}.png`, full]));
  expect(wide.length).toBeLessThan(1_000_000);
  resetPictureBudget(); // the 50 tries above used a third of this minute's budget; this test is about the byte limits
  const unpacked = await batch([['wide.zip', wide], ['beside.png', png]]);
  expect(unpacked.slice(0, perBudget).every((r) => r.reason === 'FILE_TYPE_NOT_ALLOWED')).toBe(true);
  expect(brief(unpacked.slice(perBudget))).toEqual([
    [`layer ${perBudget}.png`, 'BATCH_TOO_LARGE'], [`layer ${perBudget + 1}.png`, 'BATCH_TOO_LARGE'], ['beside.png', 'Beside'],
  ]);

  // A zip larger than a zip may be, then plain files until the request's byte limit: each is answered, the request is read to its end.
  const fatZip = Buffer.alloc(CHARACTER_BATCH.zipMaxBytes + 1);
  fatZip.writeUInt32LE(0x04034b50, 0);
  const fillers = Math.floor((CHARACTER_BATCH.maxBytes - CHARACTER_BATCH.zipMaxBytes) / full.length); // a zip counts only up to its limit; the fillers fill the request exactly
  const sized = await batch([
    ['fat.zip', fatZip],
    ...Array.from({ length: fillers }, (_, i): Part => [`filler ${i}.png`, full]),
    ['over.png', full],
    ['small.png', png],
  ]);
  expect(brief(sized)).toEqual([
    ['fat.zip', 'ZIP_TOO_LARGE'],
    ...Array.from({ length: fillers }, (_, i) => [`filler ${i}.png`, 'FILE_TYPE_NOT_ALLOWED']),
    ['over.png', 'BATCH_TOO_LARGE'],
    ['small.png', 'BATCH_TOO_LARGE'],
  ]);
  expect(uploadedPictures()).toBe(1);
  expect(await tempFiles()).toEqual([]);
}, 120_000);

it('S45 item 5: the school switching uploads off while a batch is arriving stops the remaining pictures, each with its reason', async () => {
  await media(true);
  const png = await drawing();
  env.db.$client.exec(`create temp trigger cc_test_switch_off after insert on class_point_pictures begin
    update module_policies set availability = 'disabled' where module = 'media.characterPictures'; end`);
  const results = await batch([['one.png', png], ['two.png', png], ['three.png', png]]);
  expect(brief(results)).toEqual([['one.png', 'One'], ['two.png', 'MEDIA_DISABLED'], ['three.png', 'MEDIA_DISABLED']]);
  expect(uploadedPictures()).toBe(1);
  expect((await fs.readdir(env.config.uploadsDir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile())).toHaveLength(1);
});

it('S45 item 7 (CPT-12): the library tells the page whether uploads are switched on, so it can say so instead of hiding the controls', async () => {
  expect((await ok(s.teacherA.get(LIB))).uploadsEnabled).toBe(false);
  await media(true);
  expect((await ok(s.teacherA.get(LIB))).uploadsEnabled).toBe(true);
  await media(false);
  expect((await ok(s.teacherA.get(LIB))).uploadsEnabled).toBe(false);
});

it('S49 (D-293): a picture without a usable name is refused before it spends the picture budget of the minute', async () => {
  await media(true);
  const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#459db2' } }).png().toBuffer();
  // A zip of camera-named pictures: every one is NAME_REQUIRED and none is re-encoded or counted.
  const camera = await zipOf(Array.from({ length: CHARACTER_BATCH.maxPictures }, (_, i): [string, Buffer] => [`IMG_${2000 + i}.png`, png]));
  expect((await batch([['camera.zip', camera]])).every((r) => r.reason === 'NAME_REQUIRED')).toBe(true);
  // The whole budget of the minute is still there.
  const me = (await ok(s.teacherA.get('/api/auth/me'))) as { id: string };
  for (let i = 0; i < PICTURES_PER_MINUTE; i++) expect(spendPicture(me.id, env.clock.now()), `picture ${i + 1}`).toBe(true);
  expect(spendPicture(me.id, env.clock.now())).toBe(false);
});

it('review: the picture budget counts pictures, not requests: 150 a minute per account across batches and single uploads (D-236)', async () => {
  await media(true);
  const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#459db2' } }).png().toBuffer();
  const many = (n: number, tag: string): Part[] => Array.from({ length: n }, (_, i) => [`${tag} ${i}.png`, png] as Part);
  for (const tag of ['one', 'two', 'three']) expect((await batch(many(CHARACTER_BATCH.maxPictures, tag))).every((r) => r.reason === null)).toBe(true); // three full batches
  const fourth = await batch(many(5, 'four'));
  expect(fourth.every((r) => r.reason === 'RATE_LIMITED')).toBe(true);
  // A single upload shares the budget.
  const m = form([['one more.png', png]]);
  const single = await s.teacherA.req('POST', `${LIB}/pictures?en=Kite%20Mouse&confirmed=true`, m.body, m.headers);
  expect(single.status).toBe(429);
  expect(single.body.error.details.reason).toBe('PICTURE_BUDGET');
  // A minute later the budget is back.
  env.clock.t += 61_000;
  expect((await batch(many(2, 'three'))).every((r) => r.reason === null)).toBe(true);
}, 60_000); // it re-encodes 150 pictures: past the 20 s default when the whole suite runs in parallel (seen twice in S49)
